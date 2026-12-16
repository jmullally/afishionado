// SPEC domain §12 (site and Supabase configuration)
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

async function loadConfig(url: string | undefined, key: string | undefined) {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", url);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", key);
  return import("@/lib/supabase/config");
}

describe("§12 configuration", () => {
  it("DOM-12.1 the public contact address is hello@afishionado.app", async () => {
    const { CONTACT_EMAIL } = await import("@/lib/site");
    expect(CONTACT_EMAIL).toBe("hello@afishionado.app");
  });

  it("DOM-12.2 Supabase URL and key come from the public env vars and the app counts as configured only with both", async () => {
    const both = await loadConfig("https://x.supabase.co", "anon");
    expect(both).toMatchObject({ SUPABASE_URL: "https://x.supabase.co", SUPABASE_KEY: "anon", isConfigured: true });
    expect((await loadConfig("https://x.supabase.co", undefined)).isConfigured).toBe(false);
    expect((await loadConfig(undefined, "anon")).isConfigured).toBe(false);
    const none = await loadConfig(undefined, undefined);
    expect(none).toMatchObject({ SUPABASE_URL: "", SUPABASE_KEY: "", isConfigured: false });
  });

  it("DOM-12.3 check-in photos live in the 'checkin-photos' storage bucket", async () => {
    const { PHOTO_BUCKET } = await import("@/lib/supabase/config");
    expect(PHOTO_BUCKET).toBe("checkin-photos");
  });
});
