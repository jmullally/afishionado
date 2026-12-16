// SPEC database §2–§6, §12: row-level security on profiles, brands, products, check-ins and the
// wishlist; product_stats and set_product_barcode.
import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { addCheckin, addProduct, asUser, bootDb, createUser, q } from "./db";

let db: PGlite;
let ann: string;
let bob: string;
beforeAll(async () => {
  db = await bootDb();
  ann = await createUser(db, { displayName: "Ann" });
  bob = await createUser(db, { displayName: "Bob" });
});

const brandId = async () => (await db.query<{ id: string }>("select id from brands where name = 'Ortiz'")).rows[0].id;
const rowCount = async (user: string, sql: string, params: unknown[] = []) =>
  asUser(db, user, async (tx) => (await tx.query(sql, params)).affectedRows ?? 0);

describe("§2 profiles RLS", () => {
  it("DB-2.3 any signed-in user can read every profile", async () => {
    const rows = await q<{ id: string }>(db, ann, "select id from profiles where id = any($1)", [[ann, bob]]);
    expect(rows).toHaveLength(2);
  });

  it("DB-2.4 users update only their own profile and cannot insert or delete profiles", async () => {
    expect(await rowCount(ann, "update profiles set display_name = 'Annie' where id = $1", [ann])).toBe(1);
    expect(await rowCount(ann, "update profiles set display_name = 'Hacked' where id = $1", [bob])).toBe(0);
    expect(await rowCount(ann, "delete from profiles where id = $1", [ann])).toBe(0);
    await expect(rowCount(ann, "update profiles set id = $2 where id = $1", [ann, bob])).rejects.toThrow();
    await expect(rowCount(ann, "insert into profiles (id) values (gen_random_uuid())")).rejects.toThrow(/row-level security/);
    const names = await db.query<{ display_name: string }>("select display_name from profiles where id = any($1) order by display_name", [[ann, bob]]);
    expect(names.rows.map((r) => r.display_name)).toEqual(["Annie", "Bob"]);
  });
});

describe("§3 brands RLS", () => {
  it("DB-3.3 any signed-in user can read every brand", async () => {
    const rows = await q(db, bob, "select * from brands");
    expect(rows.length).toBeGreaterThanOrEqual(18);
  });

  it("DB-3.4 a user may add a brand only as themselves, and cannot edit or delete brands", async () => {
    const rows = await q<{ created_by: string }>(db, ann, "insert into brands (name, country, created_by) values ('Ann Fish Co', 'Spain', $1) returning created_by", [ann]);
    expect(rows[0].created_by).toBe(ann);
    await expect(q(db, ann, "insert into brands (name, created_by) values ('Forged', $1)", [bob])).rejects.toThrow(/row-level security/);
    await expect(q(db, ann, "insert into brands (name) values ('No creator')")).rejects.toThrow(/row-level security/);
    await expect(q(db, ann, "insert into brands (name, created_by) values ('ann fish co', $1)", [ann])).rejects.toThrow(/brands_name_unique/);
    expect(await rowCount(ann, "update brands set country = 'France' where name = 'Ann Fish Co'")).toBe(0);
    expect(await rowCount(ann, "delete from brands where name = 'Ann Fish Co'")).toBe(0);
  });
});

