"use client";

import { useActionState, useState } from "react";
import { updateTin, type AdminFormState } from "@/app/admin-actions";
import { kindsFor, PACKINGS, SPECIES, type Brand, type Product } from "@/lib/types";

/** Every editable field of a tin, saved with updateTin. Same fields as AddTinForm plus brand, barcode and status. */
export function TinEditForm({ tin, brands }: { tin: Product; brands: Pick<Brand, "id" | "name">[] }) {
  const [state, formAction, pending] = useActionState<AdminFormState, FormData>(updateTin.bind(null, tin.id), {});
  const [species, setSpecies] = useState(tin.species);
  const startKinds = kindsFor(tin.species);
  const [kind, setKind] = useState(tin.subspecies && startKinds.includes(tin.subspecies) ? tin.subspecies : "");
  const [packings, setPackings] = useState<string[]>(tin.packings ?? []);
  const kinds = kindsFor(species);
  const togglePacking = (p: string) =>
    setPackings((cur) => (cur.includes(p) ? cur.filter((x) => x !== p) : [...cur, p]));

  return (
    <form action={formAction} className="space-y-4">
      <label className="block space-y-1.5">
        <span className="text-sm font-semibold">Brand</span>
        <select name="brand_id" required defaultValue={tin.brand_id} className="field">
          {brands.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
      </label>

      <label className="block space-y-1.5">
        <span className="text-sm font-semibold">Tin name</span>
        <input name="name" required defaultValue={tin.name} className="field" />
      </label>

      <div className="grid grid-cols-2 gap-3">
        <label className="block space-y-1.5">
          <span className="text-sm font-semibold">Fish</span>
          <select
            name="species"
            required
            className="field capitalize"
            value={species}
            onChange={(e) => {
              setSpecies(e.target.value);
              setKind("");
            }}
          >
            {SPECIES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        <label className="block space-y-1.5">
          <span className="text-sm font-semibold">
            Kind <span className="font-normal text-muted">(optional)</span>
          </span>
          <select
            name="subspecies"
            className="field capitalize"
            value={kind}
            onChange={(e) => setKind(e.target.value)}
            disabled={!kinds.length}
          >
            <option value="">{kinds.length ? "Not sure" : "—"}</option>
            {kinds.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
        </label>
      </div>

      <fieldset className="space-y-1.5">
        <legend className="text-sm font-semibold">Packed in</legend>
        <div className="flex flex-wrap gap-2 pt-1.5">
          {PACKINGS.map((p) => {
            const on = packings.includes(p);
            return (
              <label
                key={p}
                className="chip cursor-pointer select-none has-focus-visible:ring-2 has-focus-visible:ring-sea/40"
                data-active={on}
              >
                <input
                  type="checkbox"
                  name="packings"
                  value={p}
                  checked={on}
                  onChange={() => togglePacking(p)}
                  className="sr-only"
                />
                {p}
              </label>
            );
          })}
        </div>
      </fieldset>

      <div className="grid grid-cols-2 gap-3">
        <label className="block space-y-1.5">
          <span className="text-sm font-semibold">
            Size <span className="font-normal text-muted">(grams)</span>
          </span>
          <input
            name="size_g"
            type="number"
            inputMode="numeric"
            min={1}
            defaultValue={tin.size_g ?? ""}
            className="field"
          />
        </label>
        <label className="block space-y-1.5">
          <span className="text-sm font-semibold">Barcode</span>
          <input
            name="barcode"
            inputMode="numeric"
            defaultValue={tin.barcode ?? ""}
            className="field font-mono"
            autoComplete="off"
          />
        </label>
      </div>

      <label className="block space-y-1.5">
        <span className="text-sm font-semibold">Shown to</span>
        <select name="status" defaultValue={tin.status} className="field">
          <option value="approved">Everyone</option>
          {/* Only offered for a tin that is already waiting, so saving never publishes it by accident. */}
          {tin.status === "pending" && <option value="pending">Only whoever added it (waiting for review)</option>}
          <option value="rejected">Nobody (hidden)</option>
        </select>
      </label>

      {state.error && <p className="rounded-xl bg-coral/10 p-3 text-sm text-coral">{state.error}</p>}
      {state.saved && !state.error && <p className="rounded-xl bg-sea/10 p-3 text-sm text-sea">Saved.</p>}

      <button className="btn w-full" disabled={pending}>
        {pending ? "Saving…" : "Save tin"}
      </button>
    </form>
  );
}
