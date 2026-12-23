import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { kindsFor, PRODUCT_SELECT, SPECIES, type Product } from "@/lib/types";
import { ScanButton } from "./ScanButton";
import { TinRow } from "./TinRow";

/**
 * Search form + results. `basePath` is the page the form submits to; in "checkin" mode results open
 * the check-in form. With `barcode`, results instead ask to link that scanned barcode to the tin.
 * Picking a fish shows a second row of chips for its kinds (`kind`, e.g. albacore for tuna).
 */
export async function TinSearch({
  q,
  species,
  kind: kindParam = "",
  basePath,
  mode,
  barcode,
}: {
  q: string;
  species: string;
  kind?: string;
  basePath: string;
  mode: "browse" | "checkin";
  barcode?: string;
}) {
  const supabase = await createClient();
  const kinds = kindsFor(species);
  const kind = kinds.includes(kindParam) ? kindParam : "";
  // Strip characters that have meaning in PostgREST filter strings.
  const term = q.replace(/[%,()*"\\]/g, " ").trim();

  // Hidden tins stay out of the catalog (admins could otherwise see them here).
  let query = supabase.from("products").select(PRODUCT_SELECT).neq("status", "rejected").order("name").limit(80);
  if (species) query = query.eq("species", species);
  if (kind) query = query.eq("subspecies", kind);
  if (term) {
    const { data: brands } = await supabase.from("brands").select("id").ilike("name", `%${term}%`);
    const ids = (brands ?? []).map((b) => b.id);
    const filters = [`name.ilike.%${term}%`, `species.ilike.%${term}%`, `subspecies.ilike.%${term}%`];
    if (ids.length) filters.push(`brand_id.in.(${ids.join(",")})`);
    query = query.or(filters.join(","));
  }
  const { data } = await query;
  const products = ((data ?? []) as Product[]).sort(
    (a, b) => a.brand.name.localeCompare(b.brand.name) || a.name.localeCompare(b.name),
  );

  const chipHref = (s: string, k = "") => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (s) params.set("species", s);
    if (k) params.set("kind", k);
    if (barcode && mode === "checkin") params.set("for", "checkin");
    const qs = params.toString();
    return qs ? `${basePath}?${qs}` : basePath;
  };
  const linkFor = (p: Product) =>
    barcode
      ? `/scan/${barcode}/link?product=${p.id}${mode === "checkin" ? "&for=checkin" : ""}`
      : mode === "checkin"
        ? `/checkin/new?product=${p.id}`
        : `/tins/${p.id}`;

  return (
    <div className="space-y-4">
      <form action={basePath} className="flex gap-2">
        {species && <input type="hidden" name="species" value={species} />}
        {kind && <input type="hidden" name="kind" value={kind} />}
        {barcode && mode === "checkin" && <input type="hidden" name="for" value="checkin" />}
        <input
          name="q"
          defaultValue={q}
          type="search"
          placeholder="Search brand, tin or fish…"
          className="field"
          autoComplete="off"
        />
        <button className="btn" type="submit">
          Go
        </button>
        {!barcode && <ScanButton mode={mode} />}
      </form>

      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
        <Link href={chipHref("")} className="chip" data-active={!species}>
          All
        </Link>
        {SPECIES.map((s) => (
          <Link key={s} href={chipHref(s)} className="chip" data-active={species === s}>
            {s}
          </Link>
        ))}
      </div>

      {kinds.length > 0 && (
        <div className="-mx-4 -mt-2 flex gap-2 overflow-x-auto px-4 pb-1">
          <Link href={chipHref(species)} className="chip" data-active={!kind}>
            All {species}
          </Link>
          {kinds.map((k) => (
            <Link key={k} href={chipHref(species, k)} className="chip" data-active={kind === k}>
              {k}
            </Link>
          ))}
        </div>
      )}

      <div className="space-y-2">
        {products.map((p) => (
          <TinRow key={p.id} product={p} href={linkFor(p)} />
        ))}
      </div>

      {!barcode && (
        <div className="card p-4 text-center">
          <p className="text-muted">{products.length === 0 ? "No tins match." : "Can't find your tin?"}</p>
          <Link href={`/tins/new${q ? `?name=${encodeURIComponent(q)}` : ""}`} className="btn-ghost mt-3 w-full">
            Add a new tin
          </Link>
        </div>
      )}
    </div>
  );
}
