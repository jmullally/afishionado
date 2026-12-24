import Link from "next/link";
import { TinMark } from "@/components/Logo";
import { fishSummary } from "@/lib/fish";
import type { Product } from "@/lib/types";

/** A tin in the admin lists: links to its edit page and says when it is hidden. */
export function AdminTinRow({ product, action }: { product: Product; action?: React.ReactNode }) {
  return (
    <div className="card flex items-center gap-3 p-3">
      <Link href={`/admin/tins/${product.id}`} className="flex min-w-0 flex-1 items-center gap-3">
        <TinMark className="h-10 w-10 shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-semibold uppercase tracking-wide text-sea">{product.brand.name}</p>
          <p className="truncate font-semibold">{product.name}</p>
          <p className="truncate text-sm capitalize text-muted">
            {fishSummary(product)}
            {product.size_g ? ` · ${product.size_g} g` : ""}
          </p>
        </div>
      </Link>
      {product.status !== "approved" && (
        <span className="shrink-0 rounded-full bg-coral/15 px-2 py-0.5 text-xs font-semibold text-coral">
          {product.status === "rejected" ? "Hidden" : "Pending"}
        </span>
      )}
      {action}
    </div>
  );
}
