// SPEC server §8: social server actions in src/app/social-actions.ts
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { redirectOf, reset, state } from "./mocks";
import type { FakeSupabase } from "./fakeSupabase";

vi.mock("next/cache", async () => {
  const { state } = await import("./mocks");
  return { revalidatePath: (...a: unknown[]) => void state.revalidated.push(a) };
});
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT;${url}`);
  },
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [], set: () => {} }) }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), connection: async () => {} }));
vi.mock("@supabase/ssr", async () => {
  const { state } = await import("./mocks");
  return { createServerClient: () => state.fake.client };
});

const social = await import("@/app/social-actions");
const {
  addFriend, addFriendByEmail, removeFriend, blockUser, unblockUser, toggleToast, reportCheckin,
  setDefaultVisibility, shareAllCheckins, updateDisplayName,
} = social;

let fake: FakeSupabase;
const ME = "user-1";
const LAYOUT = [["/", "layout"]];
beforeEach(() => {
  fake = reset({ id: ME });
});
afterEach(() => {
  vi.useRealTimers();
});

const emailForm = (email?: string) => {
  const f = new FormData();
  if (email !== undefined) f.set("email", email);
  return f;
};

describe("§8.0 signed-out callers", () => {
  it("SRV-1.5 every social action redirects a signed-out caller to /login without touching data", async () => {
    const runs = [
      () => addFriend("u2"),
      () => addFriendByEmail({}, emailForm("a@b.c")),
      () => removeFriend("u2"),
      () => blockUser("u2"),
      () => unblockUser("u2"),
      () => toggleToast("c1", false),
      () => reportCheckin("c1", "u2", "spam"),
      () => setDefaultVisibility("friends"),
      () => shareAllCheckins(),
      () => updateDisplayName(new FormData()),
    ];
    for (const run of runs) {
      fake = reset(null);
      expect(await redirectOf(run())).toBe("/login");
      expect(fake.chains).toEqual([]);
      expect(state.revalidated).toEqual([]);
    }
  });
});

describe("§8.1 addFriend", () => {
  it("SRV-8.1 ignores a request to befriend yourself", async () => {
    await addFriend(ME);
    expect(fake.chains).toEqual([]);
    expect(state.revalidated).toEqual([]);
  });

  it("SRV-8.2 accepts their pending request when they already asked", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-05-01T12:00:00Z"));
    fake.respond = (c) => (c.steps[0][0] === "select" ? { data: { status: "pending" } } : undefined);
    await addFriend("u2");
    expect(fake.chains[0].steps).toEqual([
      ["select", ["status"]],
      ["eq", ["requester", "u2"]],
      ["eq", ["addressee", ME]],
      ["maybeSingle", []],
    ]);
    expect(fake.chains[1]).toEqual({
      kind: "from",
      target: "friendships",
      args: [],
      steps: [
        ["update", [{ status: "accepted", accepted_at: "2026-05-01T12:00:00.000Z" }]],
        ["eq", ["requester", "u2"]],
        ["eq", ["addressee", ME]],
      ],
    });
  });

  it("SRV-8.3 otherwise sends a new request from the user", async () => {
    await addFriend("u2");
    expect(fake.chains[1]).toEqual({ kind: "from", target: "friendships", args: [], steps: [["insert", [{ requester: ME, addressee: "u2" }]]] });
  });

  it("SRV-8.4 refreshes the app after a change", async () => {
    await addFriend("u2");
    expect(state.revalidated).toEqual(LAYOUT);
  });
});

describe("§8.2 addFriendByEmail", () => {
  it("SRV-8.5 asks for an email address when the input has no @", async () => {
    for (const e of [undefined, "", "   ", "bob.example.com"]) {
      expect(await addFriendByEmail({}, emailForm(e))).toEqual({ error: "Enter their email address." });
    }
    expect(fake.chains).toEqual([]);
  });

  it("SRV-8.6 looks the trimmed email up and says when no one has it", async () => {
    expect(await addFriendByEmail({}, emailForm("  bob@example.com "))).toEqual({
      error: "No one with that email is on afishionado yet. Send them your invite link instead.",
    });
    expect(fake.chains).toEqual([
      { kind: "rpc", target: "find_profile_by_email", args: [{ p_email: "bob@example.com" }], steps: [["maybeSingle", []]] },
    ]);
  });

  it("SRV-8.7 refuses your own email", async () => {
    fake.respond = (c) => (c.target === "find_profile_by_email" ? { data: { id: ME, display_name: "Me" } } : undefined);
    expect(await addFriendByEmail({}, emailForm("me@example.com"))).toEqual({ error: "That's you!" });
    expect(fake.on("friendships")).toEqual([]);
  });

  it("SRV-8.8 sends the request and reports their name, or the email when they have none", async () => {
    fake.respond = (c) => (c.target === "find_profile_by_email" ? { data: { id: "u2", display_name: "Bob" } } : undefined);
    expect(await addFriendByEmail({}, emailForm("bob@example.com"))).toEqual({ sent: "Bob" });
    expect(fake.on("friendships")[1].steps).toEqual([["insert", [{ requester: ME, addressee: "u2" }]]]);
    expect(state.revalidated).toEqual(LAYOUT);

    fake = reset();
    fake.respond = (c) => (c.target === "find_profile_by_email" ? { data: { id: "u3", display_name: null } } : undefined);
    expect(await addFriendByEmail({}, emailForm("cat@example.com"))).toEqual({ sent: "cat@example.com" });
  });
});

describe("§8.3 other social actions", () => {
  it("SRV-8.9 removeFriend deletes the friendship whichever way round it was made", async () => {
    await removeFriend("u2");
    expect(fake.chains).toEqual([
      {
        kind: "from",
        target: "friendships",
        args: [],
        steps: [["delete", []], ["or", [`and(requester.eq.${ME},addressee.eq.u2),and(requester.eq.u2,addressee.eq.${ME})`]]],
      },
    ]);
    expect(state.revalidated).toEqual(LAYOUT);
  });

  it("SRV-8.10 blockUser blocks someone else but never yourself", async () => {
    await blockUser("u2");
    expect(fake.chains).toEqual([{ kind: "from", target: "blocks", args: [], steps: [["insert", [{ blocked: "u2" }]]] }]);
    fake = reset();
    await blockUser(ME);
    expect(fake.chains).toEqual([]);
    expect(state.revalidated).toEqual(LAYOUT);
  });

  it("SRV-8.11 unblockUser deletes the block on that person", async () => {
    await unblockUser("u2");
    expect(fake.chains).toEqual([{ kind: "from", target: "blocks", args: [], steps: [["delete", []], ["eq", ["blocked", "u2"]]] }]);
    expect(state.revalidated).toEqual(LAYOUT);
  });

  it("SRV-8.12 toggleToast removes the user's toast or adds one", async () => {
    await toggleToast("c1", true);
    expect(fake.chains[0].steps).toEqual([["delete", []], ["eq", ["checkin_id", "c1"]], ["eq", ["user_id", ME]]]);
    await toggleToast("c1", false);
    expect(fake.chains[1]).toEqual({ kind: "from", target: "toasts", args: [], steps: [["insert", [{ checkin_id: "c1" }]]] });
    expect(state.revalidated).toEqual([...LAYOUT, ...LAYOUT]);
  });

  it("SRV-8.13 reportCheckin files a report with the reason cut to 500 characters, or none", async () => {
    await reportCheckin("c1", "u2", "x".repeat(600));
    await reportCheckin("c1", "u2", "");
    expect(fake.chains.map((c) => c.steps)).toEqual([
      [["insert", [{ checkin_id: "c1", reported_user: "u2", reason: "x".repeat(500) }]]],
      [["insert", [{ checkin_id: "c1", reported_user: "u2", reason: null }]]],
    ]);
    expect(fake.chains[0].target).toBe("reports");
    expect(state.revalidated).toEqual([]);
  });

  it("SRV-8.14 setDefaultVisibility updates the user's profile", async () => {
    await setDefaultVisibility("friends");
    expect(fake.chains).toEqual([
      { kind: "from", target: "profiles", args: [], steps: [["update", [{ default_visibility: "friends" }]], ["eq", ["id", ME]]] },
    ]);
    expect(state.revalidated).toEqual(LAYOUT);
  });

  it("SRV-8.15 shareAllCheckins turns the user's private check-ins into friends-only ones", async () => {
    await shareAllCheckins();
    expect(fake.chains).toEqual([
      {
        kind: "from",
        target: "checkins",
        args: [],
        steps: [["update", [{ visibility: "friends" }]], ["eq", ["user_id", ME]], ["eq", ["visibility", "private"]]],
      },
    ]);
    expect(state.revalidated).toEqual(LAYOUT);
  });

  it("SRV-8.16 updateDisplayName saves a trimmed name of at most 40 characters and ignores a blank one", async () => {
    const f = new FormData();
    f.set("display_name", `  ${"n".repeat(50)}  `);
    await updateDisplayName(f);
    expect(fake.chains[0].steps).toEqual([["update", [{ display_name: "n".repeat(40) }]], ["eq", ["id", ME]]]);
    fake = reset();
    f.set("display_name", "   ");
    await updateDisplayName(f);
    expect(fake.chains).toEqual([]);
    expect(state.revalidated).toEqual(LAYOUT);
  });
});
