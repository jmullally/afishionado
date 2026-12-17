// SPEC server §10–§11: email-link landing routes /auth/callback and /auth/confirm
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { reset } from "./mocks";
import type { FakeSupabase } from "./fakeSupabase";

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT;${url}`);
  },
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [], set: () => {} }) }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), connection: async () => {} }));
vi.mock("@supabase/ssr", async () => {
  const { state } = await import("./mocks");
  return { createServerClient: () => state.fake.client };
});

const callback = await import("@/app/auth/callback/route");
const confirm = await import("@/app/auth/confirm/route");

const ORIGIN = "https://afishionado.app";
const get = async (route: { GET(r: NextRequest): Promise<Response> }, path: string, params: Record<string, string>) => {
  const url = new URL(`${ORIGIN}${path}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = await route.GET(new NextRequest(url));
  expect(res.status).toBe(307);
  return res.headers.get("location")!;
};

/** next values that must never take the user off the site. */
const HOSTILE = ["//evil.com", "https://evil.com/", "evil.com", "javascript:alert(1)", "/\\evil.com", "/\t/evil.com"];

let fake: FakeSupabase;
beforeEach(() => {
  fake = reset();
});

describe("§10 /auth/callback", () => {
  it("SRV-10.1 exchanges the code for a session and continues to a same-site next path", async () => {
    expect(await get(callback, "/auth/callback", { code: "abc", next: "/reset-password" })).toBe(`${ORIGIN}/reset-password`);
    expect(fake.authCalls).toEqual(["exchangeCodeForSession:abc"]);
  });

  it("SRV-10.1 goes home when there is no next path", async () => {
    expect(await get(callback, "/auth/callback", { code: "abc" })).toBe(`${ORIGIN}/`);
  });

  it("SRV-10.2 a code that cannot be exchanged on a reset link sends the user to /login?error=link", async () => {
    fake.authError = { message: "invalid flow state" };
    expect(await get(callback, "/auth/callback", { code: "abc", next: "/reset-password" })).toBe(`${ORIGIN}/login?error=link`);
  });

  it("SRV-10.2 a failed exchange without next (sign-up confirmation) still goes home", async () => {
    fake.authError = { message: "invalid flow state" };
    expect(await get(callback, "/auth/callback", { code: "abc" })).toBe(`${ORIGIN}/`);
  });

  it("SRV-10.3 without a code nothing is exchanged and the user is forwarded", async () => {
    expect(await get(callback, "/auth/callback", { next: "/me" })).toBe(`${ORIGIN}/me`);
    expect(fake.authCalls).toEqual([]);
  });

  it("SRV-10.4 refuses protocol-relative and absolute next values", async () => {
    for (const next of ["//evil.com", "https://evil.com/", "evil.com", "javascript:alert(1)"]) {
      expect(await get(callback, "/auth/callback", { code: "abc", next })).toBe(`${ORIGIN}/`);
    }
  });

  it("SRV-10.4 never redirects off-site, whatever next holds (/\\host, tab tricks)", async () => {
    for (const next of HOSTILE) {
      expect(new URL(await get(callback, "/auth/callback", { code: "abc", next })).origin).toBe(ORIGIN);
    }
  });
});

describe("§11 /auth/confirm", () => {
  it("SRV-11.1 verifies the token hash and continues to a same-site next path, or home", async () => {
    expect(await get(confirm, "/auth/confirm", { token_hash: "th", type: "recovery", next: "/reset-password" })).toBe(
      `${ORIGIN}/reset-password`,
    );
    expect(fake.authCalls).toEqual([`verifyOtp:${JSON.stringify({ token_hash: "th", type: "recovery" })}`]);
    expect(await get(confirm, "/auth/confirm", { token_hash: "th", type: "email" })).toBe(`${ORIGIN}/`);
  });

  it("SRV-11.2 a failed verification or a missing token or type sends the user to /login?error=link", async () => {
    fake.authError = { message: "expired" };
    expect(await get(confirm, "/auth/confirm", { token_hash: "th", type: "recovery", next: "/reset-password" })).toBe(
      `${ORIGIN}/login?error=link`,
    );
    fake = reset();
    expect(await get(confirm, "/auth/confirm", { type: "recovery" })).toBe(`${ORIGIN}/login?error=link`);
    expect(await get(confirm, "/auth/confirm", { token_hash: "th" })).toBe(`${ORIGIN}/login?error=link`);
    expect(fake.authCalls).toEqual([]);
  });

  it("SRV-11.3 refuses protocol-relative and absolute next values", async () => {
    for (const next of ["//evil.com", "https://evil.com/", "evil.com", "javascript:alert(1)"]) {
      expect(await get(confirm, "/auth/confirm", { token_hash: "th", type: "recovery", next })).toBe(`${ORIGIN}/`);
    }
  });

  it("SRV-11.3 never redirects off-site, whatever next holds (/\\host, tab tricks)", async () => {
    for (const next of HOSTILE) {
      expect(new URL(await get(confirm, "/auth/confirm", { token_hash: "th", type: "recovery", next })).origin).toBe(ORIGIN);
    }
  });
});