describe("§4 products RLS", () => {
  it("DB-4.4 approved tins are visible to all; pending and rejected tins only to their creator", async () => {
    const pending = await addProduct(db, { status: "pending", createdBy: ann });
    const rejected = await addProduct(db, { status: "rejected", createdBy: ann });
    const approved = await addProduct(db, { status: "approved", createdBy: ann });
    const ids = [pending, rejected, approved];
    const seen = async (u: string) => (await q<{ id: string }>(db, u, "select id from products where id = any($1)", [ids])).map((r) => r.id).sort();
    expect(await seen(ann)).toEqual([...ids].sort());
    expect(await seen(bob)).toEqual([approved]);
  });

  it("DB-4.5 a user may add a tin only as themselves; tins cannot be edited or deleted through the API", async () => {
    const b = await brandId();
    const [row] = await q<{ id: string; status: string }>(db, bob,
      "insert into products (brand_id, name, species, created_by) values ($1, 'Bob tin', 'tuna', $2) returning id, status", [b, bob]);
    expect(row.status).toBe("approved");
    await q(db, bob, "insert into products (brand_id, name, species, created_by, status) values ($1, 'Bob pending', 'tuna', $2, 'pending')", [b, bob]);
    await expect(q(db, bob, "insert into products (brand_id, name, species, created_by) values ($1, 'Forged', 'tuna', $2)", [b, ann])).rejects.toThrow(/row-level security/);
    await expect(q(db, bob, "insert into products (brand_id, name, species) values ($1, 'Anonymous', 'tuna')", [b])).rejects.toThrow(/row-level security/);
    expect(await rowCount(bob, "update products set name = 'Renamed' where id = $1", [row.id])).toBe(0);
    expect(await rowCount(bob, "delete from products where id = $1", [row.id])).toBe(0);
  });
});

describe("§5 check-ins RLS (own)", () => {
  it("DB-5.1 check-in defaults and rating rules", async () => {
    const p = await addProduct(db);
    const [c] = await q<Record<string, unknown>>(db, ann, "insert into checkins (product_id, rating) values ($1, 4.5) returning *", [p]);
    expect(c.user_id).toBe(ann);
    expect(c.visibility).toBe("private");
    expect(c.tried_on).toBeInstanceOf(Date);
    expect(Object.keys(c).sort()).toEqual([
      "created_at", "id", "location", "note", "photo_path", "product_id", "rating", "thumb_path", "tried_on", "user_id", "visibility",
    ]);
    for (const ok of [0.5, 1, 2.5, 5]) await q(db, ann, "insert into checkins (product_id, rating) values ($1, $2)", [p, ok]);
    for (const bad of [0, 0.25, 5.5, -1, null]) {
      await expect(q(db, ann, "insert into checkins (product_id, rating) values ($1, $2)", [p, bad]), String(bad)).rejects.toThrow();
    }
    await expect(q(db, ann, "insert into checkins (product_id, rating, visibility) values ($1, 3, 'public')", [p])).rejects.toThrow();
    await expect(q(db, ann, "insert into checkins (product_id, rating) values (gen_random_uuid(), 3)")).rejects.toThrow();
  });

  it("DB-5.1 deleting a tin deletes its check-ins", async () => {
    const p = await addProduct(db);
    const c = await addCheckin(db, ann, p);
    await db.query("delete from products where id = $1", [p]);
    expect((await db.query("select 1 from checkins where id = $1", [c])).rows).toHaveLength(0);
  });

  it("DB-5.2 owners read, edit and delete their own check-ins; nobody can write someone else's", async () => {
    const p = await addProduct(db);
    await expect(q(db, bob, "insert into checkins (user_id, product_id, rating) values ($1, $2, 3)", [ann, p])).rejects.toThrow(/row-level security/);
    const c = await addCheckin(db, ann, p, { visibility: "friends" });
    expect(await rowCount(bob, "update checkins set note = 'x' where id = $1", [c])).toBe(0);
    expect(await rowCount(bob, "delete from checkins where id = $1", [c])).toBe(0);
    expect(await rowCount(ann, "update checkins set note = 'lovely', rating = 5 where id = $1", [c])).toBe(1);
    await expect(rowCount(ann, "update checkins set user_id = $2 where id = $1", [c, bob])).rejects.toThrow(/row-level security/);
    expect(await rowCount(ann, "delete from checkins where id = $1", [c])).toBe(1);
  });

  it("DB-5.3 private check-ins are visible only to their owner", async () => {
    const p = await addProduct(db);
    const c = await addCheckin(db, ann, p, { visibility: "private" });
    expect(await q(db, ann, "select id from checkins where id = $1", [c])).toHaveLength(1);
    expect(await q(db, bob, "select id from checkins where id = $1", [c])).toHaveLength(0);
  });

  it("DB-5.5 product_stats averages every user's check-ins (rounded to 2 dp) without exposing them", async () => {
    const p = await addProduct(db);
    const stat = async () => (await q<{ avg_rating: string | null; checkin_count: number }>(db, bob, "select * from product_stats($1)", [p]))[0];
    expect(await stat()).toEqual({ avg_rating: null, checkin_count: 0 });
    await addCheckin(db, ann, p, { rating: 4, visibility: "private" });
    await addCheckin(db, ann, p, { rating: 3.5, visibility: "private" });
    await addCheckin(db, bob, p, { rating: 5 });
    const s = await stat();
    expect(Number(s.avg_rating)).toBe(4.17);
    expect(Number(s.checkin_count)).toBe(3);
  });
});

