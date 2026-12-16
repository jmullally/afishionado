// SPEC server §1: Supabase clients in src/lib/supabase/server.ts and client.ts
import { beforeEach, describe, expect, it, vi } from "vitest";
import { redirectOf, reset, state } from "./mocks";

const order: string[] = [];
vi.hoisted(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://proj.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key";
});
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT;${url}`);
  },
}));
vi.mock("next/headers", async () => {
  const { state } = await import("./mocks");
  return {
    cookies: async () => {
      order.push("cookies");
      return {
        getAll: () => [{ name: "sb-token", value: "abc" }],
        set: (...a: unknown[]) => {
          if (a[0] === "throw") throw new Error("Cookies can only be modified in a Server Action or Route Handler");
          state.cookieSets.push(a);
        },
      };
    },
  };
});
vi.mock("next/server", async (orig) => ({
  ...(await orig<typeof import("next/server")>()),
  connection: async () => {
    order.push("connection");
  },
}));
const ssrArgs: unknown[][] = [];
vi.mock("@supabase/ssr", async () => {
  const { state } = await import("./mocks");
  return {
    createServerClient: (url: string, key: string, opts: never) => {
      ssrArgs.push([url, key]);
      state.ssrOptions = opts;
      return state.fake.client;
    },
    createBrowserClient: (url: string, key: string) => ({ browser: true, url, key }),
  };
});

const server = await import("@/lib/supabase/server");
const browser = await import("@/lib/supabase/client");

beforeEach(() => {
  reset();
  order.length = 0;
  ssrArgs.length = 0;
});

describe("§1 Supabase clients", () => {
  it("SRV-1.1 marks the request dynamic (connection) before reading cookies", async () => {
    await server.createClient();
    expect(order).toEqual(["connection", "cookies"]);
  });

  it("SRV-1.2 builds the server client from the public URL and key with the request's cookies", async () => {
    const client = await server.createClient();
    expect(client).toBe(state.fake.client);
    expect(ssrArgs).toEqual([["https://proj.supabase.co", "anon-key"]]);
    expect(state.ssrOptions!.cookies.getAll()).toEqual([{ name: "sb-token", value: "abc" }]);
    state.ssrOptions!.cookies.setAll([
      { name: "a", value: "1", options: { path: "/" } },
      { name: "b", value: "2", options: {} },
    ]);
    expect(state.cookieSets).toEqual([["a", "1", { path: "/" }], ["b", "2", {}]]);
  });

  it("SRV-1.3 ignores cookie writes that fail (rendering a Server Component)", async () => {
    await server.createClient();
    expect(() => state.ssrOptions!.cookies.setAll([{ name: "throw", value: "x", options: {} }])).not.toThrow();
  });

  it("SRV-1.4 requireUser returns the client and the signed-in user", async () => {
    const r = await server.requireUser();
    expect(r).toEqual({ supabase: state.fake.client, user: { id: "user-1" } });
  });

  it("SRV-1.5 requireUser redirects to /login when signed out", async () => {
    reset(null);
    expect(await redirectOf(server.requireUser())).toBe("/login");
  });

  it("SRV-1.6 the browser client uses the same public URL and key", () => {
    expect(browser.createClient()).toEqual({ browser: true, url: "https://proj.supabase.co", key: "anon-key" });
  });
});
