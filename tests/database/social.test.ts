// SPEC database §5, §7–§11: friends-only check-ins, friendships, blocks, are_friends,
// find_profile_by_email, toasts and reports.
import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { addCheckin, addProduct, asUser, befriend, bootDb, createUser, q } from "./db";

let db: PGlite;
let product: string;
beforeAll(async () => {
  db = await bootDb({ seed: false });
  product = await addProduct(db);
});

const users = (n: number) => Promise.all(Array.from({ length: n }, () => createUser(db)));
const rowCount = async (user: string, sql: string, params: unknown[] = []) =>
  asUser(db, user, async (tx) => (await tx.query(sql, params)).affectedRows ?? 0);
const canSee = async (user: string, checkin: string) => (await q(db, user, "select 1 from checkins where id = $1", [checkin])).length === 1;
const friendshipRows = async (a: string, b: string) =>
  (await db.query<{ requester: string; addressee: string; status: string }>(
    "select requester, addressee, status from friendships where (requester = $1 and addressee = $2) or (requester = $2 and addressee = $1)",
    [a, b],
  )).rows;
const areFriends = async (asWho: string, a: string, b: string) =>
  (await q<{ f: boolean }>(db, asWho, "select are_friends($1, $2) f", [a, b]))[0].f;

describe("§5 friends-only check-ins", () => {
  it("DB-5.4 'friends' check-ins are visible to accepted friends only", async () => {
    const [owner, friend, requested, stranger] = await users(4);
    await befriend(db, friend, owner);
    await db.query("insert into friendships (requester, addressee) values ($1, $2)", [requested, owner]);
    const shared = await addCheckin(db, owner, product, { visibility: "friends" });
    const priv = await addCheckin(db, owner, product, { visibility: "private" });
    expect(await canSee(owner, shared)).toBe(true);
    expect(await canSee(friend, shared)).toBe(true);
    expect(await canSee(friend, priv)).toBe(false);
    expect(await canSee(requested, shared)).toBe(false);
    expect(await canSee(stranger, shared)).toBe(false);
    // Friends still can't change it.
    expect(await rowCount(friend, "update checkins set note = 'x' where id = $1", [shared])).toBe(0);
    expect(await rowCount(friend, "delete from checkins where id = $1", [shared])).toBe(0);
  });

  it("DB-5.4 a block in either direction hides shared check-ins, even if a friendship row remains", async () => {
    const [owner, friend] = await users(2);
    await befriend(db, owner, friend);
    const shared = await addCheckin(db, owner, product, { visibility: "friends" });
    // Insert the block without its trigger to prove are_friends itself checks blocks.
    await db.exec("alter table blocks disable trigger on_block_created");
    await db.query("insert into blocks (blocker, blocked) values ($1, $2)", [friend, owner]);
    await db.exec("alter table blocks enable trigger on_block_created");
    expect(await friendshipRows(owner, friend)).toHaveLength(1);
    expect(await canSee(friend, shared)).toBe(false);
  });
});

