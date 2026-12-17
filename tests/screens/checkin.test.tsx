// @vitest-environment jsdom
// SPEC screens §7 (new check-in), §8 (check-in detail), §9 (edit check-in)
import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import NewCheckinPage from "@/app/(app)/checkin/new/page";
import CheckinPage from "@/app/(app)/checkins/[id]/page";
import EditCheckinPage from "@/app/(app)/checkins/[id]/edit/page";
import { ANN, BOB, ME, checkin, product, profile } from "./helpers/fixtures";
import { hrefOf, props, renderServer } from "./helpers/render";
import { setClient } from "./helpers/server-mock";
import { propsOf } from "./helpers/stubs";

vi.mock("@/lib/supabase/server", () => import("./helpers/server-mock"));
vi.mock("next/navigation", () => import("./helpers/navigation-mock"));
vi.mock("@/components/TinSearch", async () => (await import("./helpers/stubs")).stubModule("TinSearch"));
vi.mock("@/components/CheckinForm", async () => (await import("./helpers/stubs")).stubModule("CheckinForm"));
vi.mock("@/components/ShareCardButton", async () => (await import("./helpers/stubs")).stubModule("ShareCardButton"));
vi.mock("@/components/SharePhotoButton", async () => (await import("./helpers/stubs")).stubModule("SharePhotoButton"));
vi.mock("@/components/DeleteCheckinButton", async () => (await import("./helpers/stubs")).stubModule("DeleteCheckinButton"));
vi.mock("@/components/ToastButton", async () => (await import("./helpers/stubs")).stubModule("ToastButton"));
vi.mock("@/components/ReportButton", async () => (await import("./helpers/stubs")).stubModule("ReportButton"));

const h1 = () => screen.getByRole("heading", { level: 1 });
const stub = (name: string) => screen.queryByTestId(`stub-${name}`);

describe("SCR-7 new check-in", () => {
  it("SCR-7.1 without ?product it asks 'Which tin?' and shows catalog search in check-in mode", async () => {
    await renderServer(<NewCheckinPage {...props({}, { q: "sard", species: "sardines", kind: "brisling" })} />);
    expect(h1()).toHaveTextContent("Which tin?");
    expect(propsOf("TinSearch")).toEqual({ q: "sard", species: "sardines", kind: "brisling", basePath: "/checkin/new", mode: "checkin" });
    expect(stub("CheckinForm")).toBeNull();
  });

  it("SCR-7.2 with ?product it shows the tin and the form, using my default visibility", async () => {
    const tin = product({ name: "Spiced Sardines", brand: { name: "José Gourmet" } });
    setClient({ user: ME, tables: { products: [tin], profiles: [profile(ME.id, "Me", "private")] } });
    await renderServer(<NewCheckinPage {...props({}, { product: tin.id })} />);
    expect(h1()).toHaveTextContent("Check in");
    expect(hrefOf("Back")).toBe(`/tins/${tin.id}`);
    // The tin row links back to the picker so the tin can be changed.
    expect(hrefOf(/Spiced Sardines/)).toBe("/checkin/new");
    expect(propsOf("CheckinForm")).toEqual({ productId: tin.id, tinLabel: "José Gourmet Spiced Sardines", defaultVisibility: "private" });
  });

  it("SCR-7.2 with no profile row the form gets no default visibility", async () => {
    const tin = product();
    setClient({ user: ME, tables: { products: [tin] } });
    await renderServer(<NewCheckinPage {...props({}, { product: tin.id })} />);
    expect(propsOf("CheckinForm")).not.toHaveProperty("defaultVisibility");
  });

  it("SCR-7.3 an unknown ?product says the tin couldn't be found, back goes to the picker", async () => {
    setClient({ user: ME, tables: {} });
    await renderServer(<NewCheckinPage {...props({}, { product: "nope" })} />);
    expect(screen.getByText("That tin couldn't be found.")).toBeInTheDocument();
    expect(hrefOf("Back")).toBe("/checkin/new");
    expect(stub("CheckinForm")).toBeNull();
  });
});

