// @vitest-environment jsdom
// SPEC screens §3 (diary home, "/")
import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import DiaryPage from "@/app/(app)/page";
import { ANN, BOB, ME, checkin, friendship, product, profile } from "./helpers/fixtures";
import { hrefOf, props, renderServer } from "./helpers/render";
import { setClient } from "./helpers/server-mock";

vi.mock("@/lib/supabase/server", () => import("./helpers/server-mock"));
vi.mock("next/navigation", () => import("./helpers/navigation-mock"));

const render = (search: Record<string, string> = {}) => renderServer(<DiaryPage {...props({}, search)} />);
const cards = () => [...document.querySelectorAll('a[href^="/checkins/"]')];

describe("SCR-3 diary home", () => {
  it("SCR-3.1 shows the wordmark and the two tabs, My diary selected by default", async () => {
    setClient({ user: ME, tables: {} });
    await render();
    expect(document.querySelector("header")?.textContent).toContain("afishionado");
    expect(hrefOf("My diary")).toBe("/");
    expect(hrefOf("Friends")).toBe("/?view=friends");
    expect(screen.getByText("My diary").className).toContain("bg-paper");
    expect(screen.getByText("Friends").className).not.toContain("bg-paper");
  });

  it("SCR-3.2 Friends tab label counts pending incoming requests", async () => {
    setClient({ user: ME, tables: { friendships: [friendship(ANN, ME.id, "pending"), friendship(BOB, ME.id, "pending")] } });
    await render();
    expect(hrefOf("Friends · 2 new")).toBe("/?view=friends");
  });

  it("SCR-3.3 empty diary shows an invitation to log the first tin", async () => {
    setClient({ user: ME, tables: {} });
    await render();
    expect(screen.getByText("Your tin diary is empty")).toBeInTheDocument();
    expect(hrefOf("Log your first tin")).toBe("/checkin/new");
  });

  it("SCR-3.4 lists only my own check-ins, newest tried_on first, linking to each check-in", async () => {
    const old = checkin({ tried_on: "2026-11-01", product: product({ name: "Old tin" }) });
    const recent = checkin({ tried_on: "2026-12-10", product: product({ name: "Recent tin" }) });
    const sameDayEarlier = checkin({ tried_on: "2026-12-10", created_at: "2026-12-10T08:00:00Z", product: product({ name: "Morning tin" }) });
    const sameDayLater = { ...recent, created_at: "2026-12-10T20:00:00Z" };
    const theirs = checkin({ user_id: ANN, product: product({ name: "Ann tin" }) });
    setClient({ user: ME, tables: { checkins: [old, sameDayLater, sameDayEarlier, theirs] } });
    await render();
    expect(cards().map((a) => a.getAttribute("href"))).toEqual([
      `/checkins/${recent.id}`,
      `/checkins/${sameDayEarlier.id}`,
      `/checkins/${old.id}`,
    ]);
    expect(screen.queryByText("Ann tin")).toBeNull();
  });

  it("SCR-3.5 shows at most 50 check-ins", async () => {
    const many = Array.from({ length: 55 }, (_, i) => checkin({ tried_on: `2026-10-${String((i % 28) + 1).padStart(2, "0")}` }));
    setClient({ user: ME, tables: { checkins: many } });
    await render();
    expect(cards()).toHaveLength(50);
  });

  it("SCR-3.6 with no friends or requests, a 'New: tin friends' prompt links to /friends", async () => {
    setClient({ user: ME, tables: { checkins: [checkin()] } });
    await render();
    expect(hrefOf(/New: tin friends/)).toBe("/friends");
  });

  it("SCR-3.6 the friends prompt is hidden once there is a friend or a pending request", async () => {
    setClient({ user: ME, tables: { checkins: [checkin()], friendships: [friendship(ANN, ME.id, "pending")] } });
    await render();
    expect(screen.queryByText(/New: tin friends/)).toBeNull();
  });

  it("SCR-3.6 an outgoing request alone does not hide the prompt", async () => {
    setClient({ user: ME, tables: { checkins: [checkin()], friendships: [friendship(ME.id, ANN, "pending")] } });
    await render();
    expect(hrefOf(/New: tin friends/)).toBe("/friends");
  });

  it("SCR-3.7 cards show the photo thumbnail and toast count", async () => {
    const c = checkin({ photo_path: "me/a.jpg", thumb_path: "me/a_t.jpg" });
    setClient({ user: ME, tables: { checkins: [c], toasts: [{ checkin_id: c.id, user_id: ANN }, { checkin_id: c.id, user_id: BOB }] } });
    await render();
    expect(document.querySelector("img")?.getAttribute("src")).toBe("https://signed.test/me/a_t.jpg");
    expect(screen.getByText(/🥂 2/)).toBeInTheDocument();
  });

  it("SCR-3.8 ?view=friends selects the Friends tab; with no friends it invites adding some", async () => {
    setClient({ user: ME, tables: { checkins: [checkin()] } });
    await render({ view: "friends" });
    expect(screen.getByText("Friends").className).toContain("bg-paper");
    expect(screen.getByText("No friends yet")).toBeInTheDocument();
    expect(hrefOf("Add friends")).toBe("/friends");
    expect(cards()).toHaveLength(0);
  });

  it("SCR-3.9 friends feed shows friends' check-ins (newest created first) with owner names, not mine", async () => {
    const a = checkin({ user_id: ANN, visibility: "friends", created_at: "2026-12-01T00:00:00Z", product: product({ name: "Ann tin" }) });
    const b = checkin({ user_id: BOB, visibility: "friends", created_at: "2026-12-05T00:00:00Z", product: product({ name: "Bob tin" }) });
    const mine = checkin({ product: product({ name: "My tin" }) });
    // A friend's private check-in that RLS let through (an admin sees reported ones) stays out.
    const secret = checkin({ user_id: ANN, visibility: "private", product: product({ name: "Secret tin" }) });
    setClient({
      user: ME,
      tables: {
        checkins: [a, b, mine, secret],
        friendships: [friendship(ME.id, ANN, "accepted"), friendship(BOB, ME.id, "accepted")],
        profiles: [profile(ANN, "Ann"), profile(BOB, null)],
      },
    });
    await render({ view: "friends" });
    expect(cards().map((x) => x.getAttribute("href"))).toEqual([`/checkins/${b.id}`, `/checkins/${a.id}`]);
    expect(cards()[1].textContent).toContain("Ann");
    expect(cards()[0].textContent).toContain("Someone");
    expect(screen.queryByText("My tin")).toBeNull();
    expect(screen.queryByText("Secret tin")).toBeNull();
  });

  it("SCR-3.10 friends feed empty state when friends have shared nothing", async () => {
    setClient({ user: ME, tables: { friendships: [friendship(ME.id, ANN, "accepted")] } });
    await render({ view: "friends" });
    expect(screen.getByText("Your friends haven't shared any check-ins yet.")).toBeInTheDocument();
  });

  it("SCR-3.11 friends view shows a banner for waiting requests linking to /friends", async () => {
    setClient({ user: ME, tables: { friendships: [friendship(ANN, ME.id, "pending")] } });
    await render({ view: "friends" });
    expect(hrefOf("1 friend request waiting ›")).toBe("/friends");
    setClient({ user: ME, tables: { friendships: [friendship(ANN, ME.id, "pending"), friendship(BOB, ME.id, "pending")] } });
    await render({ view: "friends" });
    expect(hrefOf("2 friend requests waiting ›")).toBe("/friends");
  });

  it("SCR-1.2 signed-out visitors are redirected to /login", async () => {
    setClient({ user: null });
    await expect(render()).rejects.toMatchObject({ digest: "NEXT_REDIRECT:/login" });
  });
});
