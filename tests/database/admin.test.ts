// SPEC database §16: admins — the admins table, is_admin, admin powers over tins, brands, reports,
// reported check-ins and their photos, the merge functions and admin_clear_display_name.
import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { addCheckin, addProduct, asAnon, asUser, befriend, bootDb, createUser, migrationSql, q, uuid } from "./db";

let db: PGlite;
let admin: string;
beforeAll(async () => {
  db = await bootDb({ seed: false });
  admin = await createUser(db, { displayName: "Admin" });
  await db.query("insert into public.admins (user_id) values ($1)", [admin]);
});

const users = (n: number) => Promise.all(Array.from({ length: n }, () => createUser(db)));
const rowCount = async (user: string, sql: string, params: unknown[] = []) =>
  asUser(db, user, async (tx) => (await tx.query(sql, params)).affectedRows ?? 0);
const canSee = async (user: string, checkin: string) => (await q(db, user, "select 1 from checkins where id = $1", [checkin])).length === 1;
const exists = async (sql: string, params: unknown[] = []) => (await db.query(`select 1 from ${sql}`, params)).rows.length > 0;
const reportAs = (user: string, checkin: string | null, reported: string | null) =>
  q(db, user, "insert into reports (checkin_id, reported_user, reason) values ($1, $2, 'rude')", [checkin, reported]);
/** Files a report as the superuser, so the report itself is not under test. Returns its id. */
const fileReport = async (reporter: string, checkin: string | null, reported: string | null) =>
  (await db.query<{ id: string }>("insert into reports (reporter, checkin_id, reported_user) values ($1, $2, $3) returning id", [reporter, checkin, reported])).rows[0].id;
const putObject = (name: string) => db.query("insert into storage.objects (bucket_id, name) values ('checkin-photos', $1)", [name]);
const canRead = async (user: string, name: string) =>
  (await q(db, user, "select 1 from storage.objects where bucket_id = 'checkin-photos' and name = $1", [name])).length === 1;
const newBrand = async () =>
  (await db.query<{ id: string }>("insert into brands (name) values ($1) returning id", [`Brand ${uuid().slice(0, 8)}`])).rows[0].id;

describe("§16 admins table and is_admin", () => {
  it("DB-16.1 people see only their own admins row and nobody can add, change or remove admins through the API", async () => {
    const [user] = await users(1);
    expect(await q(db, admin, "select user_id from admins")).toEqual([{ user_id: admin }]);
    expect(await q(db, user, "select user_id from admins")).toEqual([]);
    await expect(q(db, user, "insert into admins (user_id) values ($1)", [user])).rejects.toThrow(/permission denied/);
    await expect(q(db, admin, "insert into admins (user_id) values ($1)", [user])).rejects.toThrow(/permission denied/);
    await expect(q(db, user, "update admins set user_id = $1", [user])).rejects.toThrow(/permission denied/);
    await expect(q(db, admin, "delete from admins")).rejects.toThrow(/permission denied/);
    await expect(asAnon(db, (tx) => tx.query("select * from admins"))).rejects.toThrow(/permission denied/);
    expect(await exists("admins where user_id = $1", [user])).toBe(false);
  });

  it("DB-16.1 deleting an admin's account removes them from admins", async () => {
    const [other] = await users(1);
    await db.query("insert into admins (user_id) values ($1)", [other]);
    await db.query("delete from auth.users where id = $1", [other]);
    expect(await exists("admins where user_id = $1", [other])).toBe(false);
  });

  it("DB-16.2 is_admin() is true only for people in admins, and signed-out callers cannot call it", async () => {
    const [user] = await users(1);
    expect(await q(db, admin, "select public.is_admin() a")).toEqual([{ a: true }]);
    expect(await q(db, user, "select public.is_admin() a")).toEqual([{ a: false }]);
    await expect(asAnon(db, (tx) => tx.query("select public.is_admin()"))).rejects.toThrow(/permission denied/);
  });
});

