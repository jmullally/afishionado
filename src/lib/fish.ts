/** Shared wording for a tin's fish, kind and packed-in options. */

type TinFish = {
  species: string;
  subspecies?: string | null;
  packings?: readonly string[] | null;
  /** Older single value; still present on tins saved on a phone before multi-select. */
  packing?: string | null;
};

/** Everything a tin is packed in, falling back to the older single value. */
export function packingsOf(tin: TinFish): readonly string[] {
  if (tin.packings?.length) return tin.packings;
  return tin.packing ? [tin.packing] : [];
}

/** "tuna (albacore)", or just "tuna" when the kind isn't known. */
export function fishLabel(tin: TinFish) {
  return tin.subspecies ? `${tin.species} (${tin.subspecies})` : tin.species;
}

/** The line under a tin's name: "tuna (albacore) · olive oil, tomato sauce". */
export function fishSummary(tin: TinFish) {
  return [fishLabel(tin), packingsOf(tin).join(", ")].filter(Boolean).join(" · ");
}
