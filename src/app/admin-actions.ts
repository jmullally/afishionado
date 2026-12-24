"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/admin";
import { normalizeBarcode } from "@/lib/barcode";
import { photoPaths } from "@/lib/photos";
import { PHOTO_BUCKET } from "@/lib/supabase/config";
import { kindsFor, PACKINGS } from "@/lib/types";

// Admin changes show up everywhere (catalog, tin pages, feeds, diaries, the admin area itself), so
// refresh the whole app rather than guessing which pages show the row.
const refresh = () => revalidatePath("/", "layout");

export type AdminFormState = { error?: string; saved?: boolean };

// Tins -------------------------------------------------------------------------------------------

export async function updateTin(id: string, _prev: AdminFormState, form: FormData): Promise<AdminFormState> {
  const { supabase } = await requireAdmin();
  const brand_id = String(form.get("brand_id") ?? "").trim();
  const name = String(form.get("name") ?? "").trim();
  const species = String(form.get("species") ?? "").trim();
  const kind = String(form.get("subspecies") ?? "").trim();
  const subspecies = kindsFor(species).includes(kind) ? kind : null;
  const picked = new Set(form.getAll("packings").map((v) => String(v).trim()));
  const packings = PACKINGS.filter((p) => picked.has(p));
  const sizeText = String(form.get("size_g") ?? "").trim();
  const sizeRaw = Number(sizeText);
  const barcodeText = String(form.get("barcode") ?? "").trim();
  const barcode = normalizeBarcode(barcodeText);
  const status = String(form.get("status") ?? "approved");

  if (!brand_id || !name || !species) return { error: "Brand, name and species are required." };
  if (sizeText && !(Number.isFinite(sizeRaw) && sizeRaw > 0)) return { error: "Size must be a number of grams above 0." };
  if (barcodeText && !barcode) return { error: "A barcode is 8 to 14 digits." };
  if (status !== "approved" && status !== "rejected" && status !== "pending") return { error: "Pick whether the tin is shown or hidden." };
  const size_g = sizeText ? Math.round(sizeRaw) : null;

  const { error } = await supabase
    .from("products")
    .update({ brand_id, name, species, subspecies, packings, size_g, barcode, status })
    .eq("id", id);
  if (error) {
    if (error.code === "23505") return { error: "Another tin in the catalog already has this barcode." };
    if (error.code === "23503") return { error: "That brand no longer exists." };
    return { error: error.message };
  }

  refresh();
  return { saved: true };
}

/** Hides a tin from everyone but admins (status 'rejected'), or shows it again ('approved'). */
export async function setTinHidden(id: string, hidden: boolean): Promise<void> {
  const { supabase } = await requireAdmin();
  await supabase.from("products").update({ status: hidden ? "rejected" : "approved" }).eq("id", id);
  refresh();
}

/**
 * Deletes a tin nobody has checked in. Deleting a tin cascades its check-ins, so the database
 * (admin_delete_product, which locks the tin and counts every user's check-ins) refuses one with any.
 */
export async function deleteTin(id: string): Promise<{ error?: string }> {
  const { supabase } = await requireAdmin();
  const { data: deleted, error } = await supabase.rpc("admin_delete_product", { p_id: id });
  if (error) return { error: error.message };
  if (deleted !== true) {
    return { error: "This tin has check-ins, so it can't be deleted. Merge it into another tin or hide it instead." };
  }

  refresh();
  redirect("/admin/tins");
}

/**
 * Moves every check-in and wishlist entry from one tin to another, then deletes the first. The
 * database refuses a hidden target ("Unhide the tin you are merging into first"); its message is shown.
 */
export async function mergeTins(fromId: string, intoId: string): Promise<{ error?: string }> {
  const { supabase } = await requireAdmin();
  if (!fromId || !intoId) return { error: "Pick a tin to merge into." };
  if (fromId === intoId) return { error: "A tin can't be merged into itself." };

  const { error } = await supabase.rpc("admin_merge_products", { p_from: fromId, p_into: intoId });
  if (error) return { error: error.message };

  refresh();
  redirect(`/admin/tins/${intoId}`);
}

