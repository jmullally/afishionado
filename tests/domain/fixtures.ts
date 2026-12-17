import type { Checkin, Product } from "@/lib/types";

let seq = 0;

/** A product with sensible defaults; override anything. Brand overrides merge into the default brand. */
export function makeProduct(over: Partial<Omit<Product, "brand">> & { brand?: Partial<Product["brand"]> } = {}): Product {
  const n = ++seq;
  const { brand, ...rest } = over;
  return {
    id: `p${n}`,
    brand_id: brand?.id ?? "b1",
    name: `Tin ${n}`,
    species: "sardines",
    subspecies: null,
    packings: ["olive oil"],
    packing: "olive oil",
    size_g: 120,
    barcode: null,
    image_url: null,
    status: "approved",
    ...rest,
    brand: { id: "b1", name: "Brand", country: "Portugal", ...brand },
  };
}

/** A check-in; `product` may be partially overridden too. created_at increases with each call. */
export function makeCheckin(
  over: Partial<Omit<Checkin, "product">> & { product?: Parameters<typeof makeProduct>[0] } = {},
): Checkin {
  const n = ++seq;
  const { product: productOver, ...rest } = over;
  const product = makeProduct(productOver);
  return {
    id: `c${n}`,
    user_id: "u1",
    product_id: product.id,
    visibility: "private",
    rating: 3.5,
    note: null,
    location: null,
    photo_path: null,
    thumb_path: null,
    tried_on: "2026-01-01",
    created_at: new Date(Date.UTC(2026, 0, 1) + n * 1000).toISOString(),
    ...rest,
    product: { ...product, id: rest.product_id ?? product.id },
  };
}

/** `n` check-ins built by `f(i)`. */
export const many = (n: number, f: (i: number) => Parameters<typeof makeCheckin>[0] = () => ({})) =>
  Array.from({ length: n }, (_, i) => makeCheckin(f(i)));
