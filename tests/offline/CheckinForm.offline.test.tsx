// @vitest-environment jsdom
// SPEC offline §3 — queuing a new check-in when there is no connection (CheckinForm's offline path)
import "fake-indexeddb/auto";
import { Blob as NodeBlob } from "node:buffer";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearEverything, getPending, OFFLINE_CHANGED, saveCatalog } from "@/lib/offline/db";
import type { Checkin } from "@/lib/types";
import { fakeSupabase } from "./fakeSupabase";
import { meta, tin } from "./fixtures";

const router = { refresh: vi.fn(), push: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));
let sb: ReturnType<typeof fakeSupabase>;
vi.mock("@/lib/supabase/client", () => ({ createClient: () => sb.client }));
vi.mock("@/lib/resize-image", () => ({
  // Node blobs, so fake-indexeddb can store them like a browser would.
  resizeImage: async (_f: File, maxSide = 1600) => new NodeBlob([`jpeg-${maxSide}`], { type: "image/jpeg" }),
}));

const { CheckinForm } = await import("@/components/CheckinForm");

let onLine = true;
const NOW = new Date("2026-12-16T12:00:00.000Z");

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  onLine = true;
  vi.spyOn(navigator, "onLine", "get").mockImplementation(() => onLine);
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:preview", revokeObjectURL: () => {} }));
  router.push.mockReset();
  sb = fakeSupabase();
  await clearEverything();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const SIGN_IN_ONCE = "You're offline. Sign in once while you're online so check-ins can be saved for later.";
const CANT_STORE = "You're offline, and this browser can't save check-ins for later. Try again when you're back online.";

/** Makes every IndexedDB write fail while `fn` runs, like a browser with no room or no storage. */
async function withBrokenStorage(fn: () => Promise<void>) {
  const realPut = IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put = function () {
    throw new DOMException("No space", "QuotaExceededError");
  };
  try {
    await fn();
  } finally {
    IDBObjectStore.prototype.put = realPut;
  }
}

async function fillAndSave({ photo = false } = {}) {
  fireEvent.click(screen.getByRole("button", { name: "4.5 stars" }));
  fireEvent.change(screen.getByPlaceholderText("Firm, smoky, great on toast with lemon…"), { target: { value: "  Smoky  " } });
  fireEvent.change(screen.getByPlaceholderText("Home, a bar…"), { target: { value: "Lisbon" } });
  if (photo) {
    const input = document.querySelectorAll<HTMLInputElement>('input[type="file"]')[1];
    fireEvent.change(input, { target: { files: [new File(["img"], "tin.jpg", { type: "image/jpeg" })] } });
  }
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Save check-in" }));
  });
}

