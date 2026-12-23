// Shared fixtures for the component tests (SPEC components).
import type { Checkin, Product } from "@/lib/types";

export function makeProduct(over: Partial<Product> = {}): Product {
  return {
    id: "prod-1",
    brand_id: "brand-1",
    name: "Sardines in Olive Oil",
    species: "sardines",
    subspecies: null,
    packings: ["olive oil"],
    packing: "olive oil",
    size_g: 120,
    barcode: null,
    image_url: null,
    status: "approved",
    brand: { id: "brand-1", name: "Ortiz", country: "Spain" },
    ...over,
  };
}

export function makeCheckin(over: Partial<Checkin> = {}): Checkin {
  return {
    id: "chk-1",
    user_id: "user-1",
    product_id: "prod-1",
    visibility: "friends",
    rating: 4,
    note: null,
    location: null,
    photo_path: null,
    thumb_path: null,
    tried_on: "2026-12-01",
    created_at: "2026-12-01T12:00:00Z",
    product: makeProduct(),
    ...over,
  };
}

/**
 * A chainable stand-in for a PostgREST query builder. Every method records its call and returns the
 * builder; awaiting it resolves to `result`.
 */
export type Call = [method: string, ...args: unknown[]];
export function queryBuilder(result: unknown) {
  const calls: Call[] = [];
  const builder: Record<string, unknown> = {};
  for (const m of ["select", "eq", "neq", "order", "limit", "ilike", "or", "update", "insert", "delete", "in"]) {
    builder[m] = (...args: unknown[]) => {
      calls.push([m, ...args]);
      return builder;
    };
  }
  builder.then = (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
    Promise.resolve(result).then(resolve, reject);
  return { builder, calls };
}

/**
 * Replaces window.location with a plain object so full-page navigations (`location.href = …`) can be
 * observed; jsdom cannot navigate. Undo with vi.unstubAllGlobals().
 */
export function stubLocation(stubGlobal: (name: string, value: unknown) => unknown) {
  const loc = { href: "http://localhost:3000/", origin: "http://localhost:3000" };
  stubGlobal("location", loc);
  return loc;
}
