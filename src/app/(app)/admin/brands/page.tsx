import { Suspense } from "react";
import Link from "next/link";
import { cleanTerm, tinCountOf, type BrandWithCount } from "@/components/admin/queries";
import { PageHeader } from "@/components/PageHeader";
import { requireAdmin } from "@/lib/admin";
import Loading from "../../loading";

async function AdminBrandsContent({ searchParams }: Pick<PageProps<"/admin/brands">, "searchParams">) {
  const { supabase } = await requireAdmin();
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q : "";
  const term = cleanTerm(q);

  let query = supabase.from("brands").select("id, name, country, products(count)").order("name");
  if (term) query = query.ilike("name", `%${term}%`);
  const { data } = await query;
  const brands = (data ?? []) as BrandWithCount[];

  return (
    <>
      <PageHeader title="Brands" back="/admin" />
      <div className="space-y-4">
        <form action="/admin/brands" className="flex gap-2">
          <input
            name="q"
            defaultValue={q}
            type="search"
            placeholder="Search brands…"
            className="field"
            autoComplete="off"
          />
          <button className="btn" type="submit">
            Go
          </button>
        </form>
        <div className="space-y-2">
          {brands.map((b) => {
            const n = tinCountOf(b);
            return (
              <Link
                key={b.id}
                href={`/admin/brands/${b.id}`}
                className="card flex items-center justify-between gap-3 p-3 hover:border-sea"
              >
                <span className="min-w-0">
                  <span className="block truncate font-semibold">{b.name}</span>
                  {b.country && <span className="block truncate text-sm text-muted">{b.country}</span>}
                </span>
                <span className="shrink-0 text-sm text-muted">
                  {n} tin{n === 1 ? "" : "s"} ›
                </span>
              </Link>
            );
          })}
        </div>
        {brands.length === 0 && <p className="card p-4 text-center text-muted">No brands match.</p>}
      </div>
    </>
  );
}

export default function AdminBrandsPage({ searchParams }: PageProps<"/admin/brands">) {
  return (
    <Suspense fallback={<Loading />}>
      <AdminBrandsContent searchParams={searchParams} />
    </Suspense>
  );
}