// Brands -----------------------------------------------------------------------------------------

export async function updateBrand(id: string, _prev: AdminFormState, form: FormData): Promise<AdminFormState> {
  const { supabase } = await requireAdmin();
  const name = String(form.get("name") ?? "").trim();
  const country = String(form.get("country") ?? "").trim() || null;
  if (!name) return { error: "A brand needs a name." };

  const { error } = await supabase.from("brands").update({ name, country }).eq("id", id);
  if (error) {
    if (error.code === "23505") return { error: "Another brand already has this name. Merge them instead." };
    return { error: error.message };
  }

  refresh();
  return { saved: true };
}

/**
 * Deletes a brand with no tins. Deleting a brand cascades its tins, so the database
 * (admin_delete_brand, which locks the brand and checks hidden tins too) refuses one with any.
 */
export async function deleteBrand(id: string): Promise<{ error?: string }> {
  const { supabase } = await requireAdmin();
  const { data: deleted, error } = await supabase.rpc("admin_delete_brand", { p_id: id });
  if (error) return { error: error.message };
  if (deleted !== true) {
    return { error: "This brand still has tins, so it can't be deleted. Merge it into another brand instead." };
  }

  refresh();
  redirect("/admin/brands");
}

/** Moves every tin from one brand to another, then deletes the first. */
export async function mergeBrands(fromId: string, intoId: string): Promise<{ error?: string }> {
  const { supabase } = await requireAdmin();
  if (!fromId || !intoId) return { error: "Pick a brand to merge into." };
  if (fromId === intoId) return { error: "A brand can't be merged into itself." };

  const { error } = await supabase.rpc("admin_merge_brands", { p_from: fromId, p_into: intoId });
  if (error) return { error: error.message };

  refresh();
  redirect(`/admin/brands/${intoId}`);
}

// Reports ----------------------------------------------------------------------------------------

/**
 * Removes the photo from a reported check-in. The storage objects go first: the storage policy
 * finds the photo through the check-in's photo_path, so clearing it first would orphan the files.
 */
export async function removeCheckinPhoto(checkinId: string): Promise<void> {
  const { supabase } = await requireAdmin();
  const { data } = await supabase.from("checkins").select("photo_path, thumb_path").eq("id", checkinId).maybeSingle();
  if (!data) return;

  const paths = photoPaths(data);
  if (paths.length) {
    const { error } = await supabase.storage.from(PHOTO_BUCKET).remove(paths);
    if (error) return;
  }
  await supabase.from("checkins").update({ photo_path: null, thumb_path: null }).eq("id", checkinId);
  refresh();
}

export async function removeCheckinNote(checkinId: string): Promise<void> {
  const { supabase } = await requireAdmin();
  await supabase.from("checkins").update({ note: null }).eq("id", checkinId);
  refresh();
}

/** Deletes a reported check-in, photo first (see removeCheckinPhoto). Its reports stay, without the check-in. */
export async function deleteReportedCheckin(checkinId: string): Promise<void> {
  const { supabase } = await requireAdmin();
  const { data } = await supabase.from("checkins").select("photo_path, thumb_path").eq("id", checkinId).maybeSingle();
  if (!data) return;

  const paths = photoPaths(data);
  if (paths.length) {
    const { error } = await supabase.storage.from(PHOTO_BUCKET).remove(paths);
    if (error) return;
  }
  await supabase.from("checkins").delete().eq("id", checkinId);
  refresh();
}

/** Clears a reported person's display name (the database allows it only for someone reported). */
export async function clearDisplayName(userId: string): Promise<void> {
  const { supabase } = await requireAdmin();
  await supabase.rpc("admin_clear_display_name", { p_user_id: userId });
  refresh();
}

export async function dismissReport(reportId: string): Promise<void> {
  const { supabase } = await requireAdmin();
  await supabase.from("reports").delete().eq("id", reportId);
  refresh();
}
