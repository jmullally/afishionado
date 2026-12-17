// SPEC server §12–§13: robots, sitemap, manifest, Open Graph image and next.config
import { afterEach, describe, expect, it, vi } from "vitest";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import manifest from "@/app/manifest";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("§12 metadata routes", () => {
  it("SRV-12.1 robots allows the site, disallows /auth/ and /setup, and points at the sitemap", () => {
    expect(robots()).toEqual({
      rules: { userAgent: "*", allow: "/", disallow: ["/auth/", "/setup"] },
      sitemap: "https://afishionado.app/sitemap.xml",
    });
  });

  it("SRV-12.2 the sitemap lists only the public pages", () => {
    const s = sitemap();
    expect(s.map((e) => e.url)).toEqual([
      "https://afishionado.app/",
      "https://afishionado.app/login",
      "https://afishionado.app/privacy",
      "https://afishionado.app/terms",
    ]);
    expect(s.map((e) => [e.changeFrequency, e.priority])).toEqual([["monthly", 1], ["yearly", 0.5], ["yearly", 0.2], ["yearly", 0.2]]);
  });

  it("SRV-12.3 the web app manifest makes a standalone app starting at / with the tin icons", () => {
    const m = manifest();
    expect(m).toMatchObject({
      name: "afishionado",
      short_name: "afishionado",
      description: "Log, rate and remember every tin of fish you try.",
      start_url: "/",
      display: "standalone",
      background_color: "#f6f1e7",
      theme_color: "#f6f1e7",
    });
    expect(m.icons).toEqual([
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ]);
  });

  it("SRV-12.4 the Open Graph image is a 1200×630 PNG with descriptive alt text", async () => {
    const og = await import("@/app/opengraph-image");
    expect(og.alt).toBe("afishionado: a tasting diary for tinned fish");
    expect(og.size).toEqual({ width: 1200, height: 630 });
    expect(og.contentType).toBe("image/png");
  });

  it("SRV-12.5 the Open Graph image still renders when Google Fonts cannot be reached", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("offline");
    });
    vi.stubGlobal("fetch", fetchMock);
    const og = await import("@/app/opengraph-image");
    const res = await og.default();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls.map((c: unknown[]) => c[0]))).toContain("fonts.googleapis.com");
    expect(res.headers.get("content-type")).toBe("image/png");
  });
});

describe("§13 next.config", () => {
  async function load() {
    vi.resetModules();
    return (await import("../../next.config")).default;
  }

  it("SRV-13.1 the build id is the first 12 characters of the deploy's commit", async () => {
    vi.stubEnv("VERCEL_GIT_COMMIT_SHA", "0123456789abcdef0123");
    expect((await load()).env).toEqual({ NEXT_PUBLIC_BUILD_ID: "0123456789ab" });
  });

  it("SRV-13.1 outside a Vercel deploy the build id is the build time in milliseconds", async () => {
    vi.stubEnv("VERCEL_GIT_COMMIT_SHA", undefined as unknown as string);
    delete process.env.VERCEL_GIT_COMMIT_SHA;
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-01-02T03:04:05Z"));
    expect((await load()).env).toEqual({ NEXT_PUBLIC_BUILD_ID: String(Date.parse("2026-01-02T03:04:05Z")) });
  });

  it("SRV-13.2 Cache Components and the React Compiler are on", async () => {
    const c = await load();
    expect(c.cacheComponents).toBe(true);
    expect(c.reactCompiler).toBe(true);
  });
});
