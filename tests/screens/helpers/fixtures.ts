import type { Checkin, Product } from "@/lib/types";

export const ME = { id: "me", email: "me@example.com" };
export const ANN = "ann";
export const BOB = "bob";

let seq = 0;

export function product(over: Partial<Omit<Product, "brand">> & { brand?: Partial<Product["brand"]> } = {}): Product {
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
    brand: { id: "b1", name: "Ortiz", country: "Spain", ...brand },
  };
}

export function checkin(over: Partial<Omit<Checkin, "product">> & { product?: Product } = {}): Checkin {
  const n = ++seq;
  const { product: p = product(), ...rest } = over;
  return {
    id: `c${n}-0000000000`,
    user_id: ME.id,
    product_id: p.id,
    visibility: "private",
    rating: 3.5,
    note: null,
    location: null,
    photo_path: null,
    thumb_path: null,
    tried_on: "2026-12-01",
    created_at: `2026-12-01T10:00:${String(n % 60).padStart(2, "0")}Z`,
    ...rest,
    product: p,
  };
}

export const profile = (id: string, display_name: string | null, default_visibility = "friends") => ({
  id,
  display_name,
  default_visibility,
});

export const friendship = (requester: string, addressee: string, status: "pending" | "accepted") => ({
  requester,
  addressee,
  status,
});
