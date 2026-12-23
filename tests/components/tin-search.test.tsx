// @vitest-environment jsdom
// SPEC components §4 — TinSearch (server component: rendered by awaiting it).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { makeProduct, type Call } from "./fixtures";
import type { Product } from "@/lib/types";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const db = vi.hoisted(() => ({
  products: [] as unknown[],
  brands: [] as unknown[],
  productCalls: [] as Call[],
  brandCalls: [] as Call[],
}));
vi.mock("@/lib/supabase/server", async () => {
  const { queryBuilder } = await import("./fixtures");
  return {
    createClient: async () => ({
      from: (table: string) => {
        const q = queryBuilder({ data: table === "products" ? db.products : db.brands, error: null });
        if (table === "products") db.productCalls = q.calls;
        else db.brandCalls = q.calls;
        return q.builder;
      },
    }),
  };
});

import { TinSearch } from "@/components/TinSearch";
import { SPECIES, SUBSPECIES } from "@/lib/types";

type Props = Parameters<typeof TinSearch>[0];
async function show(over: Partial<Props> = {}) {
  const ui = await TinSearch({ q: "", species: "", basePath: "/tins", mode: "browse", ...over });
  return render(ui);
}
const callsOf = (calls: Call[], m: string) => calls.filter((c) => c[0] === m).map((c) => c.slice(1));
const chipRow = (first: string) => screen.getByRole("link", { name: first }).parentElement!;

beforeEach(() => {
  db.products = [];
  db.brands = [];
  db.productCalls = [];
  db.brandCalls = [];
});

describe("query", () => {
  it("UI-4.1 lists up to 80 tins ordered by name, leaving out hidden tins, with no filters by default", async () => {
    await show();
    expect(db.productCalls).toEqual([["select", "*, brand:brands(*)"], ["neq", "status", "rejected"], ["order", "name"], ["limit", 80]]);
    expect(db.brandCalls).toEqual([]);
  });

  it("UI-4.1 filters by fish, then by a kind of that fish", async () => {
    await show({ species: "tuna", kind: "albacore" });
    expect(callsOf(db.productCalls, "eq")).toEqual([["species", "tuna"], ["subspecies", "albacore"]]);
  });

  it("UI-4.1 a kind that doesn't belong to the chosen fish is ignored", async () => {
    await show({ species: "sardines", kind: "albacore" });
    expect(callsOf(db.productCalls, "eq")).toEqual([["species", "sardines"]]);
    await show({ species: "", kind: "albacore" });
    expect(callsOf(db.productCalls, "eq")).toEqual([]);
  });

  it("UI-4.2 a search term matches tin name, fish, kind, or a matching brand", async () => {
    db.brands = [{ id: "b1" }, { id: "b2" }];
    await show({ q: "ortiz" });
    expect(db.brandCalls).toEqual([["select", "id"], ["ilike", "name", "%ortiz%"]]);
    expect(callsOf(db.productCalls, "or")).toEqual([
      ["name.ilike.%ortiz%,species.ilike.%ortiz%,subspecies.ilike.%ortiz%,brand_id.in.(b1,b2)"],
    ]);
  });

  it("UI-4.2 with no brand match the brand filter is left out; filter characters are stripped", async () => {
    await show({ q: ' (tuna)%,*"\\ ' });
    expect(callsOf(db.brandCalls, "ilike")).toEqual([["name", "%tuna%"]]);
    expect(callsOf(db.productCalls, "or")).toEqual([["name.ilike.%tuna%,species.ilike.%tuna%,subspecies.ilike.%tuna%"]]);
  });

  it("UI-4.2 a term of only special characters searches nothing", async () => {
    await show({ q: "%%()" });
    expect(db.brandCalls).toEqual([]);
    expect(callsOf(db.productCalls, "or")).toEqual([]);
  });

  it("UI-4.3 results are sorted by brand, then tin name", async () => {
    const p = (id: string, brand: string, name: string): Product =>
      makeProduct({ id, name, brand: { id: brand, name: brand, country: null } });
    db.products = [p("1", "Ortiz", "Bonito"), p("2", "Matiz", "Sardines"), p("3", "Ortiz", "Anchovies"), p("4", "Matiz", "Mackerel")];
    await show();
    const hrefs = screen.getAllByRole("link").map((a) => a.getAttribute("href")).filter((h) => h?.startsWith("/tins/") && h !== "/tins/new");
    expect(hrefs).toEqual(["/tins/4", "/tins/2", "/tins/3", "/tins/1"]);
  });
});