describe("§7 friendships", () => {
  it("DB-7.1 status defaults to pending, must be pending/accepted, and nobody can befriend themselves", async () => {
    const [a, b] = await users(2);
    const [row] = await q<{ status: string; accepted_at: Date | null }>(db, a, "insert into friendships (requester, addressee) values ($1, $2) returning status, accepted_at", [a, b]);
    expect(row).toEqual({ status: "pending", accepted_at: null });
    await expect(db.query("update friendships set status = 'blocked' where requester = $1", [a])).rejects.toThrow();
    await expect(db.query("insert into friendships (requester, addressee) values ($1, $1)", [a])).rejects.toThrow(/check/);
  });

  it("DB-7.2 only one friendship per pair, whichever way round", async () => {
    const [a, b] = await users(2);
    await q(db, a, "insert into friendships (requester, addressee) values ($1, $2)", [a, b]);
    await expect(q(db, b, "insert into friendships (requester, addressee) values ($1, $2)", [b, a])).rejects.toThrow(/friendships_pair_key/);
    await expect(q(db, a, "insert into friendships (requester, addressee) values ($1, $2)", [a, b])).rejects.toThrow(/duplicate key/);
  });

  it("DB-7.3 a friendship is visible only to its two people", async () => {
    const [a, b, c] = await users(3);
    await q(db, a, "insert into friendships (requester, addressee) values ($1, $2)", [a, b]);
    const sel = "select * from friendships where requester = $1";
    expect(await q(db, a, sel, [a])).toHaveLength(1);
    expect(await q(db, b, sel, [a])).toHaveLength(1);
    expect(await q(db, c, sel, [a])).toHaveLength(0);
  });

  it("DB-7.4 requests can only be sent as yourself, and only as pending", async () => {
    const [a, b, c] = await users(3);
    await expect(q(db, a, "insert into friendships (requester, addressee) values ($1, $2)", [b, c])).rejects.toThrow(/row-level security/);
    await expect(q(db, a, "insert into friendships (requester, addressee, status) values ($1, $2, 'accepted')", [a, b])).rejects.toThrow(/row-level security/);
    expect(await friendshipRows(a, b)).toEqual([]);
  });

  it("DB-7.5 only the invited person can accept", async () => {
    const [a, b] = await users(2);
    await q(db, a, "insert into friendships (requester, addressee) values ($1, $2)", [a, b]);
    const accept = "update friendships set status = 'accepted', accepted_at = now() where requester = $1 and addressee = $2";
    expect(await rowCount(a, accept, [a, b])).toBe(0);
    expect((await friendshipRows(a, b))[0].status).toBe("pending");
    expect(await areFriends(a, a, b)).toBe(false);
    expect(await rowCount(b, accept, [a, b])).toBe(1);
    expect((await friendshipRows(a, b))[0].status).toBe("accepted");
    // Accepted friendships can't be turned back into a request.
    await expect(rowCount(b, "update friendships set status = 'pending' where requester = $1", [a])).rejects.toThrow(/row-level security/);
  });

  it("DB-7.6 accepting cannot change who the friendship is between", async () => {
    const [a, b, victim] = await users(3);
    await q(db, a, "insert into friendships (requester, addressee) values ($1, $2)", [a, b]);
    const secret = await addCheckin(db, victim, product, { visibility: "friends" });
    // b "accepts" a's request but swaps the requester for someone who never asked.
    await rowCount(b, "update friendships set requester = $3, status = 'accepted' where requester = $1 and addressee = $2", [a, b, victim]).catch(() => 0);
    expect(await areFriends(b, b, victim)).toBe(false);
    expect(await canSee(b, secret)).toBe(false);
  });

  it("DB-7.7 either person can cancel, decline or unfriend; others cannot", async () => {
    const [a, b, c] = await users(3);
    await befriend(db, a, b);
    const del = "delete from friendships where requester = $1 and addressee = $2";
    expect(await rowCount(c, del, [a, b])).toBe(0);
    expect(await rowCount(b, del, [a, b])).toBe(1);
    await q(db, a, "insert into friendships (requester, addressee) values ($1, $2)", [a, c]);
    expect(await rowCount(a, del, [a, c])).toBe(1);
  });

  it("DB-7.8 you cannot send a request to someone you blocked", async () => {
    const [a, b, c] = await users(3);
    await q(db, a, "insert into blocks (blocked) values ($1)", [b]);
    await expect(q(db, a, "insert into friendships (requester, addressee) values ($1, $2)", [a, b])).rejects.toThrow(/row-level security/);
    await q(db, a, "insert into friendships (requester, addressee) values ($1, $2)", [a, c]);
  });

  it("DB-7.9 you cannot send a request to someone who blocked you", async () => {
    const [a, b] = await users(2);
    await q(db, a, "insert into blocks (blocked) values ($1)", [b]);
    await expect(q(db, b, "insert into friendships (requester, addressee) values ($1, $2)", [b, a])).rejects.toThrow(/row-level security/);
  });
});