describe("§16 tins and brands", () => {
  it("DB-16.3 admins read and edit every tin, including hidden and pending ones; others still cannot edit", async () => {
    const [creator, user] = await users(2);
    const pending = await addProduct(db, { status: "pending", createdBy: creator });
    const rejected = await addProduct(db, { status: "rejected", createdBy: creator });
    const approved = await addProduct(db, { createdBy: creator });
    const ids = [pending, rejected, approved];
    const seen = async (u: string) => (await q<{ id: string }>(db, u, "select id from products where id = any($1)", [ids])).map((r) => r.id).sort();
    expect(await seen(admin)).toEqual([...ids].sort());
    expect(await seen(user)).toEqual([approved]);

    // Hide, edit and unhide.
    expect(await rowCount(admin, "update products set status = 'rejected' where id = $1", [approved])).toBe(1);
    expect(await seen(user)).toEqual([]);
    expect(await rowCount(admin, "update products set name = 'Fixed', size_g = 120, barcode = '96385074', packings = '{olive oil}', status = 'approved' where id = $1", [approved])).toBe(1);
    const { rows } = await db.query("select name, size_g, barcode, packing, status from products where id = $1", [approved]);
    expect(rows).toEqual([{ name: "Fixed", size_g: 120, barcode: "96385074", packing: "olive oil", status: "approved" }]);
    // Barcodes stay unique for admins too.
    await expect(q(db, admin, "update products set barcode = '96385074' where id = $1", [rejected])).rejects.toThrow(/products_barcode_unique/);

    expect(await rowCount(user, "update products set name = 'Hacked' where id = $1", [approved])).toBe(0);
    expect(await rowCount(creator, "update products set name = 'Hacked' where id = $1", [pending])).toBe(0);
  });

  it("DB-16.4 admins delete a tin only when nobody has checked it in (whoever can see the check-ins)", async () => {
    const [owner, user] = await users(2);
    const empty = await addProduct(db);
    const used = await addProduct(db);
    await addCheckin(db, owner, used, { visibility: "private" });
    expect(await rowCount(user, "delete from products where id = $1", [empty])).toBe(0);
    expect(await rowCount(admin, "delete from products where id = $1", [used])).toBe(0);
    expect(await exists("checkins where product_id = $1", [used])).toBe(true);
    expect(await rowCount(admin, "delete from products where id = $1", [empty])).toBe(1);
    expect(await exists("products where id = $1", [empty])).toBe(false);
  });

  it("DB-16.5 admins edit any brand and delete one only once it has no tins; others cannot", async () => {
    const [user] = await users(1);
    const b = await newBrand();
    const withTin = await newBrand();
    await db.query("insert into products (brand_id, name, species) values ($1, 'Kept', 'tuna')", [withTin]);
    expect(await rowCount(user, "update brands set country = 'Spain' where id = $1", [b])).toBe(0);
    expect(await rowCount(admin, "update brands set name = 'Renamed Co', country = 'Spain' where id = $1", [b])).toBe(1);
    expect((await db.query("select name, country from brands where id = $1", [b])).rows).toEqual([{ name: "Renamed Co", country: "Spain" }]);
    // Names stay unique ignoring case.
    await expect(q(db, admin, "update brands set name = 'renamed co' where id = $1", [withTin])).rejects.toThrow(/brands_name_unique/);

    expect(await rowCount(user, "delete from brands where id = $1", [b])).toBe(0);
    expect(await rowCount(admin, "delete from brands where id = $1", [withTin])).toBe(0);
    expect(await exists("products where brand_id = $1", [withTin])).toBe(true);
    expect(await rowCount(admin, "delete from brands where id = $1", [b])).toBe(1);
  });
});

