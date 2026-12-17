// SPEC offline §6 — the service worker (public/sw.js), run in a fake ServiceWorkerGlobalScope
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { describe, expect, it, vi } from "vitest";

// For OFF-6.10: the proxy (sign-in gate) with a signed-out visitor.
vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({ auth: { getUser: async () => ({ data: { user: null } }) } }),
}));
vi.mock("@/lib/supabase/config", () => ({ isConfigured: true, SUPABASE_URL: "https://x.supabase.co", SUPABASE_KEY: "k" }));

const SOURCE = readFileSync(fileURLToPath(new URL("../../public/sw.js", import.meta.url)), "utf8");
const ORIGIN = "https://afishionado.app";

/** In-memory Cache Storage keyed by URL (search kept unless ignoreSearch). */
class FakeCache {
  entries = new Map<string, Response>();
  constructor(private fetchFn: (r: string) => Promise<Response>) {}
  private key(req: Request | string) {
    return new URL(typeof req === "string" ? req : req.url, ORIGIN).href;
  }
  async put(req: Request | string, res: Response) {
    this.entries.set(this.key(req), res);
  }
  async add(url: string) {
    const res = await this.fetchFn(url);
    if (!res.ok) throw new TypeError(`bad response for ${url}`);
    await this.put(url, res);
  }
  async match(req: Request | string, opts?: { ignoreSearch?: boolean }) {
    const k = this.key(req);
    if (this.entries.has(k)) return this.entries.get(k)!.clone();
    if (opts?.ignoreSearch) {
      const bare = k.split("?")[0];
      for (const [key, res] of this.entries) if (key.split("?")[0] === bare) return res.clone();
    }
    return undefined;
  }
}

function loadWorker({
  scriptUrl = `${ORIGIN}/sw.js?v=abc123`,
  fetchImpl,
  existingCaches = [] as string[],
}: {
  scriptUrl?: string;
  fetchImpl: (input: Request | string, init?: RequestInit) => Promise<Response>;
  existingCaches?: string[];
}) {
  const fetchMock = vi.fn(fetchImpl);
  const listeners: Record<string, (e: unknown) => void> = {};
  const stores = new Map<string, FakeCache>();
  for (const name of existingCaches) stores.set(name, new FakeCache((u) => fetchMock(u)));
  const caches = {
    open: async (name: string) => {
      if (!stores.has(name)) stores.set(name, new FakeCache((u) => fetchMock(u)));
      return stores.get(name)!;
    },
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
    match: async (req: Request | string, opts?: { ignoreSearch?: boolean }) => {
      for (const c of stores.values()) {
        const hit = await c.match(req, opts);
        if (hit) return hit;
      }
      return undefined;
    },
  };
  const self = {
    location: new URL(scriptUrl),
    addEventListener: (type: string, fn: (e: unknown) => void) => (listeners[type] = fn),
    skipWaiting: vi.fn(async () => {}),
    clients: { claim: vi.fn(async () => {}) },
  };
  // Like a real worker, Response.redirect resolves a relative URL against the worker's location.
  const SwResponse = class extends Response {
    static redirect(url: string | URL, status?: number) {
      return Response.redirect(new URL(url, self.location.href), status);
    }
  };
  const context = vm.createContext({ self, caches, fetch: fetchMock, Response: SwResponse, Request, URL, Set, Promise, Error });
  vm.runInContext(SOURCE, context);

  const extendable = () => {
    let wait: Promise<unknown> = Promise.resolve();
    return { waitUntil: (p: Promise<unknown>) => (wait = p), done: () => wait };
  };
  return {
    self,
    stores,
    fetchMock,
    async install() {
      const e = extendable();
      listeners.install(e);
      await e.done();
    },
    async activate() {
      const e = extendable();
      listeners.activate(e);
      await e.done();
    },
    /** Dispatches a fetch event; returns the response promise, or undefined if the worker let it through. */
    fetch(url: string, init: { method?: string; mode?: string } = {}) {
      let responded: Promise<Response> | undefined;
      const request = { url: new URL(url, ORIGIN).href, method: init.method ?? "GET", mode: init.mode ?? "no-cors" };
      listeners.fetch({ request, respondWith: (p: Promise<Response>) => (responded = p) });
      return responded;
    },
  };
}

