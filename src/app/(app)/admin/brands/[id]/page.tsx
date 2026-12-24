import { Suspense } from "react";
import { notFound } from "next/navigation";
import { DeleteBrandButton, MergeBrandForm } from "@/components/admin/AdminButtons";
import { AdminTinRow } from "@/components/admin/AdminTinRow";
import { BrandEditForm } from "@/components/admin/BrandEditForm";
import { sortTins } from "@/components/admin/queries";
import { PageHeader } from "@/components/PageHeader";
import { requireAdmin } from "@/lib/admin";
import { PRODUCT_SELECT, type Brand, type Product } from "@/lib/types";
import Loading from "../../../loading";

async function AdminBrandContent({ params }: Pick<PageProps<"/admin/brands/[id]">, "params">) {
  const { id } = await params;
  const { supabase } = await requireAdmin();

  const [{ data: brand }, { data: allBrands }, { data: tinRows }] = await Promise.all([
    supabase.from("brands").select("id, name, country").eq("id", id).maybeSingle<Brand>(),
    supabase.from("brands").select("id, name").order("name"),
    supabase.from("products").select(PRODUCT_SELECT).eq("brand_id", id).order("name"),
  ]);
  if (!brand) notFound();
  const tins = sortTins((tinRows ?? []) as Product[]);

  return (
    <>
      <PageHeader title="Edit brand" back="/admin/brands" />
      <div className="space-y-4">
        <section className="card p-4">
          <BrandEditForm key={brand.id} brand={brand} />
        </section>

        <section className="space-y-2">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">
            {tins.length} tin{tins.length === 1 ? "" : "s"}
          </h2>
          {tins.map((p) => (
            <AdminTinRow key={p.id} product={p} />
          ))}
        </section>

        <section className="card space-y-3 p-4">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Merge into another brand</h2>
          <p className="text-sm text-muted">
            For duplicates: every tin moves to the brand you pick, then this one is deleted.
          </p>
          <MergeBrandForm key={brand.id} fromId={brand.id} brands={(allBrands ?? []) as Pick<Brand, "id" | "name">[]} />
        </section>

        <section className="card p-4">
          <DeleteBrandButton id={brand.id} tinCount={tins.length} />
        </section>
      </div>
    </>
  );
}

export default function AdminBrandPage({ params }: PageProps<"/admin/brands/[id]">) {
  return (
    <Suspense fallback={<Loading />}>
      <AdminBrandContent params={params} />
    </Suspense>
  );
}
