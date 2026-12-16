// SPEC domain §5 (barcodes)
import { afterEach, describe, expect, it, vi } from "vitest";
import { barcodeVariants, lookupOpenFoodFacts, normalizeBarcode } from "@/lib/barcode";

afterEach(() => vi.unstubAllGlobals());

const okJson = (body: unknown) => ({ ok: true, json: async () => body }) as Response;

describe("§5 barcodes", () => {
  it("DOM-5.1 normalizeBarcode strips every non-digit character", () => {
    expect(normalizeBarcode(" 5601-0123 4567 8 ")).toBe("5601012345678");
    expect(normalizeBarcode("EAN:12345678")).toBe("12345678");
  });

  it("DOM-5.2 normalizeBarcode accepts 8 to 14 digits and rejects anything shorter or longer", () => {
    expect(normalizeBarcode("1234567")).toBeNull();
    expect(normalizeBarcode("12345678")).toBe("12345678");
    expect(normalizeBarcode("123456789012")).toBe("123456789012");
    expect(normalizeBarcode("12345678901234")).toBe("12345678901234");
    expect(normalizeBarcode("123456789012345")).toBeNull();
    expect(normalizeBarcode("")).toBeNull();
    expect(normalizeBarcode("abc")).toBeNull();
  });

  it("DOM-5.3 barcodeVariants adds the EAN-13 form (leading 0) of a 12-digit UPC-A code", () => {
    expect(barcodeVariants("012345678905")).toEqual(["012345678905", "0012345678905"]);
  });

  it("DOM-5.4 barcodeVariants adds the UPC-A form of a 13-digit code starting with 0", () => {
    expect(barcodeVariants("0012345678905")).toEqual(["0012345678905", "012345678905"]);
  });

  it("DOM-5.5 barcodeVariants returns just the code for other lengths and for 13-digit codes not starting with 0", () => {
    expect(barcodeVariants("5601234567890")).toEqual(["5601234567890"]);
    expect(barcodeVariants("12345678")).toEqual(["12345678"]);
    expect(barcodeVariants("12345678901234")).toEqual(["12345678901234"]);
  });

  it("DOM-5.6 lookupOpenFoodFacts requests the product with limited fields, an identifying User-Agent and a 4 s timeout", async () => {
    const fetchMock = vi.fn(async () => okJson({ status: 0 }));
    vi.stubGlobal("fetch", fetchMock);
    const timeout = vi.spyOn(AbortSignal, "timeout");
    await lookupOpenFoodFacts("5601234567890");
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(
      "https://world.openfoodfacts.org/api/v2/product/5601234567890.json?fields=product_name,product_name_en,brands,quantity",
    );
    expect((init.headers as Record<string, string>)["User-Agent"]).toMatch(/^afishionado\//);
    expect(timeout).toHaveBeenCalledWith(4000);
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it("DOM-5.7 lookupOpenFoodFacts prefers the English name, takes the first brand and parses grams", async () => {
    vi.stubGlobal("fetch", vi.fn(async () =>
      okJson({ status: 1, product: { product_name: "Sardinhas", product_name_en: " Sardines ", brands: "Ramirez, Other", quantity: "120 g" } }),
    ));
    expect(await lookupOpenFoodFacts("1")).toEqual({ name: "Sardines", brand: "Ramirez", sizeG: 120 });
  });

  it("DOM-5.8 lookupOpenFoodFacts falls back to the local name, rounds decimal grams (comma or dot) and leaves missing fields null", async () => {
    const cases: [unknown, unknown][] = [
      [{ product_name: "Atún", quantity: "112,5g" }, { name: "Atún", brand: null, sizeG: 113 }],
      [{ product_name_en: "", product_name: "Tuna", quantity: "85.2 G" }, { name: "Tuna", brand: null, sizeG: 85 }],
      [{ product_name: "   ", brands: "", quantity: "3 x 80 ml" }, { name: null, brand: null, sizeG: null }],
      [{ quantity: "4 oz" }, { name: null, brand: null, sizeG: null }],
      [{}, { name: null, brand: null, sizeG: null }],
    ];
    for (const [product, expected] of cases) {
      vi.stubGlobal("fetch", vi.fn(async () => okJson({ status: 1, product })));
      expect(await lookupOpenFoodFacts("1")).toEqual(expected);
    }
  });

  it("DOM-5.9 lookupOpenFoodFacts returns null when the product is unknown, the request fails or times out", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => okJson({ status: 0 })));
    expect(await lookupOpenFoodFacts("1")).toBeNull();
    vi.stubGlobal("fetch", vi.fn(async () => okJson({ status: 1 })));
    expect(await lookupOpenFoodFacts("1")).toBeNull();
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 404 }) as Response));
    expect(await lookupOpenFoodFacts("1")).toBeNull();
    vi.stubGlobal("fetch", vi.fn(async () => { throw new DOMException("timed out", "TimeoutError"); }));
    expect(await lookupOpenFoodFacts("1")).toBeNull();
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => { throw new SyntaxError("bad"); } }) as unknown as Response));
    expect(await lookupOpenFoodFacts("1")).toBeNull();
  });
});
