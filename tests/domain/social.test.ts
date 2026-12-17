// SPEC domain §6 (friends and toasts)
import { describe, expect, it } from "vitest";
import { getFriendships, getNames, getRelationship, getToasts } from "@/lib/social";
import { fakeSupabase } from "./fake-supabase";

const ME = "me";

describe("§6 friends and toasts", () => {
  it("DOM-6.1 getFriendships splits visible friendship rows into friends, incoming and outgoing requests (other user's id)", async () => {
    const rows = [
      { requester: ME, addressee: "a", status: "accepted" },
      { requester: "b", addressee: ME, status: "accepted" },
      { requester: "c", addressee: ME, status: "pending" },
      { requester: ME, addressee: "d", status: "pending" },
    ];
    const { client, calls } = fakeSupabase(() => rows);
    expect(await getFriendships(client, ME)).toEqual({ friends: ["a", "b"], incoming: ["c"], outgoing: ["d"] });
    expect(calls[0].table).toBe("friendships");
  });

  it("DOM-6.2 getFriendships returns empty lists when there are no rows or the query fails", async () => {
    const { client } = fakeSupabase(() => null);
    expect(await getFriendships(client, ME)).toEqual({ friends: [], incoming: [], outgoing: [] });
  });

  it("DOM-6.3 getRelationship is 'self' for your own id without querying", async () => {
    const { client, from } = fakeSupabase(() => null);
    expect(await getRelationship(client, ME, ME)).toBe("self");
    expect(from).not.toHaveBeenCalled();
  });

  it("DOM-6.4 getRelationship is 'blocked' when I have blocked the other user, whatever the friendship", async () => {
    const { client, calls } = fakeSupabase((t) =>
      t === "blocks" ? { blocked: "x" } : { requester: ME, addressee: "x", status: "accepted" },
    );
    expect(await getRelationship(client, ME, "x")).toBe("blocked");
    const blocks = calls.find((c) => c.table === "blocks")!;
    expect(blocks.ops).toContainEqual(["eq", ["blocker", ME]]);
    expect(blocks.ops).toContainEqual(["eq", ["blocked", "x"]]);
  });

  it("DOM-6.5 getRelationship is friends / sent / received / none from the friendship between the two users", async () => {
    const rel = (f: unknown) => getRelationship(fakeSupabase((t) => (t === "blocks" ? null : f)).client, ME, "x");
    expect(await rel({ requester: "x", addressee: ME, status: "accepted" })).toBe("friends");
    expect(await rel({ requester: ME, addressee: "x", status: "pending" })).toBe("sent");
    expect(await rel({ requester: "x", addressee: ME, status: "pending" })).toBe("received");
    expect(await rel(null)).toBe("none");
  });

  it("DOM-6.6 getRelationship looks up the friendship in either direction", async () => {
    const { client, calls } = fakeSupabase(() => null);
    await getRelationship(client, ME, "x");
    const f = calls.find((c) => c.table === "friendships")!;
    expect(f.ops).toContainEqual(["or", ["and(requester.eq.me,addressee.eq.x),and(requester.eq.x,addressee.eq.me)"]]);
  });

  it("DOM-6.7 getNames maps each distinct id to its display name, 'Someone' when unset, and skips the query for no ids", async () => {
    const { client, calls } = fakeSupabase(() => [
      { id: "a", display_name: "Ana" },
      { id: "b", display_name: null },
    ]);
    const names = await getNames(client, ["a", "b", "a"]);
    expect([...names]).toEqual([["a", "Ana"], ["b", "Someone"]]);
    expect(calls[0].ops).toContainEqual(["in", ["id", ["a", "b"]]]);

    const empty = fakeSupabase(() => []);
    expect((await getNames(empty.client, [])).size).toBe(0);
    expect(empty.from).not.toHaveBeenCalled();
  });

  it("DOM-6.8 getToasts counts toasts per check-in, flags my own toast and names the other toasters", async () => {
    const { client } = fakeSupabase((t) =>
      t === "toasts"
        ? [
            { checkin_id: "c1", user_id: ME },
            { checkin_id: "c1", user_id: "a" },
            { checkin_id: "c1", user_id: "z" },
            { checkin_id: "c2", user_id: "a" },
          ]
        : [{ id: "a", display_name: "Ana" }, { id: ME, display_name: "Me" }],
    );
    const toasts = await getToasts(client, ME, ["c1", "c2", "c3"]);
    expect(toasts.get("c1")).toEqual({ count: 3, mine: true, names: ["Ana", "Someone"] });
    expect(toasts.get("c2")).toEqual({ count: 1, mine: false, names: ["Ana"] });
    expect(toasts.has("c3")).toBe(false);
  });

  it("DOM-6.9 getToasts returns an empty map without querying for no check-ins", async () => {
    const { client, from } = fakeSupabase(() => []);
    expect((await getToasts(client, ME, [])).size).toBe(0);
    expect(from).not.toHaveBeenCalled();
  });
});
