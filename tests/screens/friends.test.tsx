// @vitest-environment jsdom
// SPEC screens §15 (friends), §16 (someone's profile, /u/[id])
import { screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import FriendsPage from "@/app/(app)/friends/page";
import ProfilePage from "@/app/(app)/u/[id]/page";
import { ANN, BOB, ME, checkin, friendship, product, profile } from "./helpers/fixtures";
import { hrefOf, props, renderServer } from "./helpers/render";
import { setClient } from "./helpers/server-mock";
import { formActionOf, propsOf } from "./helpers/stubs";

vi.mock("@/lib/supabase/server", () => import("./helpers/server-mock"));
vi.mock("next/navigation", () => import("./helpers/navigation-mock"));
vi.mock("@/app/social-actions", async () =>
  (await import("./helpers/stubs")).actionsModule("addFriend", "removeFriend", "blockUser", "unblockUser"),
);
vi.mock("@/components/InviteLink", async () => (await import("./helpers/stubs")).stubModule("InviteLink"));
vi.mock("@/components/AddFriendForm", async () => (await import("./helpers/stubs")).stubModule("AddFriendForm"));

const section = (heading: string | RegExp) => screen.getByRole("heading", { level: 2, name: heading }).closest("section")!;

describe("SCR-15 friends", () => {
  it("SCR-15.1 titled Friends, back to /me; invite link to my profile and add-by-email form", async () => {
    setClient({ user: ME, tables: {} });
    await renderServer(<FriendsPage />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Friends");
    expect(hrefOf("Back")).toBe("/me");
    expect(propsOf("InviteLink")).toEqual({ url: `https://afishionado.app/u/${ME.id}` });
    expect(screen.getByTestId("stub-AddFriendForm")).toBeInTheDocument();
  });

  it("SCR-15.2 with nobody: Friends (0) with an explanation; no request sections", async () => {
    setClient({ user: ME, tables: {} });
    await renderServer(<FriendsPage />);
    expect(screen.getByText("Friends (0)")).toBeInTheDocument();
    expect(screen.getByText("No friends yet. Their shared check-ins will show up in your feed.")).toBeInTheDocument();
    expect(screen.queryByText("Friend requests")).toBeNull();
    expect(screen.queryByText("Waiting for them to accept")).toBeNull();
  });

  it("SCR-15.3 lists friends, incoming and outgoing requests, each linking to the person's profile", async () => {
    setClient({
      user: ME,
      tables: {
        friendships: [friendship(ME.id, ANN, "accepted"), friendship(BOB, ME.id, "pending"), friendship(ME.id, "cat", "pending")],
        profiles: [profile(ANN, "ann"), profile(BOB, "Bob")],
      },
    });
    await renderServer(<FriendsPage />);
    const friends = section("Friends (1)");
    expect(within(friends).getByText("ann").closest("a")).toHaveAttribute("href", `/u/${ANN}`);
    expect(within(friends).getByText("A")).toBeInTheDocument(); // initial avatar, upper-cased

    const incoming = section("Friend requests");
    expect(within(incoming).getByText("Bob").closest("a")).toHaveAttribute("href", `/u/${BOB}`);
    expect(formActionOf("Accept")).toBe(`action:addFriend(${BOB})`);
    expect(formActionOf("Decline")).toBe(`action:removeFriend(${BOB})`);

    const outgoing = section("Waiting for them to accept");
    // No profile row → "Someone".
    expect(within(outgoing).getByText("Someone").closest("a")).toHaveAttribute("href", "/u/cat");
    expect(formActionOf("Cancel")).toBe("action:removeFriend(cat)");
  });
});

describe("SCR-16 someone's profile", () => {
  const render = (id: string) => renderServer(<ProfilePage {...props({ id })} />);

  it("SCR-16.1 my own id redirects to /me", async () => {
    setClient({ user: ME, tables: { profiles: [profile(ME.id, "Me")] } });
    await expect(render(ME.id)).rejects.toMatchObject({ digest: "NEXT_REDIRECT:/me" });
  });

  it("SCR-16.2 an unknown user is a 404", async () => {
    setClient({ user: ME, tables: {} });
    await expect(render("ghost")).rejects.toMatchObject({ digest: "NEXT_NOT_FOUND" });
  });

  it("SCR-16.3 a stranger: name (or 'Someone'), Add friend + Block, and a note about sharing", async () => {
    setClient({ user: ME, tables: { profiles: [profile(ANN, "Ann")] } });
    await render(ANN);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Ann");
    expect(hrefOf("Back")).toBe("/friends");
    expect(formActionOf("Add friend")).toBe(`action:addFriend(${ANN})`);
    expect(formActionOf("Block")).toBe(`action:blockUser(${ANN})`);
    expect(screen.getByText("Once you're friends, you'll see the check-ins Ann shares.")).toBeInTheDocument();
    setClient({ user: ME, tables: { profiles: [profile(ANN, null)] } });
    await render(ANN);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Someone");
  });

  it("SCR-16.4 request states: sent → Cancel; received → Accept/Decline", async () => {
    setClient({ user: ME, tables: { profiles: [profile(ANN, "Ann")], friendships: [friendship(ME.id, ANN, "pending")] } });
    await render(ANN);
    expect(formActionOf("Request sent · Cancel")).toBe(`action:removeFriend(${ANN})`);
    expect(formActionOf("Block")).toBe(`action:blockUser(${ANN})`);
    setClient({ user: ME, tables: { profiles: [profile(ANN, "Ann")], friendships: [friendship(ANN, ME.id, "pending")] } });
    await render(ANN);
    expect(formActionOf("Accept")).toBe(`action:addFriend(${ANN})`);
    expect(formActionOf("Decline")).toBe(`action:removeFriend(${ANN})`);
    expect(formActionOf("Block")).toBe(`action:blockUser(${ANN})`);
  });

  it("SCR-16.8 a stranger's check-ins never show, even ones RLS returns to an admin", async () => {
    setClient({ user: ME, tables: { profiles: [profile(ANN, "Ann")], checkins: [checkin({ user_id: ANN, visibility: "friends" })] } });
    await render(ANN);
    expect(screen.queryByText("Recent check-ins")).toBeNull();
    expect(document.querySelector('a[href^="/checkins/"]')).toBeNull();
  });

  it("SCR-16.5 blocked: only Unblock, no check-ins and no note", async () => {
    setClient({ user: ME, tables: { profiles: [profile(ANN, "Ann")], blocks: [{ blocker: ME.id, blocked: ANN }] } });
    await render(ANN);
    expect(formActionOf("Unblock")).toBe(`action:unblockUser(${ANN})`);
    expect(screen.queryByText(/Once you're friends/)).toBeNull();
    expect(screen.queryByText("Shared check-ins")).toBeNull();
  });

  it("SCR-16.6 a friend: stats, badges and up to 20 recent shared check-ins with toast counts", async () => {
    const t1 = product();
    const shared = Array.from({ length: 22 }, (_, i) =>
      checkin({ user_id: ANN, visibility: "friends", product: i < 2 ? t1 : product(), rating: 5, tried_on: `2026-11-${String(i + 1).padStart(2, "0")}` }),
    );
    setClient({
      user: ME,
      tables: {
        profiles: [profile(ANN, "Ann")],
        friendships: [friendship(ANN, ME.id, "accepted")],
        // Ann's private check-in and Bob's are out even if RLS lets an admin see them (reported).
        checkins: [...shared, checkin({ user_id: ANN, visibility: "private" }), checkin({ user_id: BOB })],
        toasts: [{ checkin_id: shared[21].id, user_id: ME.id }],
      },
    });
    await render(ANN);
    expect(formActionOf("Friends ✓ · Unfriend")).toBe(`action:removeFriend(${ANN})`);
    expect(formActionOf("Block")).toBe(`action:blockUser(${ANN})`);
    expect(screen.getByText("Shared check-ins").previousElementSibling).toHaveTextContent("22");
    expect(screen.getByText("Tins").previousElementSibling).toHaveTextContent("21");
    const badges = section("Badges");
    expect(within(badges).getByText("Perfect Tin")).toBeInTheDocument();
    expect(within(badges).queryByText("Centurion")).toBeNull(); // only earned badges, no locked ones
    const recent = section("Recent check-ins");
    const cards = [...recent.querySelectorAll('a[href^="/checkins/"]')];
    expect(cards).toHaveLength(20);
    expect(cards[0]).toHaveAttribute("href", `/checkins/${shared[21].id}`);
    expect(cards[0].textContent).toContain("🥂 1");
  });

  it("SCR-16.7 a friend who has shared nothing", async () => {
    setClient({ user: ME, tables: { profiles: [profile(ANN, "Ann")], friendships: [friendship(ME.id, ANN, "accepted")] } });
    await render(ANN);
    expect(screen.getByText("Ann hasn't shared any check-ins yet.")).toBeInTheDocument();
    expect(within(section("Badges")).getByText("No badges yet.")).toBeInTheDocument();
  });
});