describe("§8 blocks and are_friends", () => {
  it("DB-8.1 blocker defaults to the caller; nobody can block themselves or block twice", async () => {
    const [a, b] = await users(2);
    const [row] = await q<{ blocker: string }>(db, a, "insert into blocks (blocked) values ($1) returning blocker", [b]);
    expect(row.blocker).toBe(a);
    await expect(q(db, a, "insert into blocks (blocked) values ($1)", [b])).rejects.toThrow(/duplicate key/);
    await expect(q(db, a, "insert into blocks (blocked) values ($1)", [a])).rejects.toThrow(/check/);
  });

  it("DB-8.2 users see, create and remove only their own blocks", async () => {
    const [a, b, c] = await users(3);
    await q(db, a, "insert into blocks (blocked) values ($1)", [b]);
    expect(await q(db, b, "select * from blocks where blocked = $1", [b])).toEqual([]);
    expect(await q(db, a, "select * from blocks where blocked = $1", [b])).toHaveLength(1);
    await expect(q(db, c, "insert into blocks (blocker, blocked) values ($1, $2)", [b, a])).rejects.toThrow(/row-level security/);
    expect(await rowCount(b, "delete from blocks where blocker = $1", [a])).toBe(0);
    expect(await rowCount(a, "delete from blocks where blocked = $1", [b])).toBe(1);
  });

  it("DB-8.3 blocking someone ends any friendship or pending request with them, either way round", async () => {
    const [a, b, c, d] = await users(4);
    await befriend(db, b, a);
    await db.query("insert into friendships (requester, addressee) values ($1, $2)", [a, c]);
    await befriend(db, a, d);
    await q(db, a, "insert into blocks (blocked) values ($1)", [b]);
    await q(db, a, "insert into blocks (blocked) values ($1)", [c]);
    expect(await friendshipRows(a, b)).toEqual([]);
    expect(await friendshipRows(a, c)).toEqual([]);
    expect(await friendshipRows(a, d)).toHaveLength(1);
    // Unblocking does not restore the friendship.
    await q(db, a, "delete from blocks where blocked = $1", [b]);
    expect(await friendshipRows(a, b)).toEqual([]);
  });

  it("DB-8.4 are_friends is true only for an accepted friendship with no block, in either argument order", async () => {
    const [a, b, c, x] = await users(4);
    await befriend(db, a, b);
    await db.query("insert into friendships (requester, addressee) values ($1, $2)", [a, c]);
    expect(await areFriends(x, a, b)).toBe(true);
    expect(await areFriends(x, b, a)).toBe(true);
    expect(await areFriends(x, a, c)).toBe(false);
    expect(await areFriends(x, a, x)).toBe(false);
    await db.exec("alter table blocks disable trigger on_block_created");
    await db.query("insert into blocks (blocker, blocked) values ($1, $2)", [b, a]);
    await db.exec("alter table blocks enable trigger on_block_created");
    expect(await areFriends(x, a, b)).toBe(false);
    expect(await areFriends(x, b, a)).toBe(false);
  });
});

describe("§9 find_profile_by_email", () => {
  it("DB-9.1 finds one person by exact email, ignoring case and surrounding spaces; never partial matches", async () => {
    const id = await createUser(db, { email: "Lucia.Tins@Example.com", displayName: "Lucía" });
    const [me] = await users(1);
    const find = (e: string) => q<{ id: string; display_name: string }>(db, me, "select * from find_profile_by_email($1)", [e]);
    expect(await find("lucia.tins@example.com")).toEqual([{ id, display_name: "Lucía" }]);
    expect(await find("  LUCIA.TINS@EXAMPLE.COM ")).toEqual([{ id, display_name: "Lucía" }]);
    expect(await find("lucia.tins@example")).toEqual([]);
    expect(await find("%@example.com")).toEqual([]);
    expect(await find("nobody@example.com")).toEqual([]);
  });
});

