// SPEC server §14: the admin gate in src/lib/admin.ts
import { beforeEach, describe, expect, it, vi } from "vitest";
import { redirectOf, reset } from "./mocks";
import type { FakeSupabase } from "./fakeSupabase";

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT;${url}`);
  },
  notFound: () => {
    throw new Error("NEXT_HTTP_ERROR_FALLBACK;404");
  },
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [], set: () => {} }) }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), connection: async () => {} }));
vi.mock("@supabase/ssr", async () => {
  const { state } = await import("./mocks");
  return { createServerClient: () => state.fake.client };
});

const { isAdmin, requireAdmin } = await import("@/lib/admin");

let fake: FakeSupabase;
beforeEach(() => {
  fake = reset();
});

const asAdmin = (yes: boolean) => (c: { target: string }) => (c.target === "is_admin" ? { data: yes } : undefined);
const client = () => fake.client as never;

describe("§14 isAdmin", () => {
  it("SRV-14.1 asks the database with the RPC is_admin and returns its answer", async () => {
    fake.respond = asAdmin(true);
    expect(await isAdmin(client())).toBe(true);
    expect(fake.chains).toEqual([{ kind: "rpc", target: "is_admin", args: [], steps: [] }]);

    fake = reset();
    fake.respond = asAdmin(false);
    expect(await isAdmin(client())).toBe(false);
  });

  it("SRV-14.1 is false when the RPC fails or returns anything but true", async () => {
    fake.respond = () => ({ data: true, error: { message: "boom" } });
    expect(await isAdmin(client())).toBe(false);
    for (const data of [null, "true", 1]) {
      fake = reset();
      fake.respond = () => ({ data });
      expect(await isAdmin(client())).toBe(false);
    }
  });
});

describe("§14 requireAdmin", () => {
  it("SRV-14.2 returns the client and user for an admin", async () => {
    fake.respond = asAdmin(true);
    const { supabase, user } = await requireAdmin();
    expect(supabase).toBe(fake.client);
    expect(user).toEqual({ id: "user-1" });
  });

  it("SRV-14.2 throws Next's not-found error for a signed-in non-admin", async () => {
    fake.respond = asAdmin(false);
    await expect(requireAdmin()).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
  });

  it("SRV-14.2 redirects a signed-out visitor to /login without asking whether they are an admin", async () => {
    fake = reset(null);
    expect(await redirectOf(requireAdmin())).toBe("/login");
    expect(fake.chains).toEqual([]);
  });
});
