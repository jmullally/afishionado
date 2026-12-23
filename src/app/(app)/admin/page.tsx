import { Suspense } from "react";
import Link from "next/link";
import { AdminTinRow } from "@/components/admin/AdminTinRow";
import { PageHeader } from "@/components/PageHeader";
import { requireAdmin } from "@/lib/admin";
import { formatDate } from "@/lib/format";
import { PRODUCT_SELECT, type Product } from "@/lib/types";
import Loading from "../loading";

type NewTin = Product & { created_at: string };

async function AdminHomeContent() {
  const { supabase } = await requireAdmin();
  const [{ count: tins }, { count: hidden }, { count: brands }, { count: reports }, { data: newest }] =
    await Promise.all([
      supabase.from("products").select("id", { count: "exact", head: true }),
      supabase.from("products").select("id", { count: "exact", head: true }).eq("status", "rejected"),
      supabase.from("brands").select("id", { count: "exact", head: true }),
      supabase.from("reports").select("id", { count: "exact", head: true }),
      supabase
        .from("products")
        .select(PRODUCT_SELECT)
        .not("created_by", "is", null)
        .order("created_at", { ascending: false })
        .limit(20),
    ]);
  const added = (newest ?? []) as NewTin[];

  const links: [string, string, string][] = [
    ["/admin/tins", "🥫 Tins", `${tins ?? 0}${hidden ? ` · ${hidden} hidden` : ""}`],
    ["/admin/brands", "🏷️ Brands", String(brands ?? 0)],
    ["/admin/reports", "🚩 Open reports", String(reports ?? 0)],
  ];

  return (
    <>
      <PageHeader title="Admin" back="/me" />
      <div className="space-y-4">
        {links.map(([href, label, value]) => (
          <Link key={href} href={href} className="card flex items-center justify-between p-4 hover:border-sea">
            <span className="font-semibold">{label}</span>
            <span className="text-muted">{value} ›</span>
          </Link>
        ))}

        <section className="space-y-2">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Newest tins added by people</h2>
          {added.length === 0 ? (
            <p className="card p-4 text-center text-muted">Nobody has added a tin yet.</p>
          ) : (
            added.map((p) => (
              <div key={p.id} className="space-y-0.5">
                <AdminTinRow product={p} />
                <p className="px-1 text-xs text-muted">Added {formatDate(p.created_at)}</p>
              </div>
            ))
          )}
        </section>
      </div>
    </>
  );
}

export default function AdminPage() {
  return (
    // The header is inside the boundary too, so nothing is shown before the admin check passes.
    <Suspense fallback={<Loading />}>
      <AdminHomeContent />
    </Suspense>
  );
}