describe("search form and chips", () => {
  it("UI-4.4 the form submits to basePath and carries the current filters", async () => {
    const { container } = await show({ q: "oil", species: "tuna", kind: "albacore", basePath: "/checkin/new", mode: "checkin" });
    const form = container.querySelector("form")!;
    expect(form).toHaveAttribute("action", "/checkin/new");
    expect(screen.getByRole("searchbox")).toHaveValue("oil");
    expect(screen.getByRole("searchbox")).toHaveAttribute("name", "q");
    expect(screen.getByRole("searchbox")).toHaveAttribute("placeholder", "Search brand, tin or fish…");
    const hidden = Array.from(form.querySelectorAll<HTMLInputElement>("input[type=hidden]")).map((i) => [i.name, i.value]);
    expect(hidden).toEqual([["species", "tuna"], ["kind", "albacore"]]);
    expect(within(form).getByRole("button", { name: "Go" })).toBeInTheDocument();
    expect(within(form).getByRole("button", { name: "Scan a barcode" })).toBeInTheDocument();
  });

  it("UI-4.4 when linking a barcode in check-in mode there is a hidden for=checkin and no Scan button", async () => {
    const { container } = await show({ barcode: "12345678", mode: "checkin" });
    const form = container.querySelector("form")!;
    expect(form.querySelector("input[name=for]")).toHaveValue("checkin");
    expect(within(form).queryByRole("button", { name: "Scan a barcode" })).not.toBeInTheDocument();
  });

  it("UI-4.5 fish chips: All plus each fish, keeping the search term, with the current one active", async () => {
    await show({ q: "oil", species: "tuna" });
    const row = chipRow("All");
    const chips = within(row).getAllByRole("link");
    expect(chips.map((c) => c.textContent)).toEqual(["All", ...SPECIES]);
    expect(chips[0]).toHaveAttribute("href", "/tins?q=oil");
    expect(within(row).getByRole("link", { name: "sardines" })).toHaveAttribute("href", "/tins?q=oil&species=sardines");
    expect(chips.filter((c) => c.getAttribute("data-active") === "true").map((c) => c.textContent)).toEqual(["tuna"]);
  });

  it("UI-4.5 with no fish chosen, All is active and links to the bare base path", async () => {
    await show();
    expect(screen.getByRole("link", { name: "All" })).toHaveAttribute("data-active", "true");
    expect(screen.getByRole("link", { name: "All" })).toHaveAttribute("href", "/tins");
  });

  it("UI-4.6 a fish with kinds shows a second row: All <fish> plus each kind", async () => {
    await show({ species: "tuna", kind: "albacore" });
    const row = chipRow("All tuna");
    const chips = within(row).getAllByRole("link");
    expect(chips.map((c) => c.textContent)).toEqual(["All tuna", ...SUBSPECIES.tuna]);
    expect(chips[0]).toHaveAttribute("href", "/tins?species=tuna");
    expect(chips[0]).toHaveAttribute("data-active", "false");
    expect(within(row).getByRole("link", { name: "albacore" })).toHaveAttribute("data-active", "true");
    expect(within(row).getByRole("link", { name: "skipjack" })).toHaveAttribute("href", "/tins?species=tuna&kind=skipjack");
  });

  it("UI-4.6 no kind row without a fish, or for a fish without kinds", async () => {
    await show({ species: "cockles" });
    expect(screen.queryByRole("link", { name: /^All cockles$/ })).not.toBeInTheDocument();
    await show();
    expect(screen.queryByRole("link", { name: /^All (?!$)/ })).not.toBeInTheDocument();
  });

  it("UI-4.5 chips keep for=checkin while linking a barcode in check-in mode", async () => {
    await show({ barcode: "12345678", mode: "checkin", basePath: "/scan/12345678/link" });
    expect(screen.getByRole("link", { name: "tuna" })).toHaveAttribute("href", "/scan/12345678/link?species=tuna&for=checkin");
  });
});

describe("results and footer", () => {
  beforeEach(() => {
    db.products = [makeProduct({ id: "p1" })];
  });

  it.each([
    [{ mode: "browse" as const }, "/tins/p1"],
    [{ mode: "checkin" as const }, "/checkin/new?product=p1"],
    [{ mode: "browse" as const, barcode: "12345678" }, "/scan/12345678/link?product=p1"],
    [{ mode: "checkin" as const, barcode: "12345678" }, "/scan/12345678/link?product=p1&for=checkin"],
  ])("UI-4.7 result links for %o go to %s", async (props, href) => {
    await show(props);
    expect(screen.getByRole("link", { name: /Sardines in Olive Oil/ })).toHaveAttribute("href", href);
  });

  it("UI-4.8 offers to add a missing tin, pre-filling the search term as its name", async () => {
    await show({ q: "Bonito & co" });
    expect(screen.getByText("Can't find your tin?")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Add a new tin" })).toHaveAttribute("href", "/tins/new?name=Bonito%20%26%20co");
  });

  it("UI-4.8 says 'No tins match.' when there are no results", async () => {
    db.products = [];
    await show();
    expect(screen.getByText("No tins match.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Add a new tin" })).toHaveAttribute("href", "/tins/new");
  });

  it("UI-4.8 there is no add-tin footer while linking a barcode", async () => {
    await show({ barcode: "12345678" });
    expect(screen.queryByRole("link", { name: "Add a new tin" })).not.toBeInTheDocument();
  });
});
