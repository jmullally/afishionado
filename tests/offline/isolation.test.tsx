// @vitest-environment jsdom
// SPEC offline §8 — another person signing in on the same phone
import "fake-indexeddb/auto";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearEverything, getMeta, getPending, getScans, getTins, queueCheckin, saveCatalog, saveScan } from "@/lib/offline/db";
import { fakeSupabase, type Query } from "./fakeSupabase";
import { meta, pending, tin } from "./fixtures";

const router = { refresh: vi.fn(), push: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("next/link", async () => ({ default: (await import("./mocks")).MockLink }));
let sb: ReturnType<typeof fakeSupabase>;
vi.mock("@/lib/supabase/client", () => ({ createClient: () => sb.client }));
const signOut = vi.fn(async () => {});
vi.mock("@/app/actions", () => ({ signOut: () => signOut() }));

const { OfflineSync } = await import("@/components/OfflineSync");
const { SignOutButton } = await import("@/components/SignOutButton");

const NOW = new Date("2026-12-16T12:00:00.000Z");

/** Server data as seen by whoever is signed in. */
const serverFor = (userId: string) => (q: Query) => {
  if (q.table === "products") return { data: [{ id: "t1", name: "Sardines", species: "sardine", brand: { name: "Ortiz" } }] };
  if (q.table === "checkins" && q.ops.some(([m]) => m === "select"))
    return { data: userId === "user-b" ? [{ product_id: "t1", rating: 2, tried_on: "2026-12-10" }] : [] };
  return { data: [] };
};

async function renderSettled(ui: React.ReactElement) {
  const view = render(ui);
  await act(async () => {
    await new Promise((r) => setTimeout(r, 30));
  });
  return view;
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
  signOut.mockClear();
  await clearEverything();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("OFF-8 per-user isolation", () => {
  it("OFF-8.1 signing out forgets the catalog and scans but keeps queued check-ins, after warning about them", async () => {
    await saveCatalog([tin()], meta());
    await saveScan({ code: "12345678", userId: "user-a", scannedAt: NOW.toISOString() });
    await queueCheckin(pending({ id: "x" }));
    await queueCheckin(pending({ id: "y" }));
    const confirm = vi.fn(() => false);
    vi.stubGlobal("confirm", confirm);
    render(<SignOutButton />);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    });
    await waitFor(() =>
      expect(confirm).toHaveBeenCalledWith(
        "2 check-ins haven't uploaded yet. It stays on this phone and uploads next time you sign in here. Sign out anyway?",
      ),
    );
    expect(signOut).not.toHaveBeenCalled();
    expect(await getMeta()).not.toBeNull();

    confirm.mockReturnValue(true);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    });
    await waitFor(() => expect(signOut).toHaveBeenCalled());
    expect(await getMeta()).toBeNull();
    expect(await getTins()).toEqual([]);
    expect(await getScans()).toEqual([]);
    expect(await getPending()).toHaveLength(2);
  });

  it("OFF-8.1 with nothing waiting, signing out doesn't ask; with one, the warning is singular", async () => {
    const confirm = vi.fn(() => true);
    vi.stubGlobal("confirm", confirm);
    const { unmount } = render(<SignOutButton />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    });
    await waitFor(() => expect(signOut).toHaveBeenCalled());
    expect(confirm).not.toHaveBeenCalled();
    unmount();

    await queueCheckin(pending());
    render(<SignOutButton />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    });
    await waitFor(() => expect(confirm).toHaveBeenCalledWith(expect.stringMatching(/^1 check-in hasn't uploaded yet\./)));
  });

  it("OFF-8.2 when someone else signs in, the saved catalog is replaced with theirs, history included", async () => {
    await saveCatalog([tin({ id: "t1", count: 5, lastRating: 5, lastTriedOn: "2026-12-01", wanted: true })], meta({ userId: "user-a", catalogAt: NOW.toISOString() }));
    sb = fakeSupabase({ sessionUserId: "user-b", query: serverFor("user-b") });
    await renderSettled(<OfflineSync />);
    await waitFor(async () => expect((await getMeta())?.userId).toBe("user-b"));
    expect(await getTins()).toEqual([
      expect.objectContaining({ id: "t1", count: 1, lastRating: 2, lastTriedOn: "2026-12-10", wanted: false }),
    ]);
  });

  it("OFF-8.4 a check-in queued by one person waits for them: it isn't uploaded for someone else, and goes up when they sign back in", async () => {
    await queueCheckin(pending({ id: "a1", userId: "user-a" }));
    sb = fakeSupabase({ sessionUserId: "user-b", query: serverFor("user-b") });
    let view = await renderSettled(<OfflineSync />);
    const inserted = () => sb.queries.filter((q) => q.table === "checkins" && q.ops.some(([m]) => m === "insert"));
    expect(inserted()).toEqual([]);
    expect(await getPending()).toHaveLength(1);
    view.unmount();

    sb = fakeSupabase({ sessionUserId: "user-a", query: serverFor("user-a") });
    view = await renderSettled(<OfflineSync />);
    await waitFor(() => expect(inserted()).toHaveLength(1));
    expect(await getPending()).toEqual([]);
  });
});
