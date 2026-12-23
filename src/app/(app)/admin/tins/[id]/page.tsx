import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DeleteTinButton, HideTinButton, MergeTinButton } from "@/components/admin/AdminButtons";
import { AdminTinRow } from "@/components/admin/AdminTinRow";
import { searchTins, sortTins } from "@/components/admin/queries";
import { TinEditForm } from "@/components/admin/TinEditForm";
import { PageHeader } from "@/components/PageHeader";
import { requireAdmin } from "@/lib/admin";
import { PRODUCT_SELECT, type Brand, type Product } from "@/lib/types";
import Loading from "../../../loading";

async function AdminTinContent({ params, searchParams }: PageProps<"/admin/tins/[id]">) {
  const { id } = await params;
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q : "";
  const { supabase } = await requireAdmin();

  const [{ data: tin }, { data: brands }, { data: stats }] = await Promise.all([
    supabase.from("products").select(PRODUCT_SELECT).eq("id", id).maybeSingle<Product>(),
    supabase.from("brands").select("id, name").order("name"),
    supabase.rpc("product_stats", { p_product_id: id }).maybeSingle<{ checkin_count: number }>(),
  ]);
  if (!tin) notFound();
  const checkinCount = Number(stats?.checkin_count ?? 0);
  const hidden = tin.status === "rejected";

  // Merge candidates: search results, or by default the other tins of the same brand.
  const candidates = (
    q
      ? await searchTins(supabase, q, 30)
      : sortTins(
          ((await supabase.from("products").select(PRODUCT_SELECT).eq("brand_id", tin.brand_id).order("name").limit(30))
            .data ?? []) as Product[],
        )
  ).filter((p) => p.id !== tin.id);

  return (
    <>
      <PageHeader
        title="Edit tin"
        back="/admin/tins"
        action={
          <Link href={`/tins/${tin.id}`} className="text-sm font-semibold text-sea">
            View
          </Link>
        }
      />
      <div className="space-y-4">
        <section className="card space-y-1 p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-sea">{tin.brand.name}</p>
          <h2 className="font-display text-xl font-bold leading-tight">{tin.name}</h2>
          <p className="text-sm text-muted">
            {checkinCount} check-in{checkinCount === 1 ? "" : "s"}
            {hidden ? " · Hidden from everyone" : tin.status === "pending" ? " · Pending" : ""}
          </p>
        </section>

        <section className="card p-4">
          <TinEditForm key={tin.id} tin={tin} brands={(brands ?? []) as Pick<Brand, "id" | "name">[]} />
        </section>

        <section className="card space-y-3 p-4">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Hide</h2>
          <p className="text-sm text-muted">
            {hidden
              ? "Nobody can find this tin. Check-ins of it stay in people's diaries."
              : "Hiding keeps the tin and its check-ins but takes it out of search for everyone."}
          </p>
          <HideTinButton id={tin.id} hidden={hidden} />
        </section>

        <section className="card space-y-3 p-4">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Merge into another tin</h2>
          <p className="text-sm text-muted">
            For duplicates: check-ins and want-to-try entries move to the tin you pick, then this one is deleted.
          </p>
          <form action={`/admin/tins/${tin.id}`} className="flex gap-2">
            <input
              name="q"
              defaultValue={q}
              type="search"
              placeholder="Search for the tin to keep…"
              className="field"
              autoComplete="off"
            />
            <button className="btn" type="submit">
              Go
            </button>
          </form>
          {!q && candidates.length > 0 && <p className="text-sm text-muted">Other {tin.brand.name} tins:</p>}
          <div className="space-y-2">
            {candidates.map((p) => (
              <AdminTinRow
                key={p.id}
                product={p}
                action={<MergeTinButton fromId={tin.id} intoId={p.id} intoLabel={`${p.brand.name} ${p.name}`} />}
              />
            ))}
          </div>
          {candidates.length === 0 && <p className="text-center text-sm text-muted">No other tins found.</p>}
        </section>

        <section className="card p-4">
          <DeleteTinButton id={tin.id} checkinCount={checkinCount} />
        </section>
      </div>
    </>
  );
}

export default function AdminTinPage({ params, searchParams }: PageProps<"/admin/tins/[id]">) {
  return (
    <Suspense fallback={<Loading />}>
      <AdminTinContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}
