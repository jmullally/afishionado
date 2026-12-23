// @vitest-environment jsdom
// SPEC offline §5 (background sync in the signed-in app) and §8 (per-user isolation, banner)
import "fake-indexeddb/auto";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearEverything, getPending, getScans, queueCheckin, saveCatalog, saveScan, announceChange } from "@/lib/offline/db";
import { fakeSupabase, type FakeOptions, type Query } from "./fakeSupabase";
import { meta, pending, tin } from "./fixtures";

const router = { refresh: vi.fn(), push: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("next/link", async () => ({ default: (await import("./mocks")).MockLink }));

let sb: ReturnType<typeof fakeSupabase>;
vi.mock("@/lib/supabase/client", () => ({ createClient: () => sb.client }));

const { OfflineSync, registerServiceWorker } = await import("@/components/OfflineSync");

const NOW = new Date("2026-12-16T12:00:00.000Z");
const minutesAgo = (m: number) => new Date(NOW.getTime() - m * 60_000).toISOString();

/** A server with one product, so a catalog refresh saves something. */
const server = (over: FakeOptions = {}): FakeOptions => ({
  query: (q: Query) => (q.table === "products" ? { data: [{ id: "p1", name: "P", species: "sardine", brand: { name: "B" } }] } : { data: [] }),
  ...over,
});
const productQueries = () => sb.queries.filter((q) => q.table === "products").length;
const inserts = () => sb.queries.filter((q) => q.table === "checkins" && q.ops.some(([m]) => m === "insert")).length;

let onLine = true;
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  onLine = true;
  vi.spyOn(navigator, "onLine", "get").mockImplementation(() => onLine);
  router.refresh.mockReset();
  sb = fakeSupabase(server());
  await clearEverything();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

/** Renders and waits for the first sync to settle. */
async function renderSync() {
  const view = render(<OfflineSync />);
  await act(async () => {
    await new Promise((r) => setTimeout(r, 30));
  });
  return view;
}

describe("OFF-5 keeping the phone in sync from the signed-in app", () => {
  it("OFF-5.1 registers /sw.js?v=<build id> only in production builds on browsers with service workers", async () => {
    const register = vi.fn(() => Promise.reject(new Error("blocked")));
    Object.defineProperty(navigator, "serviceWorker", { value: { register }, configurable: true });
    vi.stubEnv("NEXT_PUBLIC_BUILD_ID", "build42");

    vi.stubEnv("NODE_ENV", "development");
    registerServiceWorker();
    expect(register).not.toHaveBeenCalled();

    vi.stubEnv("NODE_ENV", "production");
    expect(() => registerServiceWorker()).not.toThrow(); // a refused registration is ignored
    expect(register).toHaveBeenCalledWith("/sw.js?v=build42");

    delete (navigator as { serviceWorker?: unknown }).serviceWorker;
    register.mockClear();
    registerServiceWorker();
    expect(register).not.toHaveBeenCalled();
  });

  it("OFF-5.2 on opening, uploads the signed-in user's queued check-ins and refreshes the page and catalog", async () => {
    await saveCatalog([tin()], meta({ catalogAt: minutesAgo(1) }));
    await queueCheckin(pending({ id: "q1" }));
    await renderSync();
    await waitFor(() => expect(router.refresh).toHaveBeenCalled());
    expect(inserts()).toBe(1);
    expect(await getPending()).toEqual([]);
    await waitFor(() => expect(productQueries()).toBe(1)); // refreshed even though the catalog was fresh
  });

  it("OFF-5.3 refreshes the catalog when none is saved, it belongs to someone else, or it is over 15 minutes old", async () => {
    await renderSync();
    expect(productQueries()).toBe(1);

    for (const [m, expected] of [
      [meta({ catalogAt: minutesAgo(10) }), 0],
      [meta({ catalogAt: minutesAgo(16) }), 1],
      [meta({ userId: "user-b", catalogAt: minutesAgo(1) }), 1],
    ] as const) {
      await saveCatalog([tin()], m);
      sb = fakeSupabase(server());
      const { unmount } = await renderSync();
      expect(productQueries()).toBe(expected);
      expect(router.refresh).not.toHaveBeenCalled();
      unmount();
    }
  });

  it("OFF-5.4 does nothing when the device is offline or nobody is signed in", async () => {
    await queueCheckin(pending());
    onLine = false;
    let view = await renderSync();
    expect(sb.queries).toEqual([]);
    view.unmount();

    onLine = true;
    sb = fakeSupabase(server({ sessionUserId: null }));
    view = await renderSync();
    expect(sb.queries).toEqual([]);
    expect(await getPending()).toHaveLength(1);
  });

  it("OFF-5.5 syncs again when the connection comes back and when the app comes to the foreground", async () => {
    await saveCatalog([tin()], meta({ catalogAt: minutesAgo(1) }));
    onLine = false;
    await renderSync();
    await queueCheckin(pending({ id: "later" }));
    onLine = true;
    await act(async () => {
      window.dispatchEvent(new Event("online"));
    });
    await waitFor(() => expect(inserts()).toBe(1));
    // Let that upload finish (it refreshes the page once it has) before queueing another: a sync
    // asked for mid-upload joins the run in progress, which has already read the queue.
    await waitFor(() => expect(router.refresh).toHaveBeenCalled());

    await queueCheckin(pending({ id: "even-later" }));
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await waitFor(() => expect(inserts()).toBe(2));
  });

  it("OFF-5.6 says how many check-ins are waiting and links to /offline; shows nothing when none are", async () => {
    onLine = false;
    const { container, unmount } = await renderSync();
    expect(container).toBeEmptyDOMElement();
    unmount();

    await queueCheckin(pending({ id: "a" }));
    let view = await renderSync();
    const link = screen.getByText("1 check-in is saved on this phone, waiting to upload.").closest("a");
    expect(link).toHaveAttribute("href", "/offline");
    view.unmount();

    await queueCheckin(pending({ id: "b" }));
    view = await renderSync();
    expect(screen.getByText("2 check-ins are saved on this phone, waiting to upload.")).toBeInTheDocument();
  });

  it("OFF-5.7 offers to look up barcodes scanned offline; following the link forgets the scan", async () => {
    onLine = false;
    await saveCatalog([tin()], meta());
    await saveScan({ code: "12345678", userId: "user-a", scannedAt: minutesAgo(5) });
    await renderSync();
    const link = screen.getByText("12345678").closest("a")!;
    expect(link).toHaveAttribute("href", "/scan/12345678?for=checkin");
    expect(link).toHaveTextContent("You scanned 12345678 offline. Look it up now.");
    fireEvent.click(link);
    await waitFor(async () => expect(await getScans()).toEqual([]));
  });

  it("OFF-5.8 the banner updates when the offline queue changes", async () => {
    onLine = false;
    await renderSync();
    expect(screen.queryByText(/waiting to upload/)).toBeNull();
    await queueCheckin(pending());
    await act(async () => {
      announceChange();
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(screen.getByText("1 check-in is saved on this phone, waiting to upload.")).toBeInTheDocument();
  });
});

describe("OFF-8 another person on the same phone (banner)", () => {
  it("OFF-8.3 barcodes scanned by someone else are not offered", async () => {
    onLine = false;
    await saveCatalog([tin()], meta({ userId: "user-b" }));
    await saveScan({ code: "12345678", userId: "user-a", scannedAt: minutesAgo(5) });
    const { container } = await renderSync();
    expect(container).toBeEmptyDOMElement();
  });

  it("OFF-8.5 the waiting banner counts only the current user's check-ins", async () => {
    onLine = false;
    await saveCatalog([tin()], meta({ userId: "user-b" }));
    await queueCheckin(pending({ userId: "user-a" }));
    const { container } = await renderSync();
    expect(container).toBeEmptyDOMElement();
  });
});
