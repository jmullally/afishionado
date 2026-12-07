"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
import { normalizeBarcode } from "@/lib/barcode";
import { photoPaths } from "@/lib/photos";
import { PHOTO_BUCKET } from "@/lib/supabase/config";
import { kindsFor, PACKINGS } from "@/lib/types";

export async function toggleWishlist(productId: string, saved: boolean) {
  const { supabase, user } = await requireUser();
  if (saved) {
    await supabase.from("wishlist").delete().eq("user_id", user.id).eq("product_id", productId);
  } else {
    await supabase.from("wishlist").insert({ user_id: user.id, product_id: productId });
  }
  revalidatePath(`/tins/${productId}`);
  revalidatePath("/wishlist");
}

export async function deleteCheckin(id: string) {
  const { supabase, user } = await requireUser();
  const { data } = await supabase
    .from("checkins")
    .select("photo_path, thumb_path, product_id")
    .eq("id", id)
    .eq("user_id", user.id)
    .single();
  if (!data) return;

  await supabase.from("checkins").delete().eq("id", id);
  const paths = photoPaths(data);
  if (paths.length) await supabase.storage.from(PHOTO_BUCKET).remove(paths);

  revalidatePath("/", "layout");
  redirect(`/tins/${data.product_id}`);
}

export type AddTinState = { error?: string };

export async function addTin(_prev: AddTinState, form: FormData): Promise<AddTinState> {
  const { supabase, user } = await requireUser();
  const brandName = String(form.get("brand") ?? "").trim();
  const name = String(form.get("name") ?? "").trim();
  const species = String(form.get("species") ?? "").trim();
  const kind = String(form.get("subspecies") ?? "").trim();
  const subspecies = kindsFor(species).includes(kind) ? kind : null;
  // Checkboxes: keep known options only, in the list's order. The database copies the first into
  // the older single `packing` column.
  const picked = new Set(form.getAll("packings").map((v) => String(v).trim()));
  const packings = PACKINGS.filter((p) => picked.has(p));
  const sizeRaw = Number(form.get("size_g"));
  const size_g = Number.isFinite(sizeRaw) && sizeRaw > 0 ? Math.round(sizeRaw) : null;
  const barcode = normalizeBarcode(String(form.get("barcode") ?? ""));

  if (!brandName || !name || !species) return { error: "Brand, name and species are required." };

  let { data: brand } = await supabase.from("brands").select("id").ilike("name", brandName.replace(/[\\%_]/g, "\\$&")).maybeSingle();
  if (!brand) {
    const inserted = await supabase
      .from("brands")
      .insert({ name: brandName, created_by: user.id })
      .select("id")
      .single();
    if (inserted.error) return { error: inserted.error.message };
    brand = inserted.data;
  }

  const { data: product, error } = await supabase
    .from("products")
    .insert({ brand_id: brand.id, name, species, subspecies, packings, size_g, barcode, created_by: user.id })
    .select("id")
    .single();
  if (error) {
    if (error.code === "23505") return { error: "Another tin in the catalog already has this barcode." };
    return { error: error.message };
  }

  revalidatePath("/tins");
  redirect(`/checkin/new?product=${product.id}`);
}

/** Attaches a scanned barcode to a catalog tin, then continues to it (or its check-in form). */
export async function linkBarcode(form: FormData) {
  const { supabase } = await requireUser();
  const barcode = normalizeBarcode(String(form.get("barcode") ?? ""));
  const productId = String(form.get("product") ?? "");
  if (barcode && productId) {
    await supabase.rpc("set_product_barcode", { p_product_id: productId, p_barcode: barcode });
  }
  revalidatePath("/tins");
  redirect(form.get("for") === "checkin" ? `/checkin/new?product=${productId}` : `/tins/${productId}`);
}

export async function signOut() {
  const { supabase } = await requireUser();
  await supabase.auth.signOut();
  redirect("/login");
}

/** Permanently deletes the signed-in account: photos first (Storage API), then the account and everything that cascades from it. */
export async function deleteAccount(): Promise<{ error?: string }> {
  const { supabase, user } = await requireUser();
  const bucket = supabase.storage.from(PHOTO_BUCKET);
  for (;;) {
    const { data, error } = await bucket.list(user.id, { limit: 1000 });
    if (error) return { error: `Couldn't remove your photos: ${error.message}` };
    if (!data.length) break;
    const { error: removeError } = await bucket.remove(data.map((f) => `${user.id}/${f.name}`));
    if (removeError) return { error: `Couldn't remove your photos: ${removeError.message}` };
  }
  const { error } = await supabase.rpc("delete_my_account");
  if (error) return { error: `Couldn't delete your account: ${error.message}` };
  await supabase.auth.signOut();
  return {};
}
