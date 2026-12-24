import type { SupabaseClient } from "@supabase/supabase-js";
import { packingsOf } from "@/lib/fish";
import { PHOTO_BUCKET } from "@/lib/supabase/config";
import type { Visibility } from "@/lib/types";
import {
  announceChange,
  getMeta,
  getPending,
  removePending,
  saveCatalog,
  updatePending,
  type OfflineTin,
  type PendingCheckin,
} from "./db";

export type NewCheckin = {
  id: string;
  productId: string;
  rating: number;
  note: string | null;
  location: string | null;
  triedOn: string;
  visibility: Visibility;
  photo: Blob | null;
  thumb: Blob | null;
};

/** True when a failure means "no connection" rather than the server saying no. */
export function isNetworkError(err: unknown) {
  if (typeof navigator !== "undefined" && !navigator.onLine) return true;
  if (err instanceof TypeError) return true; // fetch() failing outright
  const e = err as { name?: string; message?: string; status?: number } | null;
  return (
    e?.name === "AuthRetryableFetchError" ||
    e?.status === 0 ||
    /failed to fetch|network|load failed|fetch failed/i.test(e?.message ?? "")
  );
}

/**
 * Uploads a new check-in and its photos. Safe to repeat: the check-in's id is chosen on the phone,
 * so a retry after a dropped connection finds the photos and row already there and carries on.
 */
export async function saveNewCheckin(supabase: SupabaseClient, userId: string, c: NewCheckin) {
  let photoFields = { photo_path: null as string | null, thumb_path: null as string | null };
  if (c.photo && c.thumb) {
    photoFields = { photo_path: `${userId}/${c.id}.jpg`, thumb_path: `${userId}/${c.id}_thumb.jpg` };
    const bucket = supabase.storage.from(PHOTO_BUCKET);
    const results = await Promise.all([
      bucket.upload(photoFields.photo_path!, c.photo, { contentType: "image/jpeg" }),
      bucket.upload(photoFields.thumb_path!, c.thumb, { contentType: "image/jpeg" }),
    ]);
    const upErr = results.find((r) => r.error && !/already exists/i.test(r.error.message))?.error;
    if (upErr) throw upErr;
  }

  const { error } = await supabase.from("checkins").insert({
    id: c.id,
    product_id: c.productId,
    rating: c.rating,
    note: c.note,
    location: c.location,
    tried_on: c.triedOn,
    visibility: c.visibility,
    ...photoFields,
  });
  // 23505: this check-in already made it on an earlier try.
  if (error && error.code !== "23505") throw error;
  return photoFields;
}

/** The signed-in person's id from the saved session, or null if nobody is signed in. */
export async function signedInUserId(supabase: SupabaseClient): Promise<string | null> {
  try {
    const { data } = await supabase.auth.getSession();
    return data.session?.user.id ?? null;
  } catch {
    return null;
  }
}

/**
 * Whose check-in this is, even offline: the saved session, or else the owner of the catalog on this
 * phone (an expired session can't be refreshed without a connection). Only for saving to the queue;
 * uploading needs a live sign-in.
 */
export async function sessionUserId(supabase: SupabaseClient): Promise<string | null> {
  return (await signedInUserId(supabase)) ?? (await getMeta().catch(() => null))?.userId ?? null;
}

/** navigator.onLine only knows about Wi-Fi or data being on; this checks the site actually answers. */
export async function canReachSite() {
  if (!navigator.onLine) return false;
  try {
    const res = await fetch(`/robots.txt?ping=${Date.now()}`, { cache: "no-store", signal: AbortSignal.timeout(5000) });
    return res.ok;
  } catch {
    return false;
  }
}

let uploading: Promise<{ uploaded: number; waiting: number }> | null = null;

/** Uploads every check-in saved offline by `userId`. Returns how many went up and how many are left. */
export function uploadPending(supabase: SupabaseClient, userId: string) {
  uploading ??= (async () => {
    let uploaded = 0;
    const pending = (await getPending()).sort((a, b) => a.savedAt.localeCompare(b.savedAt));
    for (const p of pending.filter((x) => x.userId === userId)) {
      try {
        await saveNewCheckin(supabase, userId, p);
        await removePending(p.id);
        uploaded++;
      } catch (err) {
        if (isNetworkError(err)) break; // Connection dropped again; try the rest later.
        const message = err instanceof Error ? err.message : String((err as { message?: string })?.message ?? err);
        await updatePending({ ...p, lastError: message } satisfies PendingCheckin);
      }
    }
    const waiting = (await getPending()).length;
    if (uploaded) announceChange();
    return { uploaded, waiting };
  })().finally(() => (uploading = null));
  return uploading;
}

const PAGE = 1000;

async function fetchAll<T>(query: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>) {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const res = await query(from, from + PAGE - 1);
    if (res.error) throw res.error;
    const data = res.data as T[] | null;
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE) return rows;
  }
}

/** Downloads the catalog and a summary of your own diary so scanning and check-ins work offline. */
export async function refreshCatalog(supabase: SupabaseClient, userId: string) {
  type ProductRow = {
    id: string;
    name: string;
    species: string;
    subspecies: string | null;
    packings: string[] | null;
    packing: string | null;
    barcode: string | null;
    brand: { name: string } | null;
  };
  type MineRow = { product_id: string; rating: number; tried_on: string };

  const [products, mine, wanted, profile] = await Promise.all([
    fetchAll<ProductRow>((a, b) =>
      supabase
        .from("products")
        .select("id, name, species, subspecies, packings, packing, barcode, brand:brands(name)")
        .neq("status", "rejected") // hidden tins stay out (admins could otherwise see them)
        .order("id")
        .range(a, b),
    ),
    fetchAll<MineRow>((a, b) =>
      supabase
        .from("checkins")
        .select("product_id, rating, tried_on")
        .eq("user_id", userId)
        .order("tried_on", { ascending: false })
        .order("created_at", { ascending: false })
        .range(a, b),
    ),
    fetchAll<{ product_id: string }>((a, b) =>
      supabase.from("wishlist").select("product_id").eq("user_id", userId).range(a, b),
    ),
    supabase.from("profiles").select("default_visibility").eq("id", userId).maybeSingle(),
  ]);

  // Nothing readable usually means the session lapsed; keep the copy already on the phone.
  if (!products.length) return;

  const history = new Map<string, { count: number; lastRating: number; lastTriedOn: string }>();
  for (const c of mine) {
    const h = history.get(c.product_id);
    if (h) h.count++;
    else history.set(c.product_id, { count: 1, lastRating: Number(c.rating), lastTriedOn: c.tried_on });
  }
  const wantedIds = new Set(wanted.map((w) => w.product_id));

  const tins: OfflineTin[] = products.map((p) => {
    const h = history.get(p.id);
    return {
      id: p.id,
      name: p.name,
      brand: p.brand?.name ?? "",
      species: p.species,
      subspecies: p.subspecies,
      packings: [...packingsOf(p)],
      barcode: p.barcode,
      count: h?.count ?? 0,
      lastRating: h?.lastRating ?? null,
      lastTriedOn: h?.lastTriedOn ?? null,
      wanted: wantedIds.has(p.id),
    };
  });

  await saveCatalog(tins, {
    userId,
    catalogAt: new Date().toISOString(),
    defaultVisibility: (profile.data?.default_visibility as Visibility | undefined) ?? "friends",
  });
  announceChange();
}