describe("§16 admin_delete_product and admin_delete_brand", () => {
  it("DB-16.17 admin_delete_product deletes a tin nobody has checked in, and returns false for one with check-ins", async () => {
    const [owner, user] = await users(2);
    const empty = await addProduct(db, { status: "rejected" });
    const used = await addProduct(db);
    await addCheckin(db, owner, used, { visibility: "private" });
    const del = (who: string, id: string) => q<{ ok: boolean }>(db, who, "select public.admin_delete_product($1) ok", [id]);
    await expect(del(user, empty)).rejects.toThrow(/Only admins can delete tins/);
    await expect(asAnon(db, (tx) => tx.query("select public.admin_delete_product($1)", [empty]))).rejects.toThrow(/permission denied/);
    await expect(del(admin, uuid())).rejects.toThrow(/Tin not found/);
    expect(await del(admin, used)).toEqual([{ ok: false }]);
    expect(await exists("checkins where product_id = $1", [used])).toBe(true);
    expect(await exists("products where id = $1", [empty])).toBe(true);
    expect(await del(admin, empty)).toEqual([{ ok: true }]);
    expect(await exists("products where id = $1", [empty])).toBe(false);
  });

  it("DB-16.18 admin_delete_brand deletes a brand with no tins, and returns false while it has any (hidden ones too)", async () => {
    const [user] = await users(1);
    const empty = await newBrand();
    const withHidden = await newBrand();
    await db.query("insert into products (brand_id, name, species, status) values ($1, 'Hidden', 'tuna', 'rejected')", [withHidden]);
    const del = (who: string, id: string) => q<{ ok: boolean }>(db, who, "select public.admin_delete_brand($1) ok", [id]);
    await expect(del(user, empty)).rejects.toThrow(/Only admins can delete brands/);
    await expect(asAnon(db, (tx) => tx.query("select public.admin_delete_brand($1)", [empty]))).rejects.toThrow(/permission denied/);
    await expect(del(admin, uuid())).rejects.toThrow(/Brand not found/);
    expect(await del(admin, withHidden)).toEqual([{ ok: false }]);
    expect(await exists("products where brand_id = $1", [withHidden])).toBe(true);
    expect(await del(admin, empty)).toEqual([{ ok: true }]);
    expect(await exists("brands where id = $1", [empty])).toBe(false);
  });
});

describe("§16 admin_merge_products", () => {
  it("DB-16.6 moves every check-in and wishlist entry, copies a missing barcode and size, and deletes the duplicate", async () => {
    const [u1, u2, u3] = await users(3);
    const from = await addProduct(db, { barcode: "40000002" });
    const into = await addProduct(db);
    await db.query("update products set size_g = 115 where id = $1", [from]);
    const priv = await addCheckin(db, u1, from, { visibility: "private" });
    const shared = await addCheckin(db, u2, from, { visibility: "friends" });
    const already = await addCheckin(db, u3, into);
    await db.query("insert into wishlist (user_id, product_id) values ($1, $2), ($1, $3), ($4, $2)", [u1, from, into, u2]);
    await db.query("insert into toasts (checkin_id, user_id) values ($1, $2)", [shared, u3]);
    const report = await fileReport(u3, shared, u2);

    expect(await q(db, admin, "select public.admin_merge_products($1, $2) n", [from, into])).toEqual([{ n: 2 }]);

    expect(await exists("products where id = $1", [from])).toBe(false);
    const moved = await db.query<{ id: string }>("select id from checkins where product_id = $1 order by id", [into]);
    expect(moved.rows.map((r) => r.id)).toEqual([priv, shared, already].sort());
    const wish = await db.query("select user_id from wishlist where product_id = $1 order by user_id", [into]);
    expect(wish.rows).toEqual([u1, u2].sort().map((user_id) => ({ user_id })));
    expect((await db.query("select barcode, size_g from products where id = $1", [into])).rows).toEqual([{ barcode: "40000002", size_g: 115 }]);
    // Toasts and reports hang off the check-in, so they come along.
    expect(await exists("toasts where checkin_id = $1", [shared])).toBe(true);
    expect((await db.query("select checkin_id from reports where id = $1", [report])).rows).toEqual([{ checkin_id: shared }]);
    // Owners still see their check-ins.
    expect(await canSee(u1, priv)).toBe(true);
  });

  it("DB-16.6 keeps the kept tin's own barcode and size", async () => {
    const from = await addProduct(db, { barcode: "40000019" });
    const into = await addProduct(db, { barcode: "40000026" });
    await db.query("update products set size_g = case when id = $1 then 100 else 200 end where id in ($1, $2)", [from, into]);
    expect(await q(db, admin, "select public.admin_merge_products($1, $2) n", [from, into])).toEqual([{ n: 0 }]);
    expect((await db.query("select barcode, size_g from products where id = $1", [into])).rows).toEqual([{ barcode: "40000026", size_g: 200 }]);
  });

  it("DB-16.7 refuses non-admins, a tin merged into itself, a missing tin and a hidden target, changing nothing", async () => {
    const [user] = await users(1);
    const from = await addProduct(db);
    const into = await addProduct(db);
    const hidden = await addProduct(db, { status: "rejected" });
    const c = await addCheckin(db, user, from);
    const merge = (who: string, a: string, b: string) => q(db, who, "select public.admin_merge_products($1, $2)", [a, b]);
    await expect(merge(user, from, into)).rejects.toThrow(/Only admins can merge tins/);
    await expect(merge(admin, from, from)).rejects.toThrow(/cannot be merged into itself/);
    await expect(merge(admin, from, uuid())).rejects.toThrow(/Tin not found/);
    await expect(merge(admin, uuid(), into)).rejects.toThrow(/Tin not found/);
    await expect(merge(admin, from, hidden)).rejects.toThrow(/Unhide the tin/);
    await expect(asAnon(db, (tx) => tx.query("select public.admin_merge_products($1, $2)", [from, into]))).rejects.toThrow(/permission denied/);
    expect(await exists("products where id = $1", [from])).toBe(true);
    expect((await db.query("select product_id from checkins where id = $1", [c])).rows).toEqual([{ product_id: from }]);
  });
});

