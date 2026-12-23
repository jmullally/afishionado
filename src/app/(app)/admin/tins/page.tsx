import { Suspense } from "react";
import { AdminTinRow } from "@/components/admin/AdminTinRow";
import { searchTins } from "@/components/admin/queries";
import { PageHeader } from "@/components/PageHeader";
import { requireAdmin } from "@/lib/admin";
import Loading from "../../loading";

async function AdminTinsContent({ searchParams }: Pick<PageProps<"/admin/tins">, "searchParams">) {
  const { supabase } = await requireAdmin();
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q : "";
  const tins = await searchTins(supabase, q, 200);

  return (
    <>
      <PageHeader title="Tins" back="/admin" />
      <div className="space-y-4">
        <form action="/admin/tins" className="flex gap-2">
          <input
            name="q"
            defaultValue={q}
            type="search"
            placeholder="Search brand, tin, fish or barcode…"
            className="field"
            autoComplete="off"
          />
          <button className="btn" type="submit">
            Go
          </button>
        </form>
        <p className="text-sm text-muted">
          {tins.length} tin{tins.length === 1 ? "" : "s"}, hidden ones included. Tap one to edit it.
        </p>
        <div className="space-y-2">
          {tins.map((p) => (
            <AdminTinRow key={p.id} product={p} />
          ))}
        </div>
        {tins.length === 0 && <p className="card p-4 text-center text-muted">No tins match.</p>}
      </div>
    </>
  );
}

export default function AdminTinsPage({ searchParams }: PageProps<"/admin/tins">) {
  return (
    <Suspense fallback={<Loading />}>
      <AdminTinsContent searchParams={searchParams} />
    </Suspense>
  );
}
