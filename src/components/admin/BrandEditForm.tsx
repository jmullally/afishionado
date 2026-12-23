"use client";

import { useActionState } from "react";
import { updateBrand, type AdminFormState } from "@/app/admin-actions";
import type { Brand } from "@/lib/types";

export function BrandEditForm({ brand }: { brand: Brand }) {
  const [state, formAction, pending] = useActionState<AdminFormState, FormData>(updateBrand.bind(null, brand.id), {});
  return (
    <form action={formAction} className="space-y-4">
      <label className="block space-y-1.5">
        <span className="text-sm font-semibold">Brand name</span>
        <input name="name" required defaultValue={brand.name} className="field" />
      </label>
      <label className="block space-y-1.5">
        <span className="text-sm font-semibold">
          Country <span className="font-normal text-muted">(optional)</span>
        </span>
        <input name="country" defaultValue={brand.country ?? ""} className="field" />
      </label>
      {state.error && <p className="rounded-xl bg-coral/10 p-3 text-sm text-coral">{state.error}</p>}
      {state.saved && !state.error && <p className="rounded-xl bg-sea/10 p-3 text-sm text-sea">Saved.</p>}
      <button className="btn w-full" disabled={pending}>
        {pending ? "Saving…" : "Save brand"}
      </button>
    </form>
  );
}
