// @vitest-environment jsdom
// SPEC screens §12 (photos), §13 (wishlist)
import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import PhotosPage from "@/app/(app)/photos/page";
import WishlistPage from "@/app/(app)/wishlist/page";
import { ANN, ME, checkin, product } from "./helpers/fixtures";
import { hrefOf, renderServer } from "./helpers/render";
import { setClient } from "./helpers/server-mock";

vi.mock("@/lib/supabase/server", () => import("./helpers/server-mock"));
vi.mock("next/navigation", () => import("./helpers/navigation-mock"));

describe("SCR-12 photos", () => {
  it("SCR-12.1 shows the title and explanation; empty state when no check-in has a photo", async () => {
    setClient({ user: ME, tables: { checkins: [checkin()] } });
    await renderServer(<PhotosPage />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Photos");
    expect(screen.getByText(/Every tin you've photographed/)).toBeInTheDocument();
    expect(screen.getByText("Add a photo when you check in a tin and it'll show up here.")).toBeInTheDocument();
  });

  it("SCR-12.2 a grid of my photographed check-ins, newest first, thumbnail + rating, each linking to the check-in", async () => {
    const a = checkin({ tried_on: "2026-11-01", photo_path: "me/a.jpg", thumb_path: "me/a_t.jpg", rating: 4, product: product({ name: "A tin" }) });
    const b = checkin({ tried_on: "2026-12-01", photo_path: "me/b.jpg", thumb_path: null, rating: 2.5, product: product({ name: "B tin" }) });
    const noPhoto = checkin({ tried_on: "2026-12-05" });
    const theirs = checkin({ user_id: ANN, photo_path: "ann/z.jpg" });
    setClient({ user: ME, tables: { checkins: [a, b, noPhoto, theirs] } });
    await renderServer(<PhotosPage />);
    const tiles = [...document.querySelectorAll("a")];
    expect(tiles.map((t) => t.getAttribute("href"))).toEqual([`/checkins/${b.id}`, `/checkins/${a.id}`]);
    const imgs = [...document.querySelectorAll("img")];
    // A photo without a thumbnail falls back to the full photo.
    expect(imgs.map((i) => [i.getAttribute("src"), i.getAttribute("alt")])).toEqual([
      ["https://signed.test/me/b.jpg", "B tin"],
      ["https://signed.test/me/a_t.jpg", "A tin"],
    ]);
    expect(tiles.map((t) => t.textContent)).toEqual(["2.5★", "4.0★"]);
  });
});

describe("SCR-13 wishlist", () => {
  it("SCR-13.1 titled 'Want to try' with back to /me; empty state links to browse tins", async () => {
    setClient({ user: ME, tables: {} });
    await renderServer(<WishlistPage />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Want to try");
    expect(hrefOf("Back")).toBe("/me");
    expect(screen.getByText("Tap ☆ Want to try on any tin to save it here for your next shop.")).toBeInTheDocument();
    expect(hrefOf("Browse tins")).toBe("/tins");
  });

  it("SCR-13.2 lists my saved tins, most recently saved first, each linking to the tin", async () => {
    const x = product({ name: "Older save" });
    const y = product({ name: "Newer save" });
    setClient({
      user: ME,
      tables: {
        wishlist: [
          { user_id: ME.id, product_id: x.id, created_at: "2026-11-01T00:00:00Z", product: x },
          { user_id: ME.id, product_id: y.id, created_at: "2026-12-01T00:00:00Z", product: y },
          { user_id: ANN, product_id: "p-ann", created_at: "2026-12-02T00:00:00Z", product: product({ name: "Ann save" }) },
          // A saved tin that no longer resolves (e.g. removed from the catalog) is skipped.
          { user_id: ME.id, product_id: "gone", created_at: "2026-12-03T00:00:00Z", product: null },
        ],
      },
    });
    await renderServer(<WishlistPage />);
    const rows = [...document.querySelectorAll('a[href^="/tins/p"]')];
    expect(rows.map((r) => r.getAttribute("href"))).toEqual([`/tins/${y.id}`, `/tins/${x.id}`]);
    expect(screen.queryByText("Ann save")).toBeNull();
  });
});
