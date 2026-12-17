// @vitest-environment jsdom
// SPEC screens §10 (scan result, link barcode)
import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ScanPage from "@/app/(app)/scan/[code]/page";
import LinkBarcodePage from "@/app/(app)/scan/[code]/link/page";
import { lookupOpenFoodFacts } from "@/lib/barcode";
import { ME, product } from "./helpers/fixtures";
import { hrefOf, props, renderServer } from "./helpers/render";
import { setClient } from "./helpers/server-mock";
import { propsOf } from "./helpers/stubs";

vi.mock("@/lib/supabase/server", () => import("./helpers/server-mock"));
vi.mock("next/navigation", () => import("./helpers/navigation-mock"));
vi.mock("@/components/TinSearch", async () => (await import("./helpers/stubs")).stubModule("TinSearch"));
vi.mock("@/app/actions", async () => (await import("./helpers/stubs")).actionsModule("linkBarcode"));
vi.mock("@/lib/barcode", async (orig) => ({
  ...(await orig<typeof import("@/lib/barcode")>()),
  lookupOpenFoodFacts: vi.fn(),
}));

const off = vi.mocked(lookupOpenFoodFacts);
const scan = (code: string, search: Record<string, string> = {}) => renderServer(<ScanPage {...props({ code }, search)} />);

beforeEach(() => {
  off.mockReset();
  off.mockResolvedValue(null);
});

describe("SCR-10 scan result", () => {
  it("SCR-10.1 header 'Scanned tin' with back to /tins", async () => {
    setClient({ user: ME, tables: {} });
    await scan("12345678");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Scanned tin");
    expect(hrefOf("Back")).toBe("/tins");
  });

  it("SCR-10.2 a code that isn't 8–14 digits shows an error with a link back to search", async () => {
    setClient({ user: ME, tables: {} });
    await scan("123");
    expect(screen.getByText("That doesn't look like a product barcode.")).toBeInTheDocument();
    expect(hrefOf("Back to search")).toBe("/tins");
    await scan("abc", { for: "checkin" });
    expect(hrefOf("Back to search")).toBe("/checkin/new");
    expect(off).not.toHaveBeenCalled();
  });

  it("SCR-10.3 a known barcode redirects to the tin page", async () => {
    const tin = product({ barcode: "5601234567890" });
    setClient({ user: ME, tables: { products: [tin] } });
    await expect(scan("5601234567890")).rejects.toMatchObject({ digest: `NEXT_REDIRECT:/tins/${tin.id}` });
  });

  it("SCR-10.3 with ?for=checkin a known barcode redirects to the check-in form", async () => {
    const tin = product({ barcode: "5601234567890" });
    setClient({ user: ME, tables: { products: [tin] } });
    await expect(scan("5601234567890", { for: "checkin" })).rejects.toMatchObject({
      digest: `NEXT_REDIRECT:/checkin/new?product=${tin.id}`,
    });
  });

  it("SCR-10.4 matching tolerates URL-encoding, separators and UPC-A vs EAN-13", async () => {
    const tin = product({ barcode: "0012345678905" });
    setClient({ user: ME, tables: { products: [tin] } });
    await expect(scan(encodeURIComponent("012345 678905"))).rejects.toMatchObject({ digest: `NEXT_REDIRECT:/tins/${tin.id}` });
  });

  it("SCR-10.5 an unknown barcode offers to add it, prefilled from Open Food Facts", async () => {
    off.mockResolvedValue({ name: "Sardinhas", brand: "Nuri", sizeG: 125 });
    setClient({ user: ME, tables: {} });
    await scan("5601234567890");
    expect(off).toHaveBeenCalledWith("5601234567890");
    expect(document.body.textContent).toContain("Barcode 5601234567890 isn't in the catalog yet.");
    expect(document.body.textContent).toContain("It looks like Nuri Sardinhas.");
    expect(hrefOf("Add it as a new tin")).toBe("/tins/new?barcode=5601234567890&name=Sardinhas&brand=Nuri&size_g=125");
  });

  it("SCR-10.5 with nothing from Open Food Facts the add link carries only the barcode", async () => {
    setClient({ user: ME, tables: {} });
    await scan("5601234567890");
    expect(screen.queryByText(/It looks like/)).toBeNull();
    expect(hrefOf("Add it as a new tin")).toBe("/tins/new?barcode=5601234567890");
  });

  it("SCR-10.6 offers a catalog search to link the barcode, seeded with the OFF brand", async () => {
    off.mockResolvedValue({ name: "Sardinhas", brand: "Nuri", sizeG: null });
    setClient({ user: ME, tables: {} });
    await scan("5601234567890");
    expect(screen.getByText("Or is it one of these?")).toBeInTheDocument();
    expect(propsOf("TinSearch")).toEqual({ q: "Nuri", species: "", basePath: "/scan/5601234567890", mode: "browse", barcode: "5601234567890" });
  });

  it("SCR-10.6 ?q overrides the seed; ?for=checkin switches to check-in mode", async () => {
    off.mockResolvedValue({ name: "Sardinhas", brand: "Nuri", sizeG: null });
    setClient({ user: ME, tables: {} });
    await scan("5601234567890", { q: "", for: "checkin" });
    expect(propsOf("TinSearch")).toMatchObject({ q: "", mode: "checkin" });
  });
});

describe("SCR-11 link barcode", () => {
  const tin = product({ name: "Bonito" });
  const link = (code: string, search: Record<string, string>) => renderServer(<LinkBarcodePage {...props({ code }, search)} />);

  it("SCR-11.1 confirms linking the barcode to the chosen tin, with hidden form fields", async () => {
    setClient({ user: ME, tables: { products: [tin] } });
    await link("5601234567890", { product: tin.id, for: "checkin" });
    expect(screen.getAllByRole("heading", { level: 1 })[0]).toHaveTextContent("Link barcode");
    expect(hrefOf("Back")).toBe("/tins");
    expect(hrefOf(/Bonito/)).toBe(`/tins/${tin.id}`);
    expect(document.body.textContent).toContain("Is this the tin with barcode 5601234567890?");
    const form = document.querySelector("form")!;
    const field = (n: string) => (form.querySelector(`input[name="${n}"]`) as HTMLInputElement).value;
    expect([field("barcode"), field("product"), field("for")]).toEqual(["5601234567890", tin.id, "checkin"]);
    expect(screen.getByRole("button", { name: "Yes, link this barcode" })).toBeInTheDocument();
  });

  it("SCR-11.1 'for' is empty unless it was checkin", async () => {
    setClient({ user: ME, tables: { products: [tin] } });
    await link("5601234567890", { product: tin.id, for: "other" });
    expect((document.querySelector('input[name="for"]') as HTMLInputElement).value).toBe("");
  });

  it("SCR-11.2 invalid barcode, missing product or unknown product is a 404", async () => {
    setClient({ user: ME, tables: { products: [tin] } });
    await expect(link("12", { product: tin.id })).rejects.toMatchObject({ digest: "NEXT_NOT_FOUND" });
    await expect(link("5601234567890", {})).rejects.toMatchObject({ digest: "NEXT_NOT_FOUND" });
    await expect(link("5601234567890", { product: "nope" })).rejects.toMatchObject({ digest: "NEXT_NOT_FOUND" });
  });
});
