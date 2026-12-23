import type { SupabaseClient } from "@supabase/supabase-js";
import { PRODUCT_SELECT, type Brand, type Product } from "@/lib/types";

/** Strips characters that have meaning in PostgREST filter strings (same as TinSearch). */
export const cleanTerm = (q: string) => q.replace(/[%,()*"\\]/g, " ").trim();

/**
 * Tins matching a brand, tin name or fish, sorted by brand then name. For admins RLS returns every
 * tin, hidden ones included.
 */
export async function searchTins(supabase: SupabaseClient, q: string, limit = 100): Promise<Product[]> {
  const term = cleanTerm(q);
  let query = supabase.from("products").select(PRODUCT_SELECT).order("name").limit(limit);
  if (term) {
    const { data: brands } = await supabase.from("brands").select("id").ilike("name", `%${term}%`);
    const ids = (brands ?? []).map((b) => b.id as string);
    const filters = [
      `name.ilike.%${term}%`,
      `species.ilike.%${term}%`,
      `subspecies.ilike.%${term}%`,
      `barcode.eq.${term}`,
    ];
    if (ids.length) filters.push(`brand_id.in.(${ids.join(",")})`);
    query = query.or(filters.join(","));
  }
  const { data } = await query;
  return sortTins((data ?? []) as Product[]);
}

export const sortTins = (tins: Product[]) =>
  [...tins].sort((a, b) => a.brand.name.localeCompare(b.brand.name) || a.name.localeCompare(b.name));

export type BrandWithCount = Brand & { products: { count: number }[] };

/** Number of tins from PostgREST's embedded `products(count)`. */
export const tinCountOf = (b: Pick<BrandWithCount, "products">) => Number(b.products?.[0]?.count ?? 0);