describe("§16 admin_merge_brands", () => {
  it("DB-16.8 moves every tin (any status) to the kept brand and deletes the duplicate", async () => {
    const [user] = await users(1);
    const from = await newBrand();
    const into = await newBrand();
    await db.query("insert into products (brand_id, name, species, status) values ($1, 'A', 'tuna', 'approved'), ($1, 'B', 'tuna', 'rejected')", [from]);
    expect(await q(db, admin, "select public.admin_merge_brands($1, $2) n", [from, into])).toEqual([{ n: 2 }]);
    expect(await exists("brands where id = $1", [from])).toBe(false);
    expect((await db.query("select count(*)::int n from products where brand_id = $1", [into])).rows).toEqual([{ n: 2 }]);

    const a = await newBrand();
    await expect(q(db, user, "select public.admin_merge_brands($1, $2)", [a, into])).rejects.toThrow(/Only admins can merge brands/);
    await expect(q(db, admin, "select public.admin_merge_brands($1, $1)", [a])).rejects.toThrow(/cannot be merged into itself/);
    await expect(q(db, admin, "select public.admin_merge_brands($1, $2)", [a, uuid()])).rejects.toThrow(/Brand not found/);
    await expect(asAnon(db, (tx) => tx.query("select public.admin_merge_brands($1, $2)", [a, into]))).rejects.toThrow(/permission denied/);
    expect(await exists("brands where id = $1", [a])).toBe(true);
  });
});

describe("§16 reports", () => {
  it("DB-16.9 admins read and dismiss (delete) every report, but cannot edit them; others still see none", async () => {
    const [a, b] = await users(2);
    const id = await fileReport(a, null, b);
    expect(await q(db, admin, "select id, reporter, reported_user from reports where id = $1", [id])).toEqual([{ id, reporter: a, reported_user: b }]);
    expect(await q(db, a, "select * from reports where id = $1", [id])).toEqual([]);
    expect(await rowCount(a, "delete from reports where id = $1", [id])).toBe(0);
    expect(await rowCount(admin, "update reports set reason = 'x' where id = $1", [id])).toBe(0);
    // An admin's own report can be read back.
    expect(await q(db, admin, "insert into reports (reported_user) values ($1) returning reporter", [b])).toEqual([{ reporter: admin }]);
    expect(await rowCount(admin, "delete from reports where id = $1", [id])).toBe(1);
    expect(await exists("reports where id = $1", [id])).toBe(false);
  });

  it("DB-16.10 a report may name only a check-in the reporter can see, and only its owner as the reported person", async () => {
    const [owner, friend, stranger, other] = await users(4);
    await befriend(db, owner, friend);
    const shared = await addCheckin(db, owner, await addProduct(db), { visibility: "friends" });
    const priv = await addCheckin(db, owner, await addProduct(db), { visibility: "private" });
    await expect(reportAs(stranger, shared, owner)).rejects.toThrow(/row-level security/);
    await expect(reportAs(stranger, priv, owner)).rejects.toThrow(/row-level security/);
    await expect(reportAs(friend, priv, owner)).rejects.toThrow(/row-level security/);
    await expect(reportAs(friend, shared, other)).rejects.toThrow(/row-level security/);
    await reportAs(friend, shared, owner);
    await reportAs(friend, shared, null);
    await reportAs(owner, priv, owner);
    // A report about a person alone needs no check-in.
    await reportAs(stranger, null, owner);
    expect((await db.query("select count(*)::int n from reports where reported_user = $1 or checkin_id in ($2, $3)", [owner, shared, priv])).rows).toEqual([{ n: 4 }]);
  });
});

