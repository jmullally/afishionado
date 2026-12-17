// SPEC database §13–§14: the checkin-photos bucket policies and delete_my_account.
import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { addCheckin, addProduct, asUser, befriend, bootDb, createUser, q, uuid } from "./db";

let db: PGlite;
let product: string;
beforeAll(async () => {
  db = await bootDb({ seed: false });
  product = await addProduct(db);
});

const users = (n: number) => Promise.all(Array.from({ length: n }, () => createUser(db)));
const rowCount = async (user: string, sql: string, params: unknown[] = []) =>
  asUser(db, user, async (tx) => (await tx.query(sql, params)).affectedRows ?? 0);
const upload = (user: string, name: string, bucket = "checkin-photos") =>
  q(db, user, "insert into storage.objects (bucket_id, name, owner) values ($1, $2, $3)", [bucket, name, user]);
const putObject = (name: string) => db.query("insert into storage.objects (bucket_id, name) values ('checkin-photos', $1)", [name]);
const canRead = async (user: string, name: string) =>
  (await q(db, user, "select 1 from storage.objects where bucket_id = 'checkin-photos' and name = $1", [name])).length === 1;

describe("§13 photo storage", () => {
  it("DB-13.1 the checkin-photos bucket exists and is private", async () => {
    const { rows } = await db.query("select id, name, public from storage.buckets where id = 'checkin-photos'");
    expect(rows).toEqual([{ id: "checkin-photos", name: "checkin-photos", public: false }]);
  });

  it("DB-13.2 users upload only into their own folder of the bucket", async () => {
    const [a, b] = await users(2);
    await upload(a, `${a}/${uuid()}.jpg`);
    await expect(upload(a, `${b}/${uuid()}.jpg`)).rejects.toThrow(/row-level security/);
    await expect(upload(a, `${uuid()}.jpg`)).rejects.toThrow(/row-level security/);
    await db.query("insert into storage.buckets (id, name) values ('other', 'other') on conflict do nothing");
    await expect(upload(a, `${a}/${uuid()}.jpg`, "other")).rejects.toThrow(/row-level security/);
  });

  it("DB-13.3 users read and delete their own photos, and cannot delete anyone else's", async () => {
    const [a, b] = await users(2);
    const mine = `${a}/${uuid()}.jpg`;
    await upload(a, mine);
    expect(await canRead(a, mine)).toBe(true);
    expect(await canRead(b, mine)).toBe(false);
    expect(await rowCount(b, "delete from storage.objects where name = $1", [mine])).toBe(0);
    expect(await rowCount(a, "delete from storage.objects where name = $1", [mine])).toBe(1);
  });

  it("DB-13.4 friends can read the photo and thumbnail of a shared check-in, but not of a private one", async () => {
    const [owner, friend, stranger] = await users(3);
    await befriend(db, owner, friend);
    const photo = `${owner}/${uuid()}.jpg`;
    const thumb = `${owner}/${uuid()}-thumb.jpg`;
    const privPhoto = `${owner}/${uuid()}.jpg`;
    for (const n of [photo, thumb, privPhoto]) await putObject(n);
    await addCheckin(db, owner, product, { visibility: "friends", photoPath: photo, thumbPath: thumb });
    await addCheckin(db, owner, product, { visibility: "private", photoPath: privPhoto });
    expect(await canRead(friend, photo)).toBe(true);
    expect(await canRead(friend, thumb)).toBe(true);
    expect(await canRead(friend, privPhoto)).toBe(false);
    expect(await canRead(stranger, photo)).toBe(false);
    expect(await canRead(owner, privPhoto)).toBe(true);
    // Friends still can't delete them.
    expect(await rowCount(friend, "delete from storage.objects where name = $1", [photo])).toBe(0);
  });

  it("DB-13.5 a photo is only readable through a check-in its owner shared", async () => {
    const [owner, other] = await users(2);
    const photo = `${owner}/${uuid()}.jpg`;
    await putObject(photo);
    await addCheckin(db, owner, product, { visibility: "private", photoPath: photo });
    // `other` learned the path (e.g. while they were friends) and points their own check-in at it.
    await q(db, other, "insert into checkins (product_id, rating, photo_path) values ($1, 3, $2)", [product, photo]);
    expect(await canRead(other, photo)).toBe(false);
  });
});

