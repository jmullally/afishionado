"use client";

import { useActionState, useState } from "react";
import { addTin, type AddTinState } from "@/app/actions";
import { kindsFor, PACKINGS, SPECIES } from "@/lib/types";

export type AddTinDefaults = { name: string; brand: string; sizeG: string; barcode: string };

export function AddTinForm({ brands, defaults }: { brands: string[]; defaults: AddTinDefaults }) {
  const [state, formAction, pending] = useActionState<AddTinState, FormData>(addTin, {});
  const [species, setSpecies] = useState("");
  const [kind, setKind] = useState("");
  const [packings, setPackings] = useState<string[]>([]);
  const kinds = kindsFor(species);
  const togglePacking = (p: string) => setPackings((cur) => (cur.includes(p) ? cur.filter((x) => x !== p) : [...cur, p]));

  return (
    <form action={formAction} className="space-y-4">
      {defaults.barcode && (
        <>
          <input type="hidden" name="barcode" value={defaults.barcode} />
          <p className="rounded-xl bg-sea/10 p-3 text-sm text-sea">
            Barcode <span className="font-mono">{defaults.barcode}</span> will be saved with this tin.
          </p>
        </>
      )}
      <label className="block space-y-1.5">
        <span className="text-sm font-semibold">Brand</span>
        <input name="brand" list="brand-list" required defaultValue={defaults.brand} className="field" placeholder="e.g. Ortiz" autoComplete="off" />
        <datalist id="brand-list">
          {brands.map((b) => (
            <option key={b} value={b} />
          ))}
        </datalist>
      </label>

      <label className="block space-y-1.5">
        <span className="text-sm font-semibold">Tin name</span>
        <input
          name="name"
          required
          defaultValue={defaults.name}
          className="field"
          placeholder="e.g. Sardines in Olive Oil"
        />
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
            <option value="" disabled>
              Choose…
            </option>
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
        <legend className="text-sm font-semibold">
          Packed in <span className="font-normal text-muted">(pick all that apply)</span>
        </legend>
        <div className="flex flex-wrap gap-2 pt-1.5">
          {PACKINGS.map((p) => {
            const on = packings.includes(p);
            return (
              <label key={p} className="chip cursor-pointer select-none has-focus-visible:ring-2 has-focus-visible:ring-sea/40" data-active={on}>
                <input type="checkbox" name="packings" value={p} checked={on} onChange={() => togglePacking(p)} className="sr-only" />
                {p}
              </label>
            );
          })}
        </div>
      </fieldset>

      <label className="block space-y-1.5">
        <span className="text-sm font-semibold">
          Size <span className="font-normal text-muted">(grams, optional)</span>
        </span>
        <input name="size_g" type="number" inputMode="numeric" min={1} defaultValue={defaults.sizeG} className="field" placeholder="120" />
      </label>

      {state.error && <p className="rounded-xl bg-coral/10 p-3 text-sm text-coral">{state.error}</p>}

      <button className="btn w-full" disabled={pending}>
        {pending ? "Saving…" : "Add tin and check in"}
      </button>
    </form>
  );
}