const OFFLINE_HTML = `<!doctype html><html><head>
<script src="/_next/static/chunks/main-aaa.js" async></script>
<link rel="stylesheet" href="/_next/static/css/app-bbb.css">
<style>@font-face{src:url(/_next/static/media/font-ccc.woff2)}</style>
</head><body><script>self.__next_f.push([1,"0:[\\"/_next/static/chunks/page-ddd.js\\"]"])</script></body></html>`;

const ok = (body = "x") => new Response(body, { status: 200 });

describe("OFF-6 service worker", () => {
  it("OFF-6.1 names its caches after the ?v= deploy id, or 'dev' without one", async () => {
    for (const [url, v] of [
      [`${ORIGIN}/sw.js?v=abc123`, "abc123"],
      [`${ORIGIN}/sw.js`, "dev"],
    ]) {
      const sw = loadWorker({ scriptUrl: url, fetchImpl: async () => ok(OFFLINE_HTML) });
      await sw.install();
      expect([...sw.stores.keys()].sort()).toEqual([`assets-${v}`, `shell-${v}`]);
    }
  });

  it("OFF-6.2 install saves /offline (fetched with no-store) plus every build file it references, the scanner wasm and the icon", async () => {
    const sw = loadWorker({ fetchImpl: async (u) => ok(String(u) === "/offline" ? OFFLINE_HTML : "asset") });
    await sw.install();
    expect(sw.fetchMock.mock.calls[0]).toEqual(["/offline", { cache: "no-store" }]);
    const shell = sw.stores.get("shell-abc123")!;
    expect(await (await shell.match("/offline"))!.text()).toBe(OFFLINE_HTML);
    const assets = [...sw.stores.get("assets-abc123")!.entries.keys()].map((k) => k.replace(ORIGIN, "")).sort();
    expect(assets).toEqual(
      [
        "/_next/static/chunks/main-aaa.js",
        "/_next/static/css/app-bbb.css",
        "/_next/static/media/font-ccc.woff2",
        "/_next/static/chunks/page-ddd.js",
        "/zxing/zxing_reader.wasm",
        "/icons/icon-192.png",
      ].sort(),
    );
    expect(sw.self.skipWaiting).toHaveBeenCalled();
  });

  it("OFF-6.3 install fails if /offline can't be fetched; a missing build file doesn't fail it", async () => {
    const bad = loadWorker({ fetchImpl: async () => new Response("", { status: 500 }) });
    await expect(bad.install()).rejects.toThrow("Couldn't fetch /offline");
    expect(bad.self.skipWaiting).not.toHaveBeenCalled();

    const partial = loadWorker({
      fetchImpl: async (u) =>
        String(u) === "/offline" ? ok(OFFLINE_HTML) : String(u).includes("zxing") ? new Response("", { status: 404 }) : ok(),
    });
    await partial.install();
    expect(partial.self.skipWaiting).toHaveBeenCalled();
    expect([...partial.stores.get("assets-abc123")!.entries.keys()].some((k) => k.includes("zxing"))).toBe(false);
  });

  it("OFF-6.4 activate deletes caches from other deploys and takes control of open pages", async () => {
    const sw = loadWorker({ fetchImpl: async () => ok(OFFLINE_HTML), existingCaches: ["shell-old", "assets-old", "other"] });
    await sw.install();
    await sw.activate();
    expect([...sw.stores.keys()].sort()).toEqual(["assets-abc123", "shell-abc123"]);
    expect(sw.self.clients.claim).toHaveBeenCalled();
  });

  it("OFF-6.5 non-GET requests, other sites, and ordinary same-site requests are left alone", () => {
    const sw = loadWorker({ fetchImpl: async () => ok() });
    expect(sw.fetch("/api/thing", { method: "POST", mode: "navigate" })).toBeUndefined();
    expect(sw.fetch("https://example.supabase.co/rest/v1/products", { mode: "cors" })).toBeUndefined();
    expect(sw.fetch("https://other.example/_next/static/x.js")).toBeUndefined();
    expect(sw.fetch("/robots.txt?ping=1")).toBeUndefined();
    expect(sw.fetch("/photos/1.jpg")).toBeUndefined();
  });

  it("OFF-6.6 pages come from the network when it answers", async () => {
    const sw = loadWorker({ fetchImpl: async () => ok("live page") });
    await sw.install();
    const res = await sw.fetch("/tins/1", { mode: "navigate" })!;
    expect(await res.text()).toBe("live page");
  });

  it("OFF-6.7 with no connection, /offline opens the saved copy and any other page redirects (302) to /offline", async () => {
    let online = true;
    const sw = loadWorker({
      fetchImpl: async () => {
        if (!online) throw new TypeError("Failed to fetch");
        return ok(OFFLINE_HTML);
      },
    });
    await sw.install();
    online = false;
    const self = await sw.fetch("/offline?queued=1", { mode: "navigate" })!;
    expect(self.status).toBe(200);
    expect(await self.text()).toBe(OFFLINE_HTML);
    const other = await sw.fetch("/tins/1", { mode: "navigate" })!;
    expect(other.status).toBe(302);
    expect(other.headers.get("location")).toBe(`${ORIGIN}/offline`);
  });

  it("OFF-6.8 with no connection and nothing saved, navigation fails with a network error", async () => {
    const sw = loadWorker({ fetchImpl: async () => Promise.reject(new TypeError("Failed to fetch")) });
    const res = await sw.fetch("/", { mode: "navigate" })!;
    expect(res.type).toBe("error");
  });

  it("OFF-6.9 build files, scanner files and icons are served cache-first; misses are fetched and saved only if OK", async () => {
    const sw = loadWorker({
      fetchImpl: async (u) => {
        const url = typeof u === "string" ? u : u.url;
        if (url === "/offline") return ok(OFFLINE_HTML);
        if (url.includes("missing")) return new Response("", { status: 404 });
        return ok(`net:${url}`);
      },
    });
    await sw.install();
    sw.fetchMock.mockClear();

    const cached = await sw.fetch("/_next/static/chunks/main-aaa.js")!;
    expect(await cached.text()).toBe("net:/_next/static/chunks/main-aaa.js"); // the copy saved at install
    expect(sw.fetchMock).not.toHaveBeenCalled();

    const fresh = await sw.fetch("/icons/apple-touch.png")!;
    expect(await fresh.text()).toBe(`net:${ORIGIN}/icons/apple-touch.png`);
    await vi.waitFor(async () => expect(await sw.stores.get("assets-abc123")!.match("/icons/apple-touch.png")).toBeDefined());

    const missing = await sw.fetch("/zxing/missing.wasm")!;
    expect(missing.status).toBe(404);
    expect(await sw.stores.get("assets-abc123")!.match("/zxing/missing.wasm")).toBeUndefined();
  });
});

describe("OFF-6 reaching the worker and the offline page", () => {
  it("OFF-6.10 /sw.js, /robots.txt, build files, /zxing/ and /icons/ skip the sign-in gate; /offline is a public page", async () => {
    const { config, proxy } = await import("@/proxy");
    const gate = new RegExp(`^${config.matcher[0]}$`);
    for (const path of ["/sw.js", "/robots.txt", "/_next/static/chunks/a.js", "/zxing/zxing_reader.wasm", "/icons/icon-192.png"]) {
      expect(gate.test(path), path).toBe(false);
    }
    expect(gate.test("/offline")).toBe(true);
    const { NextRequest } = await import("next/server");
    const offline = await proxy(new NextRequest(`${ORIGIN}/offline`));
    expect(offline.headers.get("location")).toBeNull();
    const diary = await proxy(new NextRequest(`${ORIGIN}/tins/1`));
    expect(diary.headers.get("location")).toBe(`${ORIGIN}/login?next=%2Ftins%2F1`);
  });
});