describe("SCR-8 check-in detail (mine)", () => {
  const tin = product({ name: "Bonito del Norte", brand: { name: "Ortiz" } });
  const mine = checkin({
    product: tin,
    rating: 4.5,
    note: "Silky\nand mild",
    location: "Lisbon",
    tried_on: "2026-12-03",
    visibility: "friends",
    photo_path: "me/x.jpg",
    thumb_path: "me/x_t.jpg",
    created_at: "2026-12-03T12:00:00Z",
  });
  const render = (c = mine, tables: Record<string, Record<string, unknown>[]> = {}) => {
    setClient({ user: ME, tables: { checkins: [c], ...tables } });
    return renderServer(<CheckinPage {...props({ id: c.id })} />);
  };

  it("SCR-8.1 a check-in RLS doesn't return is a 404", async () => {
    setClient({ user: ME, tables: { checkins: [] } });
    await expect(renderServer(<CheckinPage {...props({ id: "x" })} />)).rejects.toMatchObject({ digest: "NEXT_NOT_FOUND" });
  });

  it("SCR-8.2 shows photo, brand, name (linking to the tin), stars, rating, note, date and place", async () => {
    await render();
    expect(document.querySelector("img")).toHaveAttribute("src", "https://signed.test/me/x.jpg");
    expect(document.querySelector("img")).toHaveAttribute("alt", "Ortiz Bonito del Norte");
    // The page header's own h1 is empty here; the tin name is the second h1.
    const name = screen.getByRole("heading", { level: 1, name: "Bonito del Norte" });
    expect(name.closest("a")).toHaveAttribute("href", `/tins/${tin.id}`);
    expect(screen.getByLabelText("4.5 out of 5")).toBeInTheDocument();
    expect(screen.getByText("4.5")).toBeInTheDocument();
    expect(screen.getByText(/Silky/).textContent).toBe("Silky\nand mild");
    expect(screen.getByText("Dec 3, 2026 · 📍 Lisbon")).toBeInTheDocument();
  });

  it("SCR-8.3 owner gets Edit, back to the diary, and the visibility line", async () => {
    await render();
    expect(hrefOf("Edit")).toBe(`/checkins/${mine.id}/edit`);
    expect(hrefOf("Back")).toBe("/");
    expect(screen.getByText("👥 Shared with friends")).toBeInTheDocument();
    await render({ ...mine, visibility: "private" });
    expect(screen.getByText("🔒 Only you can see this")).toBeInTheDocument();
  });

  it("SCR-8.4 owner sees who toasted it, 'you' first", async () => {
    await render(mine, {
      toasts: [
        { checkin_id: mine.id, user_id: ANN },
        { checkin_id: mine.id, user_id: ME.id },
        { checkin_id: mine.id, user_id: BOB },
      ],
      profiles: [profile(ANN, "Ann"), profile(BOB, "Bob")],
    });
    expect(screen.getByText(/Toasted by/).textContent).toContain("👥 Shared with friends · 🥂 Toasted by you, Ann, Bob");
  });

  it("SCR-8.5 owner actions: share card, share photo, check in again, delete", async () => {
    await render();
    expect(propsOf("ShareCardButton")).toEqual({
      card: {
        photoUrl: "https://signed.test/me/x.jpg",
        brand: "Ortiz",
        name: "Bonito del Norte",
        rating: 4.5,
        note: "Silky\nand mild",
        meta: "Dec 3, 2026 · Lisbon",
      },
      filename: `afishionado-card-${mine.id.slice(0, 8)}.jpg`,
      title: "Ortiz Bonito del Norte",
      text: "Ortiz Bonito del Norte: 4.5★\nSilky\nand mild",
    });
    expect(propsOf("SharePhotoButton")).toEqual({
      url: "https://signed.test/me/x.jpg",
      filename: `afishionado-${mine.id.slice(0, 8)}.jpg`,
      title: "Ortiz Bonito del Norte",
      text: "Ortiz Bonito del Norte: 4.5★\nSilky\nand mild",
    });
    expect(hrefOf("Check in this tin again")).toBe(`/checkin/new?product=${tin.id}`);
    expect(propsOf("DeleteCheckinButton")).toEqual({ id: mine.id });
    expect(stub("ToastButton")).toBeNull();
    expect(stub("ReportButton")).toBeNull();
  });

  it("SCR-8.5 without a photo there is no photo or share-photo button; share text has no note line", async () => {
    await render({ ...mine, photo_path: null, thumb_path: null, note: null, location: null });
    expect(document.querySelector("img")).toBeNull();
    expect(stub("SharePhotoButton")).toBeNull();
    expect(propsOf("ShareCardButton")).toMatchObject({ text: "Ortiz Bonito del Norte: 4.5★", card: { photoUrl: null, meta: "Dec 3, 2026" } });
  });

  it("SCR-8.6 announces badges this check-in unlocked", async () => {
    // First ever check-in, rated 5 → First Tin and Perfect Tin.
    const first = { ...mine, rating: 5 };
    await render(first);
    expect(screen.getByText("Badges unlocked with this tin!")).toBeInTheDocument();
    expect(screen.getByText("First Tin")).toBeInTheDocument();
    expect(screen.getByText("Perfect Tin")).toBeInTheDocument();
  });

  it("SCR-8.6 singular wording, and nothing when no new badge", async () => {
    await render(mine);
    expect(screen.getByText("Badge unlocked with this tin!")).toBeInTheDocument();
    const earlier = checkin({ created_at: "2026-11-01T00:00:00Z" });
    await render(mine, { checkins: [earlier, mine] });
    expect(screen.queryByText(/unlocked with this tin/)).toBeNull();
  });
});