describe("§10 toasts", () => {
  it("DB-10.1 one toast per person per check-in; user_id defaults to the caller", async () => {
    const [a, b] = await users(2);
    await befriend(db, a, b);
    const c = await addCheckin(db, a, product, { visibility: "friends" });
    const [t] = await q<{ user_id: string }>(db, b, "insert into toasts (checkin_id) values ($1) returning user_id", [c]);
    expect(t.user_id).toBe(b);
    await expect(q(db, b, "insert into toasts (checkin_id) values ($1)", [c])).rejects.toThrow(/duplicate key/);
    await expect(q(db, b, "insert into toasts (checkin_id, user_id) values ($1, $2)", [c, a])).rejects.toThrow(/row-level security/);
  });

  it("DB-10.2 people can toast only check-ins they can see", async () => {
    const [a, friend, stranger] = await users(3);
    await befriend(db, a, friend);
    const shared = await addCheckin(db, a, product, { visibility: "friends" });
    const priv = await addCheckin(db, a, product, { visibility: "private" });
    await q(db, a, "insert into toasts (checkin_id) values ($1)", [priv]);
    await q(db, friend, "insert into toasts (checkin_id) values ($1)", [shared]);
    await expect(q(db, friend, "insert into toasts (checkin_id) values ($1)", [priv])).rejects.toThrow(/row-level security/);
    await expect(q(db, stranger, "insert into toasts (checkin_id) values ($1)", [shared])).rejects.toThrow(/row-level security/);
  });

  it("DB-10.3 toasts are visible exactly when their check-in is", async () => {
    const [a, friend, other, stranger] = await users(4);
    await befriend(db, a, friend);
    await befriend(db, a, other);
    const shared = await addCheckin(db, a, product, { visibility: "friends" });
    await q(db, friend, "insert into toasts (checkin_id) values ($1)", [shared]);
    await q(db, other, "insert into toasts (checkin_id) values ($1)", [shared]);
    const sel = "select user_id from toasts where checkin_id = $1";
    expect(await q(db, a, sel, [shared])).toHaveLength(2);
    expect(await q(db, friend, sel, [shared])).toHaveLength(2);
    expect(await q(db, stranger, sel, [shared])).toHaveLength(0);
    await db.query("update checkins set visibility = 'private' where id = $1", [shared]);
    expect(await q(db, friend, sel, [shared])).toHaveLength(0);
    expect(await q(db, a, sel, [shared])).toHaveLength(2);
  });

  it("DB-10.4 people remove only their own toasts", async () => {
    const [a, friend] = await users(2);
    await befriend(db, a, friend);
    const shared = await addCheckin(db, a, product, { visibility: "friends" });
    await q(db, friend, "insert into toasts (checkin_id) values ($1)", [shared]);
    expect(await rowCount(a, "delete from toasts where checkin_id = $1", [shared])).toBe(0);
    expect(await rowCount(friend, "update toasts set created_at = now() where checkin_id = $1", [shared])).toBe(0);
    expect(await rowCount(friend, "delete from toasts where checkin_id = $1", [shared])).toBe(1);
  });

  it("DB-10.5 deleting a check-in removes its toasts", async () => {
    const [a] = await users(1);
    const c = await addCheckin(db, a, product);
    await q(db, a, "insert into toasts (checkin_id) values ($1)", [c]);
    await q(db, a, "delete from checkins where id = $1", [c]);
    expect((await db.query("select 1 from toasts where checkin_id = $1", [c])).rows).toEqual([]);
  });
});

describe("§11 reports", () => {
  it("DB-11.1 reports are filed as the caller (reporter defaults to auth.uid())", async () => {
    const [a, b] = await users(2);
    await befriend(db, a, b);
    const c = await addCheckin(db, b, product, { visibility: "friends" });
    await asUser(db, a, (tx) => tx.query("insert into reports (checkin_id, reported_user, reason) values ($1, $2, 'rude')", [c, b]));
    const { rows } = await db.query<{ reporter: string }>("select reporter from reports where checkin_id = $1", [c]);
    expect(rows).toEqual([{ reporter: a }]);
    await expect(asUser(db, a, (tx) => tx.query("insert into reports (reporter, reported_user) values ($1, $1)", [b]))).rejects.toThrow(/row-level security/);
    // Every field but the reporter is optional.
    await asUser(db, a, (tx) => tx.query("insert into reports default values"));
  });

  it("DB-11.2 nobody but an admin can read or delete reports through the API, not even the reporter", async () => {
    const [a, b] = await users(2);
    await asUser(db, a, (tx) => tx.query("insert into reports (reported_user) values ($1)", [b]));
    expect(await q(db, a, "select * from reports")).toEqual([]);
    expect(await q(db, b, "select * from reports")).toEqual([]);
    expect(await rowCount(a, "update reports set reason = 'x' where reporter = $1", [a])).toBe(0);
    expect(await rowCount(a, "delete from reports where reporter = $1", [a])).toBe(0);
    // Returning the inserted row needs read access, so it fails.
    await expect(q(db, a, "insert into reports (reported_user) values ($1) returning id", [b])).rejects.toThrow(/row-level security/);
  });

  it("DB-11.3 a deleted check-in leaves its reports with checkin_id cleared", async () => {
    const [a, b] = await users(2);
    const c = await addCheckin(db, b, product);
    const id = (await db.query<{ id: string }>("insert into reports (reporter, checkin_id, reported_user) values ($1, $2, $3) returning id", [a, c, b])).rows[0].id;
    await db.query("delete from checkins where id = $1", [c]);
    expect((await db.query("select checkin_id from reports where id = $1", [id])).rows).toEqual([{ checkin_id: null }]);
  });
});
