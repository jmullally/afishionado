/**
 * Replacement for "@/lib/supabase/server" (wired with
 * `vi.mock("@/lib/supabase/server", () => import("./helpers/server-mock"))`).
 * Tests install a fake client with `setClient(...)`; requireUser mirrors the real one:
 * no user -> redirect("/login").
 */
import { redirect } from "next/navigation";
import { fakeSupabase, type FakeClient, type FakeOptions } from "./fake-supabase";

let current: FakeClient = fakeSupabase({ user: null });

export function setClient(opts: FakeOptions): FakeClient {
  current = fakeSupabase(opts);
  return current;
}

export async function createClient() {
  return current;
}

export async function requireUser() {
  const user = (await current.auth.getUser()).data.user;
  if (!user) redirect("/login");
  return { supabase: current, user: user! };
}