describe("SCR-8 check-in detail (a friend's)", () => {
  const tin = product({ name: "Bonito del Norte", brand: { name: "Ortiz" } });
  const theirs = checkin({ user_id: ANN, product: tin, rating: 4, visibility: "friends" });

  it("SCR-8.7 shows the owner (linking to their profile), back to the friends feed, no Edit or badges", async () => {
    setClient({ user: ME, tables: { checkins: [theirs], profiles: [profile(ANN, "ann")] } });
    await renderServer(<CheckinPage {...props({ id: theirs.id })} />);
    expect(hrefOf("Aann")).toBe(`/u/${ANN}`);
    expect(hrefOf("Back")).toBe("/?view=friends");
    expect(screen.queryByText("Edit")).toBeNull();
    expect(screen.queryByText(/unlocked/)).toBeNull();
    expect(screen.queryByText(/Only you can see this|Shared with friends/)).toBeNull();
  });

  it("SCR-8.7 an owner without a profile row shows as 'A friend'", async () => {
    setClient({ user: ME, tables: { checkins: [theirs] } });
    await renderServer(<CheckinPage {...props({ id: theirs.id })} />);
    expect(hrefOf("AA friend")).toBe(`/u/${ANN}`);
  });

  it("SCR-8.8 actions: toast, check in this tin, report", async () => {
    setClient({ user: ME, tables: { checkins: [theirs], toasts: [{ checkin_id: theirs.id, user_id: ME.id }, { checkin_id: theirs.id, user_id: BOB }] } });
    await renderServer(<CheckinPage {...props({ id: theirs.id })} />);
    expect(propsOf("ToastButton")).toEqual({ checkinId: theirs.id, toasted: true, count: 2 });
    expect(hrefOf("Check in this tin")).toBe(`/checkin/new?product=${tin.id}`);
    expect(propsOf("ReportButton")).toEqual({ checkinId: theirs.id, userId: ANN });
    for (const s of ["ShareCardButton", "SharePhotoButton", "DeleteCheckinButton"]) expect(stub(s)).toBeNull();
  });

  it("SCR-8.8 no toasts yet: count 0, not toasted", async () => {
    setClient({ user: ME, tables: { checkins: [theirs] } });
    await renderServer(<CheckinPage {...props({ id: theirs.id })} />);
    expect(propsOf("ToastButton")).toEqual({ checkinId: theirs.id, toasted: false, count: 0 });
  });
});

describe("SCR-9 edit check-in", () => {
  it("SCR-9.1 loads my check-in into the form, with photo URLs, back to the check-in", async () => {
    const c = checkin({ photo_path: "me/p.jpg", thumb_path: null });
    setClient({ user: ME, tables: { checkins: [c] } });
    await renderServer(<EditCheckinPage {...props({ id: c.id })} />);
    expect(h1()).toHaveTextContent("Edit check-in");
    expect(hrefOf("Back")).toBe(`/checkins/${c.id}`);
    expect(hrefOf(new RegExp(c.product.name))).toBe(`/tins/${c.product_id}`);
    const p = propsOf("CheckinForm") as { productId: string; existing: { id: string; photo_url: string; thumb_url: string } };
    expect(p.productId).toBe(c.product_id);
    expect(p.existing.id).toBe(c.id);
    expect(p.existing.photo_url).toBe("https://signed.test/me/p.jpg");
    expect(p.existing.thumb_url).toBe("https://signed.test/me/p.jpg");
  });

  it("SCR-9.2 someone else's check-in (even a visible one) is a 404", async () => {
    const theirs = checkin({ user_id: ANN, visibility: "friends" });
    setClient({ user: ME, tables: { checkins: [theirs] } });
    await expect(renderServer(<EditCheckinPage {...props({ id: theirs.id })} />)).rejects.toMatchObject({ digest: "NEXT_NOT_FOUND" });
  });
});
