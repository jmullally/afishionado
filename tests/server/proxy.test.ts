// SPEC server §9: the sign-in gate in src/proxy.ts
import { NextRequest, type NextResponse } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type CookieOpts = { cookies: { getAll(): { name: string; value: string }[]; setAll(c: { name: string; value: string; options?: object }[]): void } };
const h = vi.hoisted(() => ({
  user: null as { id: string } | null,
  throws: false,
  refresh: null as { name: string; value: string; options?: object }[] | null,
  seenCookies: null as { name: string; value: string }[] | null,
  created: 0,
}));
vi.mock("@supabase/ssr", () => ({
  createServerClient: (_u: string, _k: string, opts: CookieOpts) => {
    h.created++;
    return {
      auth: {
        getUser: async () => {
          if (h.throws) throw new Error("fetch failed");
          h.seenCookies = opts.cookies.getAll();
          if (h.refresh) opts.cookies.setAll(h.refresh);
          return { data: { user: h.user } };
        },
      },
    };
  },
}));

const ORIGIN = "https://afishionado.app";
async function loadProxy(configured = true) {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", configured ? "https://proj.supabase.co" : "");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", configured ? "anon" : "");
  return import("@/proxy");
}
const req = (path: string, cookie?: string) =>
  new NextRequest(`${ORIGIN}${path}`, cookie ? { headers: { cookie } } : undefined);
const location = (r: NextResponse) => r.headers.get("location");
const isNext = (r: NextResponse) => r.headers.get("x-middleware-next") === "1" && !location(r);
const rewrite = (r: NextResponse) => r.headers.get("x-middleware-rewrite");

let proxy: (r: NextRequest) => Promise<NextResponse>;
beforeEach(async () => {
  h.user = null;
  h.throws = false;
  h.refresh = null;
  h.seenCookies = null;
  h.created = 0;
  proxy = (await loadProxy()).proxy;
});
afterEach(() => {
  vi.unstubAllEnvs();
});

const PUBLIC = ["/login", "/setup", "/auth", "/welcome", "/privacy", "/terms", "/offline"];

describe("§9 proxy", () => {
  it("SRV-9.1 without Supabase settings, only /setup is served; everything else goes to /setup", async () => {
    const p = (await loadProxy(false)).proxy;
    expect(isNext(await p(req("/setup")))).toBe(true);
    for (const path of ["/", "/login", "/tins/1", "/setup/x"]) expect(location(await p(req(path)))).toBe(`${ORIGIN}/setup`);
    expect(h.created).toBe(0);
  });

  it("SRV-9.2 public paths (and anything under them) are open to signed-out visitors", async () => {
    for (const p of PUBLIC) {
      expect(isNext(await proxy(req(p))), p).toBe(true);
      expect(isNext(await proxy(req(`${p}/deeper`))), `${p}/deeper`).toBe(true);
    }
    expect(isNext(await proxy(req("/auth/callback?code=x")))).toBe(true);
  });

  it("SRV-9.2 a path that only starts with a public name is not public", async () => {
    for (const p of ["/loginx", "/authors", "/terms-of-sale", "/welcomeback"]) {
      expect(location(await proxy(req(p)))).toBe(`${ORIGIN}/login?next=${encodeURIComponent(p)}`);
    }
  });

  it("SRV-9.3 a signed-out visitor to / sees the landing page at the same URL", async () => {
    const r = await proxy(req("/"));
    expect(rewrite(r)).toBe(`${ORIGIN}/welcome`);
    expect(location(r)).toBeNull();
  });

  it("SRV-9.4 a signed-out visitor to a private page is sent to /login with ?next= set to the path", async () => {
    expect(location(await proxy(req("/u/abc-123")))).toBe(`${ORIGIN}/login?next=%2Fu%2Fabc-123`);
    expect(location(await proxy(req("/tins/p1?tab=x")))).toBe(`${ORIGIN}/login?next=%2Ftins%2Fp1`);
  });

  it("SRV-9.5 a signed-in user opening /login or /welcome is sent home", async () => {
    h.user = { id: "u1" };
    expect(location(await proxy(req("/login")))).toBe(`${ORIGIN}/`);
    expect(location(await proxy(req("/welcome")))).toBe(`${ORIGIN}/`);
  });

  it("SRV-9.6 a signed-in user reaches every other page, including / and other public pages", async () => {
    h.user = { id: "u1" };
    for (const p of ["/", "/tins/p1", "/me", "/privacy", "/auth/callback", "/login/extra"]) expect(isNext(await proxy(req(p))), p).toBe(true);
  });

  it("SRV-9.7 when Supabase cannot be reached the visitor is treated as signed out", async () => {
    h.throws = true;
    expect(location(await proxy(req("/me")))).toBe(`${ORIGIN}/login?next=%2Fme`);
    expect(isNext(await proxy(req("/login")))).toBe(true);
  });

  it("SRV-9.8 the request's cookies are read, and refreshed session cookies reach the response on every outcome", async () => {
    h.refresh = [{ name: "sb-auth", value: "fresh", options: { path: "/", httpOnly: true } }];
    const pass = await proxy(req("/privacy", "sb-auth=stale"));
    expect(h.seenCookies).toEqual([{ name: "sb-auth", value: "stale" }]);
    expect(pass.cookies.get("sb-auth")?.value).toBe("fresh");
    // ...and onto the forwarded request, so pages rendered in this request see the fresh session.
    expect(pass.headers.get("x-middleware-request-cookie")).toContain("sb-auth=fresh");

    expect((await proxy(req("/"))).cookies.get("sb-auth")?.value).toBe("fresh");
    expect((await proxy(req("/me"))).cookies.get("sb-auth")?.value).toBe("fresh");
    h.user = { id: "u1" };
    expect((await proxy(req("/login"))).cookies.get("sb-auth")?.value).toBe("fresh");
  });

  it("SRV-9.9 the ?next= target is always a same-site path, even for odd paths", async () => {
    for (const p of ["//evil.com", "/%2F%2Fevil.com", "/\\evil.com"]) {
      const loc = new URL(location(await proxy(req(p)))!);
      expect(loc.origin).toBe(ORIGIN);
      expect(loc.pathname).toBe("/login");
      const next = loc.searchParams.get("next")!;
      expect(next.startsWith("/")).toBe(true);
    }
  });
});

describe("§9.10 matcher", () => {
  it("SRV-9.10 runs on app pages but skips static files, icons, scanner assets and metadata routes", async () => {
    const { config } = await loadProxy();
    expect(config.matcher).toHaveLength(1);
    const re = new RegExp(`^${config.matcher[0]}$`);
    for (const p of ["/", "/login", "/tins/p1", "/u/abc", "/auth/callback", "/api/x", "/photos.json"]) expect(re.test(p), p).toBe(true);
    for (const p of [
      "/_next/static/chunk.js", "/_next/image", "/favicon.ico", "/manifest.webmanifest", "/robots.txt", "/sitemap.xml",
      "/sw.js", "/opengraph-image", "/icons/icon-192.png", "/zxing/reader.wasm", "/a/b.svg", "/x.png", "/x.jpg", "/x.jpeg", "/x.webp",
    ])
      expect(re.test(p), p).toBe(false);
  });
});