describe("§6 wishlist", () => {
  it("DB-6.1 one entry per user and tin; user_id defaults to the caller", async () => {
    const p = await addProduct(db);
    const [w] = await q<{ user_id: string }>(db, ann, "insert into wishlist (product_id) values ($1) returning user_id", [p]);
    expect(w.user_id).toBe(ann);
    await expect(q(db, ann, "insert into wishlist (product_id) values ($1)", [p])).rejects.toThrow(/duplicate key/);
  });

  it("DB-6.2 users see, add and remove only their own wishlist entries", async () => {
    const p = await addProduct(db);
    await q(db, bob, "insert into wishlist (product_id) values ($1)", [p]);
    expect(await q(db, ann, "select * from wishlist where user_id = $1", [bob])).toEqual([]);
    await expect(q(db, ann, "insert into wishlist (user_id, product_id) values ($1, $2)", [bob, await addProduct(db)])).rejects.toThrow(/row-level security/);
    expect(await rowCount(ann, "delete from wishlist where user_id = $1", [bob])).toBe(0);
    expect(await rowCount(bob, "delete from wishlist where product_id = $1", [p])).toBe(1);
  });
});

describe("§12 set_product_barcode", () => {
  const set = (user: string, id: string, code: string) =>
    q<{ ok: boolean }>(db, user, "select set_product_barcode($1, $2) ok", [id, code]).then((r) => r[0].ok);
  const barcodeOf = async (id: string) => (await db.query<{ barcode: string | null }>("select barcode from products where id = $1", [id])).rows[0].barcode;

  it("DB-12.1 attaches an 8–14 digit barcode to a visible tin that has none", async () => {
    const p = await addProduct(db);
    expect(await set(bob, p, "12345678")).toBe(true);
    expect(await barcodeOf(p)).toBe("12345678");
    const own = await addProduct(db, { status: "pending", createdBy: bob });
    expect(await set(bob, own, "12345678901234")).toBe(true);
    expect(await barcodeOf(own)).toBe("12345678901234");
  });

  it("DB-12.2 refuses (returns false, changes nothing) for bad codes, taken codes, tins with a code, hidden or missing tins", async () => {
    const p = await addProduct(db);
    for (const bad of ["1234567", "123456789012345", "12345abc", "", " 12345678"]) {
      expect(await set(ann, p, bad), bad).toBe(false);
    }
    expect(await barcodeOf(p)).toBeNull();
    await addProduct(db, { barcode: "99990000" });
    expect(await set(ann, p, "99990000")).toBe(false);
    expect(await set(ann, p, "99990001")).toBe(true);
    expect(await set(ann, p, "99990002")).toBe(false);
    expect(await barcodeOf(p)).toBe("99990001");
    const hidden = await addProduct(db, { status: "pending", createdBy: bob });
    expect(await set(ann, hidden, "99990003")).toBe(false);
    expect(await barcodeOf(hidden)).toBeNull();
    expect(await set(ann, "00000000-0000-0000-0000-000000000000", "99990004")).toBe(false);
  });
});
