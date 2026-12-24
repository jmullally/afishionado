// SPEC database §1–§4, §15: migrations, table shapes, constraints, triggers and the seed catalog.
import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { PACKINGS, SPECIES, kindsFor } from "@/lib/types";
import { addProduct, asAnon, asUser, bootDb, createUser, migrationFiles, migrationSql, seedSql } from "./db";

let db: PGlite;
beforeAll(async () => {
  db = await bootDb();
});

const one = async <T>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0];
const fails = (sql: string, params: unknown[] = []) => expect(db.query(sql, params)).rejects.toThrow();

async function brandId(name = "Ortiz") {
  return (await one<{ id: string }>("select id from brands where name = $1", [name])).id;
}

describe("§1 migrations and environment", () => {
  it("DB-1.1 migrations 0001–0008 are applied in order, then the seed", async () => {
    expect(migrationFiles()).toEqual([
      "0001_init.sql",
      "0002_photo_thumbnails.sql",
      "0003_barcodes.sql",
      "0004_social.sql",
      "0005_delete_account.sql",
      "0006_subspecies_and_packings.sql",
      "0007_social_policy_fixes.sql",
      "0008_admin.sql",
    ]);
    const { n } = await one<{ n: number }>("select count(*)::int n from products");
    expect(n).toBeGreaterThan(0);
  });

  it("DB-1.2 every public table has row-level security enabled", async () => {
    const { rows } = await db.query<{ relname: string; relrowsecurity: boolean }>(
      `select c.relname, c.relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind = 'r' order by 1`,
    );
    expect(rows.map((r) => r.relname)).toEqual([
      "admins", "blocks", "brands", "checkins", "friendships", "products", "profiles", "reports", "toasts", "wishlist",
    ]);
    expect(rows.every((r) => r.relrowsecurity)).toBe(true);
  });

  it("DB-1.3 signed-out (anon) callers see no rows and cannot call the RPCs", async () => {
    for (const t of ["profiles", "brands", "products", "checkins", "wishlist", "friendships", "blocks", "toasts", "reports"]) {
      const rows = await asAnon(db, async (tx) => (await tx.query(`select * from public.${t}`)).rows);
      expect(rows, t).toEqual([]);
    }
    // The API roles hold only select on admins, and anon not even that.
    await expect(asAnon(db, (tx) => tx.query("select * from public.admins"))).rejects.toThrow(/permission denied/);
    await expect(asAnon(db, (tx) => tx.query("insert into public.brands (name) values ('Anon Brand')"))).rejects.toThrow();
    for (const call of [
      "select public.product_stats(gen_random_uuid())",
      "select public.set_product_barcode(gen_random_uuid(), '12345678')",
      "select public.are_friends(gen_random_uuid(), gen_random_uuid())",
      "select public.find_profile_by_email('a@b.c')",
      "select public.delete_my_account()",
      "select public.is_admin()",
      "select public.is_reported_checkin(gen_random_uuid())",
      "select public.admin_merge_products(gen_random_uuid(), gen_random_uuid())",
      "select public.admin_merge_brands(gen_random_uuid(), gen_random_uuid())",
      "select public.admin_delete_product(gen_random_uuid())",
      "select public.admin_delete_brand(gen_random_uuid())",
      "select public.admin_clear_display_name(gen_random_uuid())",
    ]) {
      await expect(asAnon(db, (tx) => tx.query(call)), call).rejects.toThrow(/permission denied/);
    }
  });
});

describe("§2 profiles", () => {
  it("DB-2.1 profile columns and defaults", async () => {
    const id = await createUser(db, { displayName: "Defaults" });
    const p = await one<Record<string, unknown>>("select * from profiles where id = $1", [id]);
    expect(Object.keys(p).sort()).toEqual(["created_at", "default_visibility", "display_name", "id"]);
    expect(p.default_visibility).toBe("friends");
    expect(p.created_at).toBeInstanceOf(Date);
  });

  it("DB-2.2 a new auth user gets a profile named from metadata, else the email's local part", async () => {
    const a = await createUser(db, { email: "marina@example.com", displayName: "Marina S." });
    const b = await createUser(db, { email: "pedro.tins@example.com" });
    expect((await one<{ display_name: string }>("select display_name from profiles where id = $1", [a])).display_name).toBe("Marina S.");
    expect((await one<{ display_name: string }>("select display_name from profiles where id = $1", [b])).display_name).toBe("pedro.tins");
  });

  it("DB-2.5 default_visibility only accepts 'private' or 'friends'", async () => {
    const id = await createUser(db);
    await db.query("update profiles set default_visibility = 'private' where id = $1", [id]);
    await fails("update profiles set default_visibility = 'public' where id = $1", [id]);
    await fails("update profiles set default_visibility = null where id = $1", [id]);
  });
});

