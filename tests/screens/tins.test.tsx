// @vitest-environment jsdom
// SPEC screens §4 (tins list, tin detail, add a tin)
import { screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import TinsPage from "@/app/(app)/tins/page";
import TinPage from "@/app/(app)/tins/[id]/page";
import NewTinPage from "@/app/(app)/tins/new/page";
import { ANN, ME, checkin, product } from "./helpers/fixtures";
import { hrefOf, props, renderServer } from "./helpers/render";
import { setClient } from "./helpers/server-mock";
import { propsOf } from "./helpers/stubs";

vi.mock("@/lib/supabase/server", () => import("./helpers/server-mock"));
vi.mock("next/navigation", () => import("./helpers/navigation-mock"));
vi.mock("@/components/TinSearch", async () => (await import("./helpers/stubs")).stubModule("TinSearch"));
vi.mock("@/components/AddTinForm", async () => (await import("./helpers/stubs")).stubModule("AddTinForm"));
vi.mock("@/components/WishlistButton", async () => (await import("./helpers/stubs")).stubModule("WishlistButton"));

describe("SCR-4 tins list", () => {
  it("SCR-4.1 titled Tins; passes q, species and kind to the catalog search in browse mode", async () => {
    await renderServer(<TinsPage {...props({}, { q: "ortiz", species: "tuna", kind: "albacore" })} />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Tins");
    expect(propsOf("TinSearch")).toEqual({ q: "ortiz", species: "tuna", kind: "albacore", basePath: "/tins", mode: "browse" });
  });

  it("SCR-4.1 missing or repeated (array) search params become empty strings", async () => {
    await renderServer(<TinsPage {...props({}, { q: ["a", "b"] })} />);
    expect(propsOf("TinSearch")).toMatchObject({ q: "", species: "", kind: "" });
  });
});

describe("SCR-5 tin detail", () => {
  const tin = product({ name: "Bonito del Norte", species: "tuna", subspecies: "albacore", packings: ["olive oil", "spicy"], size_g: 112, brand: { name: "Ortiz", country: "Spain" } });
  const render = () => renderServer(<TinPage {...props({ id: tin.id })} />);

  it("SCR-5.1 shows brand · country, name, fish summary and size, with a back link to /tins", async () => {
    setClient({ user: ME, tables: { products: [tin] } });
    await render();
    expect(screen.getByText("Ortiz · Spain")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Bonito del Norte" })).toBeInTheDocument();
    expect(screen.getByText("tuna (albacore) · olive oil, spicy · 112 g")).toBeInTheDocument();
    expect(hrefOf("Back")).toBe("/tins");
  });

  it("SCR-5.1 omits country and size when unknown", async () => {
    const plain = product({ name: "Plain", size_g: null, packings: [], packing: null, brand: { name: "Nuri", country: null } });
    setClient({ user: ME, tables: { products: [plain] } });
    await renderServer(<TinPage {...props({ id: plain.id })} />);
    expect(screen.getByText("Nuri")).toBeInTheDocument();
    expect(screen.getByText("sardines")).toBeInTheDocument();
  });

  it("SCR-5.2 unknown tin id is a 404", async () => {
    setClient({ user: ME, tables: { products: [] } });
    await expect(render()).rejects.toMatchObject({ digest: "NEXT_NOT_FOUND" });
  });

  it("SCR-5.3 Everyone box shows the community average (1 decimal) and check-in count", async () => {
    setClient({ user: ME, tables: { products: [tin] }, rpc: { product_stats: (a) => (a.p_product_id === tin.id ? { avg_rating: 3.75, checkin_count: 4 } : null) } });
    await render();
    expect(screen.getByText("3.8")).toBeInTheDocument();
    expect(screen.getByText("4 check-ins")).toBeInTheDocument();
  });

  it("SCR-5.3 singular check-in, and 'No ratings yet' with no stats", async () => {
    setClient({ user: ME, tables: { products: [tin] }, rpc: { product_stats: () => ({ avg_rating: 4, checkin_count: 1 }) } });
    await render();
    expect(screen.getByText("1 check-in")).toBeInTheDocument();
    setClient({ user: ME, tables: { products: [tin] }, rpc: { product_stats: () => ({ avg_rating: null, checkin_count: 0 }) } });
    await render();
    expect(screen.getByText("No ratings yet")).toBeInTheDocument();
  });

  it("SCR-5.4 You box shows my best rating and how many times I tried it; lists my check-ins", async () => {
    const a = checkin({ product: tin, rating: 3, tried_on: "2026-11-01" });
    const b = checkin({ product: tin, rating: 4.5, tried_on: "2026-12-01" });
    const other = checkin({ product: tin, user_id: ANN, rating: 5 });
    setClient({ user: ME, tables: { products: [tin], checkins: [a, b, other] } });
    await render();
    expect(screen.getByText("2× tried")).toBeInTheDocument();
    const you = screen.getByText("You").parentElement!;
    expect(within(you).getByLabelText("4.5 out of 5")).toBeInTheDocument();
    expect(screen.getByText("Your check-ins")).toBeInTheDocument();
    const links = [...document.querySelectorAll('a[href^="/checkins/"]')].map((x) => x.getAttribute("href"));
    expect(links).toEqual([`/checkins/${b.id}`, `/checkins/${a.id}`]);
  });

  it("SCR-5.4 not tried: 'Not tried yet' and no check-in list", async () => {
    setClient({ user: ME, tables: { products: [tin] } });
    await render();
    expect(screen.getByText("Not tried yet")).toBeInTheDocument();
    expect(screen.queryByText("Your check-ins")).toBeNull();
  });

  it("SCR-5.5 Check in links to /checkin/new?product=<id>; wishlist button reflects saved state", async () => {
    setClient({ user: ME, tables: { products: [tin], wishlist: [{ user_id: ME.id, product_id: tin.id }] } });
    await render();
    expect(hrefOf("Check in")).toBe(`/checkin/new?product=${tin.id}`);
    expect(propsOf("WishlistButton")).toEqual({ productId: tin.id, saved: true });
    setClient({ user: ME, tables: { products: [tin], wishlist: [{ user_id: ANN, product_id: tin.id }] } });
    await render();
    expect(propsOf("WishlistButton")).toEqual({ productId: tin.id, saved: false });
  });
});

describe("SCR-6 add a tin", () => {
  it("SCR-6.1 titled 'Add a tin' with back to /tins; passes sorted brand names and prefill params", async () => {
    setClient({ user: ME, tables: { brands: [{ name: "Ortiz" }, { name: "Nuri" }, { name: "José Gourmet" }] } });
    await renderServer(<NewTinPage {...props({}, { name: "Bonito", brand: "Ortiz", size_g: "112", barcode: "8410000000000" })} />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Add a tin");
    expect(hrefOf("Back")).toBe("/tins");
    expect(propsOf("AddTinForm")).toEqual({
      brands: ["José Gourmet", "Nuri", "Ortiz"],
      defaults: { name: "Bonito", brand: "Ortiz", sizeG: "112", barcode: "8410000000000" },
    });
  });

  it("SCR-6.1 absent prefill params default to empty strings", async () => {
    setClient({ user: ME, tables: {} });
    await renderServer(<NewTinPage {...props()} />);
    expect(propsOf("AddTinForm")).toEqual({ brands: [], defaults: { name: "", brand: "", sizeG: "", barcode: "" } });
  });

  it("SCR-1.2 requires sign-in", async () => {
    setClient({ user: null });
    await expect(renderServer(<NewTinPage {...props()} />)).rejects.toMatchObject({ digest: "NEXT_REDIRECT:/login" });
  });
});
