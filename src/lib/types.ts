export type Brand = {
  id: string;
  name: string;
  country: string | null;
};

export type Product = {
  id: string;
  brand_id: string;
  name: string;
  species: string;
  /** A kind within the fish, e.g. albacore for tuna. Null when unknown. See SUBSPECIES. */
  subspecies: string | null;
  /** Everything the tin is packed in, e.g. ["olive oil", "tomato sauce", "spicy"]. */
  packings: string[];
  /** Older single packed-in value, kept in step with packings[0] by the database. Read packingsOf() instead. */
  packing: string | null;
  size_g: number | null;
  barcode: string | null;
  image_url: string | null;
  status: "approved" | "pending" | "rejected";
  brand: Brand;
};

export type Visibility = "private" | "friends";

export type Profile = {
  id: string;
  display_name: string | null;
  default_visibility: Visibility;
};

export type Checkin = {
  id: string;
  user_id: string;
  product_id: string;
  visibility: Visibility;
  rating: number;
  note: string | null;
  location: string | null;
  photo_path: string | null;
  thumb_path: string | null;
  tried_on: string;
  created_at: string;
  product: Product;
  /** Signed URL for photo_path, filled in server-side. */
  photo_url?: string | null;
  /** Signed URL for thumb_path, falling back to photo_url for older photos without one. */
  thumb_url?: string | null;
};

/** A report filed against a friend's check-in. checkin_id is null once the check-in is deleted. */
export type Report = {
  id: string;
  reporter: string;
  checkin_id: string | null;
  reported_user: string | null;
  reason: string | null;
  created_at: string;
};

export const SPECIES = [
  "sardines",
  "mackerel",
  "anchovies",
  "tuna",
  "salmon",
  "trout",
  "herring",
  "mussels",
  "cockles",
  "clams",
  "oysters",
  "octopus",
  "squid",
  "other",
] as const;

export type Species = (typeof SPECIES)[number];

/**
 * Starter list of kinds for each fish, shown once the fish is chosen. Optional when adding a tin.
 * A fish with no list here (cockles, other) just has no kind. Keep in step with the name matching
 * in supabase/migrations/0006_subspecies_and_packings.sql if you rename one.
 */
export const SUBSPECIES: Readonly<Record<string, readonly string[]>> = {
  sardines: ["european", "brisling", "pacific", "sardinella"],
  mackerel: ["atlantic", "chub", "spanish", "king", "horse"],
  anchovies: ["cantabrian", "mediterranean", "white", "peruvian", "argentine"],
  tuna: ["albacore", "yellowfin", "skipjack", "bluefin", "bigeye", "tongol"],
  salmon: ["sockeye", "pink", "coho", "king", "chum", "atlantic"],
  trout: ["rainbow", "steelhead", "brown"],
  herring: ["atlantic", "baltic", "pacific"],
  mussels: ["blue", "mediterranean", "green-lipped"],
  clams: ["razor", "carpet", "manila", "surf", "baby"],
  oysters: ["pacific", "eastern", "flat"],
  octopus: ["common", "baby"],
  squid: ["common", "baby"],
} satisfies Partial<Record<Species, readonly string[]>>;

export const kindsFor = (species: string): readonly string[] => SUBSPECIES[species] ?? [];

export const PACKINGS = [
  "olive oil",
  "sunflower oil",
  "tomato sauce",
  "escabeche",
  "spicy",
  "lemon",
  "smoked",
  "brine",
  "water",
  "ink",
  "other",
] as const;

export const PRODUCT_SELECT = "*, brand:brands(*)";
export const CHECKIN_SELECT = "*, product:products(*, brand:brands(*))";