describe("§16 reported check-ins", () => {
  it("DB-16.11 admins cannot see someone's check-ins (private or shared) unless reported, even as their friend", async () => {
    const [owner, stranger] = await users(2);
    await befriend(db, owner, admin);
    const p = await addProduct(db);
    const priv = await addCheckin(db, owner, p, { visibility: "private" });
    const strangerShared = await addCheckin(db, stranger, p, { visibility: "friends" });
    expect(await canSee(admin, priv)).toBe(false);
    expect(await canSee(admin, strangerShared)).toBe(false);
    expect(await rowCount(admin, "update checkins set note = null where id = $1", [priv])).toBe(0);
    expect(await rowCount(admin, "delete from checkins where id = $1", [priv])).toBe(0);
    expect(await q(db, admin, "select public.is_reported_checkin($1) r", [priv])).toEqual([{ r: false }]);
    await expect(asAnon(db, (tx) => tx.query("select public.is_reported_checkin($1)", [priv]))).rejects.toThrow(/permission denied/);
  });

  it("DB-16.11 admins see a check-in while it has a report, and no longer once the report is dismissed", async () => {
    const [owner, reporter, user] = await users(3);
    await befriend(db, owner, reporter);
    const c = await addCheckin(db, owner, await addProduct(db), { visibility: "friends" });
    const report = await fileReport(reporter, c, owner);
    // The owner later makes it private: still visible to admins while reported, never to others.
    await db.query("update checkins set visibility = 'private' where id = $1", [c]);
    expect(await canSee(admin, c)).toBe(true);
    expect(await q(db, admin, "select public.is_reported_checkin($1) r", [c])).toEqual([{ r: true }]);
    expect(await canSee(reporter, c)).toBe(false);
    expect(await canSee(user, c)).toBe(false);
    await q(db, admin, "delete from reports where id = $1", [report]);
    expect(await canSee(admin, c)).toBe(false);
  });

  it("DB-16.12 on someone else's reported check-in an admin can only clear the note and photo", async () => {
    const [owner, reporter] = await users(2);
    await befriend(db, owner, reporter);
    const c = await addCheckin(db, owner, await addProduct(db), { visibility: "friends", photoPath: `${owner}/p.jpg`, thumbPath: `${owner}/t.jpg` });
    await db.query("update checkins set note = 'offensive', location = 'Lisbon' where id = $1", [c]);
    await fileReport(reporter, c, owner);
    for (const change of [
      "rating = 1",
      "note = 'edited'",
      "visibility = 'private'",
      `user_id = '${admin}'`,
      `photo_path = '${owner}/other.jpg'`,
      "location = null",
      "note = null, rating = 1",
    ]) {
      await expect(q(db, admin, `update checkins set ${change} where id = $1`, [c]), change).rejects.toThrow(/Admins can only remove the note or photo/);
    }
    // A friend (not an admin) still cannot touch it.
    expect(await rowCount(reporter, "update checkins set note = null where id = $1", [c])).toBe(0);
    expect(await rowCount(admin, "update checkins set note = null where id = $1", [c])).toBe(1);
    expect(await rowCount(admin, "update checkins set photo_path = null, thumb_path = null where id = $1", [c])).toBe(1);
    const { rows } = await db.query("select note, photo_path, thumb_path, rating, location, visibility, user_id from checkins where id = $1", [c]);
    expect(rows).toEqual([{ note: null, photo_path: null, thumb_path: null, rating: "4.0", location: "Lisbon", visibility: "friends", user_id: owner }]);
    // The owner can still edit their own reported check-in freely.
    expect(await rowCount(owner, "update checkins set rating = 2, note = 'sorry' where id = $1", [c])).toBe(1);
  });

  it("DB-16.13 admins delete a reported check-in (the report stays, with checkin_id cleared) but not an unreported one", async () => {
    const [owner, reporter] = await users(2);
    await befriend(db, owner, reporter);
    const p = await addProduct(db);
    const reported = await addCheckin(db, owner, p, { visibility: "friends" });
    const other = await addCheckin(db, owner, p, { visibility: "friends" });
    const report = await fileReport(reporter, reported, owner);
    expect(await rowCount(reporter, "delete from checkins where id = $1", [reported])).toBe(0);
    expect(await rowCount(admin, "delete from checkins where id = $1", [other])).toBe(0);
    expect(await rowCount(admin, "delete from checkins where id = $1", [reported])).toBe(1);
    expect((await db.query("select checkin_id from reports where id = $1", [report])).rows).toEqual([{ checkin_id: null }]);
    expect(await exists("checkins where id = $1", [other])).toBe(true);
  });
});

