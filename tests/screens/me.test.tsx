// @vitest-environment jsdom
// SPEC screens §14 (Me: stats, badges, profile and sharing)
import { screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import MePage from "@/app/(app)/me/page";
import { ALL_BADGES } from "@/lib/badges";
import { ANN, BOB, ME, checkin, friendship, product, profile } from "./helpers/fixtures";
import { hrefOf, renderServer } from "./helpers/render";
import { setClient } from "./helpers/server-mock";
import { formActionOf } from "./helpers/stubs";

vi.mock("@/lib/supabase/server", () => import("./helpers/server-mock"));
vi.mock("next/navigation", () => import("./helpers/navigation-mock"));
vi.mock("@/app/social-actions", async () =>
  (await import("./helpers/stubs")).actionsModule("setDefaultVisibility", "shareAllCheckins", "updateDisplayName"),
);
vi.mock("@/components/ExportButton", async () => (await import("./helpers/stubs")).stubModule("ExportButton"));
vi.mock("@/components/SignOutButton", async () => (await import("./helpers/stubs")).stubModule("SignOutButton"));
vi.mock("@/components/DeleteAccountButton", async () => (await import("./helpers/stubs")).stubModule("DeleteAccountButton"));

const stat = (label: string) => screen.getByText(label).previousElementSibling?.textContent;
const section = (heading: string | RegExp) => screen.getByRole("heading", { level: 2, name: heading }).closest("section")!;

describe("SCR-14 me", () => {
  it("SCR-14.1 title is my display name, or 'Me' without one", async () => {
    setClient({ user: ME, tables: { profiles: [profile(ME.id, "Jo")] } });
    await renderServer(<MePage />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Jo");
    setClient({ user: ME, tables: {} });
    await renderServer(<MePage />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Me");
  });

  it("SCR-14.2 stats: check-ins, distinct tins, average rating to 1 decimal", async () => {
    const t1 = product();
    const t2 = product();
    setClient({
      user: ME,
      tables: { checkins: [checkin({ product: t1, rating: 4 }), checkin({ product: t1, rating: 3 }), checkin({ product: t2, rating: 4.5 }), checkin({ user_id: ANN, rating: 1 })] },
    });
    await renderServer(<MePage />);
    expect(stat("Check-ins")).toBe("3");
    expect(stat("Tins tried")).toBe("2");
    expect(stat("Avg rating")).toBe("3.8");
  });

  it("SCR-14.2 with no check-ins: zeros, '–' average, no Top tins / By fish sections", async () => {
    setClient({ user: ME, tables: {} });
    await renderServer(<MePage />);
    expect(stat("Check-ins")).toBe("0");
    expect(stat("Tins tried")).toBe("0");
    expect(stat("Avg rating")).toBe("–");
    expect(screen.queryByText("Top tins")).toBeNull();
    expect(screen.queryByText("By fish")).toBeNull();
  });

  it("SCR-14.3 Friends link shows friend count and a badge for incoming requests", async () => {
    setClient({
      user: ME,
      tables: { friendships: [friendship(ME.id, ANN, "accepted"), friendship(BOB, ME.id, "pending"), friendship(ME.id, "cat", "pending")] },
    });
    await renderServer(<MePage />);
    const link = screen.getByText("👥 Friends").closest("a")!;
    expect(link).toHaveAttribute("href", "/friends");
    expect(link.textContent).toContain("1 new");
    expect(link.textContent).toMatch(/1 ›$/);
  });

  it("SCR-14.3 Want to try link shows how many tins I saved", async () => {
    setClient({ user: ME, tables: { wishlist: [{ user_id: ME.id, product_id: "a" }, { user_id: ME.id, product_id: "b" }, { user_id: ANN, product_id: "c" }] } });
    await renderServer(<MePage />);
    const link = screen.getByText("☆ Want to try").closest("a")!;
    expect(link).toHaveAttribute("href", "/wishlist");
    expect(link.textContent).toContain("2 ›");
    expect(screen.getByText("👥 Friends").closest("a")!.textContent).not.toContain("new");
  });

  it("SCR-14.4 Top tins: up to 5 distinct tins by my best rating, highest first, linking to the tin", async () => {
    const tins = Array.from({ length: 7 }, (_, i) => product({ name: `T${i}` }));
    const rows = tins.map((t, i) => checkin({ product: t, rating: i * 0.5 + 1 }));
    rows.push(checkin({ product: tins[0], rating: 5 })); // T0's best is now 5
    setClient({ user: ME, tables: { checkins: rows } });
    await renderServer(<MePage />);
    const items = within(section("Top tins")).getAllByRole("listitem");
    expect(items.map((li) => li.querySelector("a")!.getAttribute("href"))).toEqual(
      [tins[0], tins[6], tins[5], tins[4], tins[3]].map((t) => `/tins/${t.id}`),
    );
    expect(within(items[0]).getByLabelText("5 out of 5")).toBeInTheDocument();
  });

  it("SCR-14.5 By fish: species counts, most first, bar widths relative to the top", async () => {
    const sard = product({ species: "sardines" });
    const tuna = product({ species: "tuna" });
    setClient({ user: ME, tables: { checkins: [checkin({ product: tuna }), checkin({ product: sard }), checkin({ product: sard }), checkin({ product: sard }), checkin({ product: sard })] } });
    await renderServer(<MePage />);
    const rows = [...section("By fish").querySelectorAll(".flex.items-center")];
    expect(rows.map((r) => r.textContent)).toEqual(["sardines4", "tuna1"]);
    expect((rows[1].querySelector("[style]") as HTMLElement).style.width).toBe("25%");
  });

  it("SCR-14.6 badges: count of earned in the heading, all badges shown (locked ones greyed)", async () => {
    setClient({ user: ME, tables: { checkins: [checkin({ rating: 5 })] } });
    await renderServer(<MePage />);
    const badges = section(/Badges/);
    expect(within(badges).getByRole("heading")).toHaveTextContent("Badges · 2");
    const items = within(badges).getAllByRole("listitem");
    expect(items).toHaveLength(ALL_BADGES.length);
    expect(items.filter((li) => li.className.includes("grayscale"))).toHaveLength(ALL_BADGES.length - 2);
  });

  it("SCR-14.7 display-name form prefilled, 40 chars max, submits updateDisplayName", async () => {
    setClient({ user: ME, tables: { profiles: [profile(ME.id, "Jo")] } });
    await renderServer(<MePage />);
    const input = screen.getByLabelText("Your name") as HTMLInputElement;
    expect(input.value).toBe("Jo");
    expect(input.maxLength).toBe(40);
    expect(input.name).toBe("display_name");
    expect(formActionOf("Save")).toBe("action:updateDisplayName()");
    expect(screen.getByText("Friends see this name.")).toBeInTheDocument();
  });

  it("SCR-14.8 default visibility: shows the current default; Change flips it", async () => {
    setClient({ user: ME, tables: { profiles: [profile(ME.id, "Jo", "friends")] } });
    await renderServer(<MePage />);
    expect(screen.getByText("shared with friends")).toBeInTheDocument();
    expect(formActionOf("Change")).toBe("action:setDefaultVisibility(private)");
    setClient({ user: ME, tables: { profiles: [profile(ME.id, "Jo", "private")] } });
    await renderServer(<MePage />);
    expect(screen.getByText("only for me")).toBeInTheDocument();
    expect(formActionOf("Change")).toBe("action:setDefaultVisibility(friends)");
  });

  it("SCR-14.8 without a profile row the default reads as shared with friends", async () => {
    setClient({ user: ME, tables: {} });
    await renderServer(<MePage />);
    expect(screen.getByText("shared with friends")).toBeInTheDocument();
  });

  it("SCR-14.9 offers to share all private check-ins at once", async () => {
    setClient({ user: ME, tables: { checkins: [checkin({ visibility: "private" }), checkin({ visibility: "private" }), checkin({ visibility: "friends" })] } });
    await renderServer(<MePage />);
    expect(screen.getByText(/2 of your check-ins are private/)).toBeInTheDocument();
    expect(formActionOf("Share all 2 with friends")).toBe("action:shareAllCheckins()");
    setClient({ user: ME, tables: { checkins: [checkin({ visibility: "private" })] } });
    await renderServer(<MePage />);
    expect(screen.getByText(/1 of your check-ins is private/)).toBeInTheDocument();
    setClient({ user: ME, tables: { checkins: [checkin({ visibility: "friends" })] } });
    await renderServer(<MePage />);
    expect(screen.queryByText(/Share all/)).toBeNull();
  });

  it("SCR-14.10 shows export, my email, sign out and delete account", async () => {
    setClient({ user: ME, tables: {} });
    await renderServer(<MePage />);
    for (const s of ["ExportButton", "SignOutButton", "DeleteAccountButton"]) expect(screen.getByTestId(`stub-${s}`)).toBeInTheDocument();
    expect(screen.getByText("me@example.com")).toBeInTheDocument();
    expect(() => hrefOf("Back")).toThrow();
  });
});