describe("OFF-3 saving a check-in with no connection", () => {
  it("OFF-3.5 with the device offline, a new check-in (and its photo) is saved on the phone and onQueued runs", async () => {
    onLine = false;
    const changed = vi.fn();
    window.addEventListener(OFFLINE_CHANGED, changed);
    const onQueued = vi.fn();
    render(<CheckinForm productId="tin-1" tinLabel="Ortiz Sardines" defaultVisibility="private" onQueued={onQueued} />);
    await fillAndSave({ photo: true });
    await waitFor(() => expect(onQueued).toHaveBeenCalled());
    const [q] = await getPending();
    expect(q).toMatchObject({
      userId: "user-a",
      productId: "tin-1",
      tinLabel: "Ortiz Sardines",
      rating: 4.5,
      note: "Smoky",
      location: "Lisbon",
      triedOn: "2026-12-16",
      visibility: "private",
      savedAt: NOW.toISOString(),
    });
    expect(q.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(await q.photo!.text()).toBe("jpeg-1600");
    expect(await q.thumb!.text()).toBe("jpeg-800");
    expect(changed).toHaveBeenCalled();
    expect(sb.queries).toEqual([]);
    expect(router.push).not.toHaveBeenCalled();
    window.removeEventListener(OFFLINE_CHANGED, changed);
  });

  it("OFF-3.6 a connection that drops mid-save also queues the check-in", async () => {
    sb = fakeSupabase({ query: () => Promise.reject(new TypeError("Failed to fetch")) });
    const onQueued = vi.fn();
    render(<CheckinForm productId="tin-1" onQueued={onQueued} />);
    await fillAndSave();
    await waitFor(() => expect(onQueued).toHaveBeenCalled());
    expect(await getPending()).toHaveLength(1);
  });

  it("OFF-3.7 without onQueued, the app goes to /offline?queued=1 with a full page load", async () => {
    onLine = false;
    const loc = { href: "/tins/tin-1" };
    vi.stubGlobal("location", loc);
    render(<CheckinForm productId="tin-1" />);
    await fillAndSave();
    await waitFor(() => expect(loc.href).toBe("/offline?queued=1"));
  });

  it("OFF-3.8 a lapsed session still queues the check-in for the owner of the saved catalog", async () => {
    onLine = false;
    sb = fakeSupabase({ sessionUserId: null });
    await saveCatalog([tin()], meta({ userId: "catalog-owner" }));
    const onQueued = vi.fn();
    render(<CheckinForm productId="tin-1" onQueued={onQueued} />);
    await fillAndSave();
    await waitFor(() => expect(onQueued).toHaveBeenCalled());
    expect((await getPending())[0].userId).toBe("catalog-owner");
  });

  // The two messages below are reachable when a connection drops mid-save (navigator still says online)…
  it("OFF-3.9 with nobody known to the phone, it asks the person to sign in once while online", async () => {
    sb = fakeSupabase({ sessionUserId: null, getUser: () => Promise.reject(new TypeError("Failed to fetch")) });
    render(<CheckinForm productId="tin-1" onQueued={vi.fn()} />);
    await fillAndSave();
    expect(await screen.findByText(SIGN_IN_ONCE)).toBeInTheDocument();
    expect(await getPending()).toEqual([]);
  });

  it("OFF-3.10 if the browser can't store it, it says so", async () => {
    sb = fakeSupabase({ query: () => Promise.reject(new TypeError("Failed to fetch")) });
    await withBrokenStorage(async () => {
      render(<CheckinForm productId="tin-1" onQueued={vi.fn()} />);
      await fillAndSave();
      expect(await screen.findByText(CANT_STORE)).toBeInTheDocument();
    });
    expect(await getPending()).toEqual([]);
  });

  // …but with the device offline, every failure is replaced by the edit-only message.
  it("OFF-3.9 offline device with nobody known shows the sign-in message", async () => {
    onLine = false;
    sb = fakeSupabase({ sessionUserId: null });
    render(<CheckinForm productId="tin-1" onQueued={vi.fn()} />);
    await fillAndSave();
    expect(await screen.findByText(SIGN_IN_ONCE, {}, { timeout: 300 })).toBeInTheDocument();
  });

  it("OFF-3.10 offline device without storage shows the can't-store message", async () => {
    onLine = false;
    await withBrokenStorage(async () => {
      render(<CheckinForm productId="tin-1" onQueued={vi.fn()} />);
      await fillAndSave();
      expect(await screen.findByText(CANT_STORE, {}, { timeout: 300 })).toBeInTheDocument();
    });
  });

  it("OFF-3.11 a server refusal is shown, not queued", async () => {
    sb = fakeSupabase({ query: () => ({ error: { code: "42501", message: "new row violates row-level security policy" } }) });
    render(<CheckinForm productId="tin-1" onQueued={vi.fn()} />);
    await fillAndSave();
    expect(await screen.findByText("new row violates row-level security policy")).toBeInTheDocument();
    expect(await getPending()).toEqual([]);
  });

  it("OFF-3.12 editing an existing check-in is never queued: offline it explains that changes need a connection", async () => {
    sb = fakeSupabase({ getUser: () => Promise.reject(new TypeError("Failed to fetch")) });
    const existing = {
      id: "c9",
      product_id: "tin-1",
      rating: 3,
      note: null,
      location: null,
      tried_on: "2026-12-01",
      visibility: "friends",
      photo_path: null,
      thumb_path: null,
    } as unknown as Checkin;
    render(<CheckinForm productId="tin-1" existing={existing} onQueued={vi.fn()} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    });
    expect(
      await screen.findByText("You're offline. Changes to a check-in need a connection, so try again when you're back online."),
    ).toBeInTheDocument();
    expect(await getPending()).toEqual([]);
  });
});