describe("§3 brands", () => {
  it("DB-3.1 brand columns and defaults", async () => {
    const r = await one<Record<string, unknown>>("insert into brands (name) values ('Brand Cols') returning *");
    expect(Object.keys(r).sort()).toEqual(["country", "created_at", "created_by", "id", "name"]);
    expect(r.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(r.country).toBeNull();
    await fails("insert into brands (name) values (null)");
  });

  it("DB-3.2 brand names are unique ignoring case", async () => {
    await fails("insert into brands (name) values ('ORTIZ')");
    await fails("insert into brands (name) values ('ortiz')");
    await db.query("insert into brands (name) values ('Ortiz Two')");
  });
});

describe("§4 products: shape, constraints, indexes, packing sync", () => {
  it("DB-4.1 product columns, defaults and checks", async () => {
    const id = await addProduct(db, {});
    const p = await one<Record<string, unknown>>("select * from products where id = $1", [id]);
    expect(Object.keys(p).sort()).toEqual([
      "barcode", "brand_id", "created_at", "created_by", "id", "image_url", "name", "packing", "packings",
      "size_g", "species", "status", "subspecies",
    ]);
    const d = await one<Record<string, unknown>>(
      "insert into products (brand_id, name, species) values ($1, 'Default tin', 'tuna') returning *",
      [await brandId()],
    );
    expect(d.status).toBe("approved");
    expect(d.packings).toEqual([]);
    expect(d.subspecies).toBeNull();
    const b = await brandId();
    await fails("insert into products (brand_id, name, species, status) values ($1, 'x', 'tuna', 'hidden')", [b]);
    await fails("insert into products (brand_id, name, species, size_g) values ($1, 'x', 'tuna', 0)", [b]);
    await fails("insert into products (brand_id, name, species) values ($1, 'x', null)", [b]);
    await fails("insert into products (brand_id, name, species) values ($1, null, 'tuna')", [b]);
    await fails("insert into products (brand_id, name, species) values (gen_random_uuid(), 'x', 'tuna')");
    await db.query("insert into products (brand_id, name, species, size_g) values ($1, 'Sized', 'tuna', 120)", [b]);
  });

  it("DB-4.1 deleting a brand deletes its products", async () => {
    const b = (await one<{ id: string }>("insert into brands (name) values ('Doomed Brand') returning id")).id;
    await db.query("insert into products (brand_id, name, species) values ($1, 'Doomed tin', 'tuna')", [b]);
    await db.query("delete from brands where id = $1", [b]);
    expect((await one<{ n: number }>("select count(*)::int n from products where brand_id = $1", [b])).n).toBe(0);
  });

  it("DB-4.2 barcodes are unique, but any number of tins may have none", async () => {
    await addProduct(db, { barcode: "5601234567890" });
    await expect(addProduct(db, { barcode: "5601234567890" })).rejects.toThrow(/products_barcode_unique/);
    await addProduct(db, { barcode: null });
    await addProduct(db, { barcode: null });
  });

  it("DB-4.3 the expected indexes exist", async () => {
    const { rows } = await db.query<{ indexname: string; indexdef: string }>(
      "select indexname, indexdef from pg_indexes where schemaname = 'public'",
    );
    const defs = Object.fromEntries(rows.map((r) => [r.indexname, r.indexdef]));
    expect(defs.brands_name_unique).toMatch(/UNIQUE.*lower\(name\)/);
    expect(defs.products_barcode_unique).toMatch(/UNIQUE.*\(barcode\) WHERE \(barcode IS NOT NULL\)/);
    expect(defs.products_brand_idx).toMatch(/\(brand_id\)/);
    expect(defs.products_species_idx).toMatch(/\(species\)/);
    expect(defs.products_species_subspecies_idx).toMatch(/\(species, subspecies\)/);
    expect(defs.products_packings_idx).toMatch(/USING gin \(packings\)/);
    expect(defs.checkins_user_idx).toMatch(/\(user_id, tried_on DESC, created_at DESC\)/);
    expect(defs.checkins_product_idx).toMatch(/\(product_id\)/);
    expect(defs.friendships_pair_key).toMatch(/UNIQUE.*LEAST\(requester, addressee\), GREATEST\(requester, addressee\)/);
    expect(defs.friendships_addressee_idx).toMatch(/\(addressee\)/);
  });

  const ins = async (packing: string | null, packings: string[] | null) =>
    one<{ id: string; packing: string | null; packings: string[] }>(
      "insert into products (brand_id, name, species, packing, packings) values ($1, gen_random_uuid()::text, 'tuna', $2, coalesce($3, '{}'::text[])) returning id, packing, packings",
      [await brandId(), packing, packings],
    );

  it("DB-4.6 on insert, packing and packings are kept in step", async () => {
    expect(await ins(null, ["tomato sauce", "spicy"])).toMatchObject({ packing: "tomato sauce", packings: ["tomato sauce", "spicy"] });
    expect(await ins("olive oil", [])).toMatchObject({ packing: "olive oil", packings: ["olive oil"] });
    expect(await ins(null, [])).toMatchObject({ packing: null, packings: [] });
    // When both are given, packings wins.
    expect(await ins("brine", ["water"])).toMatchObject({ packing: "water", packings: ["water"] });
    // An explicit null array becomes empty.
    const r = await one<{ packings: string[]; packing: string | null }>(
      "insert into products (brand_id, name, species, packings) values ($1, 'Null packings', 'tuna', null) returning packing, packings",
      [await brandId()],
    );
    expect(r).toEqual({ packing: null, packings: [] });
  });

  it("DB-4.7 on update, changing either column updates the other", async () => {
    const { id } = await ins(null, ["olive oil"]);
    const upd = (set: string, params: unknown[] = []) =>
      one<{ packing: string | null; packings: string[] }>(`update products set ${set} where id = $1 returning packing, packings`, [id, ...params]);
    expect(await upd("packings = $2", [["lemon", "olive oil"]])).toEqual({ packing: "lemon", packings: ["lemon", "olive oil"] });
    expect(await upd("packing = 'brine'")).toEqual({ packing: "brine", packings: ["brine"] });
    expect(await upd("packing = null")).toEqual({ packing: null, packings: [] });
    expect(await upd("packings = $2", [["smoked"]])).toEqual({ packing: "smoked", packings: ["smoked"] });
    expect(await upd("packings = '{}'")).toEqual({ packing: null, packings: [] });
    // Other updates leave both alone.
    await upd("packings = $2", [["water"]]);
    expect(await upd("name = 'Renamed tin'")).toEqual({ packing: "water", packings: ["water"] });
  });
});

describe("§4 products: 0006 backfill of existing tins", () => {
  it("DB-4.8 existing packing, kinds and packed-in tags are filled in from names, never removing anything", async () => {
    const old = await bootDb({ upTo: "0005_delete_account.sql" });
    const b = (await old.query<{ id: string }>("insert into brands (name) values ('Old') returning id")).rows[0].id;
    const add = (name: string, species: string, packing: string | null) =>
      old.query("insert into products (brand_id, name, species, packing) values ($1, $2, $3, $4)", [b, name, species, packing]);
    await add("Bonito del Norte in Olive Oil", "tuna", "olive oil");
    await add("Yellowfin Albacore Mix", "tuna", null);
    await add("Spicy Sardines in Tomato", "sardines", "olive oil");
    await add("Pacific Sardines", "sardines", null);
    await add("Pacifica Sardines", "sardines", null);
    await add("Baby Clams in Brine", "clams", "brine");
    await add("Atlantic Herring", "mackerel", null);
    await old.exec(migrationSql("0006_subspecies_and_packings.sql"));
    const { rows } = await old.query<{ name: string; subspecies: string | null; packing: string | null; packings: string[] }>(
      "select name, subspecies, packing, packings from products order by name",
    );
    const by = Object.fromEntries(rows.map((r) => [r.name, r]));
    expect(by["Bonito del Norte in Olive Oil"]).toMatchObject({ subspecies: "albacore", packing: "olive oil", packings: ["olive oil"] });
    // The first matching kind by list order wins (albacore before yellowfin).
    expect(by["Yellowfin Albacore Mix"]).toMatchObject({ subspecies: "albacore", packing: null, packings: [] });
    // The existing packing stays first; tags found in the name are appended in tag order.
    expect(by["Spicy Sardines in Tomato"]).toMatchObject({ subspecies: null, packing: "olive oil", packings: ["olive oil", "tomato sauce", "spicy"] });
    // Whole-word patterns.
    expect(by["Pacific Sardines"].subspecies).toBe("pacific");
    expect(by["Pacifica Sardines"].subspecies).toBeNull();
    // No duplicate tags.
    expect(by["Baby Clams in Brine"]).toMatchObject({ subspecies: "baby", packings: ["brine"] });
    // Kinds only match within the tin's own fish.
    expect(by["Atlantic Herring"].subspecies).toBe("atlantic");
    await old.close();
  });
});

/** GTIN check digit (EAN-8, UPC-A, EAN-13, GTIN-14), so a misread barcode can't slip into the seed. */
function validCheckDigit(code: string) {
  const digits = code.split("").map(Number);
  const check = digits.pop()!;
  const sum = digits.reverse().reduce((total, d, i) => total + d * (i % 2 ? 1 : 3), 0);
  return (10 - (sum % 10)) % 10 === check;
}

describe("§15 seed catalog", () => {
  it("DB-15.1 seeds 22 brands and 45 approved, shared tins", async () => {
    const fresh = await bootDb();
    const { rows } = await fresh.query<{ brand: string; species: string; subspecies: string | null; packing: string | null; packings: string[]; status: string; created_by: string | null; barcode: string | null; size_g: number | null }>(
      "select b.name brand, p.* from products p join brands b on b.id = p.brand_id",
    );
    const brands = (await fresh.query<{ country: string | null; created_by: string | null }>("select country, created_by from brands")).rows;
    expect(brands).toHaveLength(22);
    expect(brands.every((b) => b.country && b.created_by === null)).toBe(true);
    expect(rows).toHaveLength(45);
    expect(new Set(rows.map((r) => r.brand)).size).toBe(22);
    for (const r of rows) {
      expect(r.status).toBe("approved");
      expect(r.created_by).toBeNull();
      if (r.barcode) expect(validCheckDigit(r.barcode)).toBe(true);
      expect(SPECIES as readonly string[]).toContain(r.species);
      if (r.subspecies) expect(kindsFor(r.species)).toContain(r.subspecies);
      expect(r.packings.length).toBeGreaterThan(0);
      for (const t of r.packings) expect(PACKINGS as readonly string[]).toContain(t);
      expect(r.packing).toBe(r.packings[0]);
    }
    const ortiz = rows.find((r) => r.brand === "Ortiz" && r.species === "tuna");
    expect(ortiz).toMatchObject({ subspecies: "albacore", packings: ["olive oil"] });
    // Only the tins photographed with a readable maker's barcode have one.
    expect(Object.fromEntries(rows.filter((r) => r.barcode).map((r) => [r.brand, r.barcode]))).toEqual({
      "Patagonia Provisions": "810981021150",
      Ekone: "747094200014",
      "Da Morgada": "5606286416129",
      Matiz: "832924005348",
      "Henry & Lisa's": "812410000590",
    });
    expect(rows.find((r) => r.brand === "Callipo")).toMatchObject({ species: "tuna", size_g: 160, barcode: null });
    expect(rows.find((r) => r.brand === "Ekone")).toMatchObject({ species: "oysters", subspecies: "pacific", packings: ["smoked", "sunflower oil"], packing: "smoked", size_g: 85 });
    await fresh.close();
  });

  it("DB-15.2 re-running the seed adds nothing", async () => {
    const before = await one<{ b: number; p: number }>("select (select count(*) from brands)::int b, (select count(*) from products)::int p");
    await db.exec(seedSql());
    const after = await one<{ b: number; p: number }>("select (select count(*) from brands)::int b, (select count(*) from products)::int p");
    expect(after).toEqual(before);
  });

  it("DB-15.3 seeded tins are readable by any signed-in user", async () => {
    const u = await createUser(db);
    const rows = await asUser(db, u, async (tx) => (await tx.query("select 1 from products where created_by is null")).rows);
    expect(rows.length).toBeGreaterThanOrEqual(45);
  });
});