describe("§16 photos on reported check-ins", () => {
  it("DB-16.14 admins read and delete the photo and thumbnail of a reported check-in, and no other photos", async () => {
    const [owner, reporter, attacker] = await users(3);
    await befriend(db, owner, reporter);
    const p = await addProduct(db);
    const photo = `${owner}/${uuid()}.jpg`;
    const thumb = `${owner}/${uuid()}-thumb.jpg`;
    const unreportedPhoto = `${owner}/${uuid()}.jpg`;
    for (const n of [photo, thumb, unreportedPhoto]) await putObject(n);
    const c = await addCheckin(db, owner, p, { visibility: "friends", photoPath: photo, thumbPath: thumb });
    await addCheckin(db, owner, p, { visibility: "private", photoPath: unreportedPhoto });
    // Someone else points their own (reported) check-in at the owner's unreported photo.
    const decoy = await addCheckin(db, attacker, p, { visibility: "private", photoPath: unreportedPhoto });
    await fileReport(reporter, c, owner);
    await fileReport(attacker, decoy, attacker);

    expect(await canRead(admin, photo)).toBe(true);
    expect(await canRead(admin, thumb)).toBe(true);
    expect(await canRead(admin, unreportedPhoto)).toBe(false);
    expect(await rowCount(admin, "delete from storage.objects where name = $1", [unreportedPhoto])).toBe(0);
    // Non-admins (even the reporter, who can read it) cannot delete it.
    expect(await canRead(reporter, photo)).toBe(true);
    expect(await rowCount(reporter, "delete from storage.objects where name = $1", [photo])).toBe(0);

    expect(await rowCount(admin, "delete from storage.objects where name = any($1)", [[photo, thumb]])).toBe(2);
    expect(await exists("storage.objects where name = $1", [unreportedPhoto])).toBe(true);
  });

  it("DB-16.14 once photo_path is cleared the policy no longer finds the photo (delete objects first)", async () => {
    const [owner, reporter] = await users(2);
    await befriend(db, owner, reporter);
    const photo = `${owner}/${uuid()}.jpg`;
    await putObject(photo);
    const c = await addCheckin(db, owner, await addProduct(db), { visibility: "friends", photoPath: photo });
    await fileReport(reporter, c, owner);
    await q(db, admin, "update checkins set photo_path = null where id = $1", [c]);
    expect(await rowCount(admin, "delete from storage.objects where name = $1", [photo])).toBe(0);
  });
});

