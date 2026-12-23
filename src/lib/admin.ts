import type { SupabaseClient } from "@supabase/supabase-js";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";

/** Whether the signed-in user is listed in public.admins. False on any error. */
export async function isAdmin(supabase: SupabaseClient): Promise<boolean> {
  const { data, error } = await supabase.rpc("is_admin");
  return !error && data === true;
}

/**
 * Supabase client plus the signed-in user, for admin pages and actions. Signed-out visitors go to
 * /login; anyone who is not an admin gets a 404, so the admin area doesn't reveal it exists.
 */
export async function requireAdmin() {
  const { supabase, user } = await requireUser();
  if (!(await isAdmin(supabase))) notFound();
  return { supabase, user };
}