describe("§14 delete_my_account", () => {
  it("DB-14.1 refuses with 'Not signed in' when there is no signed-in user", async () => {
    await expect(
      db.transaction(async (tx) => {
        await tx.exec("set local role authenticated");
        await tx.query("select public.delete_my_account()");
      }),
    ).rejects.toThrow("Not signed in");
  });

  it("DB-14.2 deletes the caller and everything of theirs, keeps their catalog additions, and leaves others alone", async () => {
    const [me, friend, other] = await users(3);
    // My stuff.
    const brand = (await q<{ id: string }>(db, me, "insert into brands (name, created_by) values ($1, $2) returning id", [`Mine ${uuid()}`, me]))[0].id;
    const myTin = (await q<{ id: string }>(db, me, "insert into products (brand_id, name, species, created_by) values ($1, 'My tin', 'tuna', $2) returning id", [brand, me]))[0].id;
    const myCheckin = await addCheckin(db, me, product, { visibility: "friends" });
    await q(db, me, "insert into wishlist (product_id) values ($1)", [product]);
    await befriend(db, me, friend);
    await db.query("insert into friendships (requester, addressee) values ($1, $2)", [other, me]);
    const blockedBy = (await users(1))[0];
    await q(db, blockedBy, "insert into blocks (blocked) values ($1)", [me]);
    await q(db, me, "insert into blocks (blocked) values ($1)", [other]);
    // Others' stuff that involves me.
    const friendCheckin = await addCheckin(db, friend, product, { visibility: "friends" });
    await q(db, me, "insert into toasts (checkin_id) values ($1)", [friendCheckin]);
    await q(db, friend, "insert into toasts (checkin_id) values ($1)", [myCheckin]);
    await q(db, me, "insert into reports (reported_user, checkin_id) values ($1, $2)", [friend, friendCheckin]);
    await q(db, other, "insert into reports (reported_user, reason) values ($1, 'spam')", [me]);
    await q(db, friend, "insert into reports (reported_user, reason) values ($1, 'other')", [other]);

    await q(db, me, "select public.delete_my_account()");

    const count = async (sql: string, params: unknown[]) => (await db.query<{ n: number }>(`select count(*)::int n from ${sql}`, params)).rows[0].n;
    expect(await count("auth.users where id = $1", [me])).toBe(0);
    expect(await count("profiles where id = $1", [me])).toBe(0);
    expect(await count("checkins where user_id = $1", [me])).toBe(0);
    expect(await count("wishlist where user_id = $1", [me])).toBe(0);
    expect(await count("friendships where $1 in (requester, addressee)", [me])).toBe(0);
    expect(await count("blocks where $1 in (blocker, blocked)", [me])).toBe(0);
    expect(await count("toasts where user_id = $1 or checkin_id = $2", [me, myCheckin])).toBe(0);
    expect(await count("reports where reporter = $1 or reported_user = $1", [me])).toBe(0);
    // Catalog additions stay, unowned.
    expect((await db.query("select created_by from brands where id = $1", [brand])).rows).toEqual([{ created_by: null }]);
    expect((await db.query("select created_by from products where id = $1", [myTin])).rows).toEqual([{ created_by: null }]);
    // Everyone else is untouched.
    expect(await count("auth.users where id = any($1)", [[friend, other, blockedBy]])).toBe(3);
    expect(await count("checkins where id = $1", [friendCheckin])).toBe(1);
    expect(await count("reports where reporter = $1", [friend])).toBe(1);
  });
});