describe("§16 admin_clear_display_name", () => {
  it("DB-16.15 admins clear the display name of a reported person only; others cannot call it", async () => {
    const [reported, unreported, reporter] = await users(3);
    await fileReport(reporter, null, reported);
    await expect(q(db, reporter, "select public.admin_clear_display_name($1)", [reported])).rejects.toThrow(/Only admins can clear display names/);
    await expect(q(db, admin, "select public.admin_clear_display_name($1)", [unreported])).rejects.toThrow(/Only a reported person/);
    await expect(asAnon(db, (tx) => tx.query("select public.admin_clear_display_name($1)", [reported]))).rejects.toThrow(/permission denied/);
    await q(db, admin, "select public.admin_clear_display_name($1)", [reported]);
    const names = await db.query<{ id: string; display_name: string | null }>("select id, display_name from profiles where id = any($1)", [[reported, unreported]]);
    expect(names.rows.find((r) => r.id === reported)?.display_name).toBeNull();
    expect(names.rows.find((r) => r.id === unreported)?.display_name).not.toBeNull();
  });
});

describe("§16 migration", () => {
  it("DB-16.16 0008_admin.sql can be run again without error or losing admins", async () => {
    await db.exec(migrationSql("0008_admin.sql"));
    expect(await q(db, admin, "select public.is_admin() a")).toEqual([{ a: true }]);
    const { rows } = await db.query<{ n: number }>(
      "select count(*)::int n from pg_policies where policyname like 'admins %' or policyname = 'reports are about a check-in the reporter can see'",
    );
    expect(rows[0].n).toBe(12);
  });
});

describe("§16 hidden tins, report privacy and toasts", () => {
  it("DB-16.19 a hidden tin stays readable to people with a check-in of it they can see or on their wishlist, and to nobody else", async () => {
    const [owner, friend, wisher, stranger] = await users(4);
    await befriend(db, owner, friend);
    const tin = await addProduct(db, { name: "Soon hidden" });
    await addCheckin(db, owner, tin, { visibility: "friends" });
    await db.query("insert into wishlist (user_id, product_id) values ($1, $2)", [wisher, tin]);
    await db.query("update products set status = 'rejected' where id = $1", [tin]);
    const sees = async (u: string) => (await q(db, u, "select 1 from products where id = $1", [tin])).length === 1;
    expect(await sees(owner)).toBe(true);
    expect(await sees(friend)).toBe(true);
    expect(await sees(wisher)).toBe(true);
    expect(await sees(stranger)).toBe(false);
    // The diary join still has its tin.
    expect(await q(db, owner, "select p.name from checkins c join products p on p.id = c.product_id where c.user_id = $1", [owner])).toEqual([
      { name: "Soon hidden" },
    ]);
  });

  it("DB-16.20 is_reported_checkin answers false to anyone but an admin", async () => {
    const [owner, reporter] = await users(2);
    const c = await addCheckin(db, owner, await addProduct(db));
    await fileReport(reporter, c, owner);
    expect(await q(db, admin, "select is_reported_checkin($1) r", [c])).toEqual([{ r: true }]);
    expect(await q(db, reporter, "select is_reported_checkin($1) r", [c])).toEqual([{ r: false }]);
    expect(await q(db, owner, "select is_reported_checkin($1) r", [c])).toEqual([{ r: false }]);
  });

  it("DB-16.21 toasts are only on your own or a friend's check-ins, so an admin can't toast or read toasts on a stranger's reported one", async () => {
    const [owner, friend, reporter] = await users(3);
    await befriend(db, owner, friend);
    const c = await addCheckin(db, owner, await addProduct(db), { visibility: "friends" });
    await q(db, friend, "insert into toasts (checkin_id) values ($1)", [c]);
    await fileReport(reporter, c, owner);
    expect(await canSee(admin, c)).toBe(true);
    expect(await q(db, admin, "select 1 from toasts where checkin_id = $1", [c])).toEqual([]);
    await expect(q(db, admin, "insert into toasts (checkin_id) values ($1)", [c])).rejects.toThrow(/row-level security/);
    expect(await q(db, owner, "select user_id from toasts where checkin_id = $1", [c])).toEqual([{ user_id: friend }]);
  });
});
