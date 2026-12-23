// SPEC offline §2 (catalog refresh), §3 (network errors and whose check-in), §4 (uploading the queue)
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearEverything,
  getMeta,
  getPending,
  getTins,
  OFFLINE_CHANGED,
  queueCheckin,
  saveCatalog,
} from "@/lib/offline/db";
import {
  canReachSite,
  isNetworkError,
  refreshCatalog,
  saveNewCheckin,
  sessionUserId,
  signedInUserId,
  uploadPending,
} from "@/lib/offline/sync";
import { allArgs, args, fakeSupabase, type Query } from "./fakeSupabase";
import { meta, pending, tin } from "./fixtures";

const NOW = new Date("2026-12-16T12:00:00.000Z");
let changes = 0;
const nav = { onLine: true };

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  nav.onLine = true;
  vi.stubGlobal("navigator", nav);
  const win = new EventTarget();
  changes = 0;
  win.addEventListener(OFFLINE_CHANGED, () => changes++);
  vi.stubGlobal("window", win);
  await clearEverything();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const pgError = (message: string, code = "42501") => Object.assign(new Error(message), { code });

describe("OFF-3 telling 'no connection' apart from 'the server said no'", () => {
  it("OFF-3.1 counts as a network error: device offline, TypeError, AuthRetryableFetchError, status 0, fetch-failure messages", () => {
    expect(isNetworkError(new TypeError("whatever"))).toBe(true);
    expect(isNetworkError({ name: "AuthRetryableFetchError" })).toBe(true);
    expect(isNetworkError({ status: 0 })).toBe(true);
    for (const m of ["Failed to fetch", "NetworkError when attempting", "Load failed", "fetch failed"]) {
      expect(isNetworkError(new Error(m))).toBe(true);
    }
    expect(isNetworkError(pgError("permission denied"))).toBe(false);
    expect(isNetworkError({ status: 400, message: "bad request" })).toBe(false);
    expect(isNetworkError(null)).toBe(false);
    nav.onLine = false;
    expect(isNetworkError(pgError("permission denied"))).toBe(true);
  });

  it("OFF-3.2 the signed-in user is read from the saved session; none or a failure gives null", async () => {
    expect(await signedInUserId(fakeSupabase({ sessionUserId: "user-a" }).client)).toBe("user-a");
    expect(await signedInUserId(fakeSupabase({ sessionUserId: null }).client)).toBeNull();
    expect(await signedInUserId(fakeSupabase({ sessionThrows: true }).client)).toBeNull();
  });

  it("OFF-3.3 a queued check-in belongs to the session user, else to the owner of the saved catalog, else nobody", async () => {
    expect(await sessionUserId(fakeSupabase({ sessionUserId: null }).client)).toBeNull();
    await saveCatalog([tin()], meta({ userId: "catalog-owner" }));
    expect(await sessionUserId(fakeSupabase({ sessionUserId: "user-a" }).client)).toBe("user-a");
    expect(await sessionUserId(fakeSupabase({ sessionUserId: null }).client)).toBe("catalog-owner");
  });

  it("OFF-3.4 the site counts as reachable only when /robots.txt answers OK; offline devices don't try", async () => {
    const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async () => new Response("ok", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await canReachSite()).toBe(true);
    expect(fetchMock.mock.calls[0][0]).toBe(`/robots.txt?ping=${NOW.getTime()}`);
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ cache: "no-store" });

    fetchMock.mockResolvedValueOnce(new Response("", { status: 503 }));
    expect(await canReachSite()).toBe(false);
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    expect(await canReachSite()).toBe(false);

    fetchMock.mockClear();
    nav.onLine = false;
    expect(await canReachSite()).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

const insertOf = (queries: Query[]) =>
  queries.filter((q) => q.table === "checkins" && args(q, "insert")).map((q) => args(q, "insert")![0] as Record<string, unknown>);

describe("OFF-4 uploading check-ins saved offline", () => {
  it("OFF-4.1 a check-in becomes a checkins row with the phone-chosen id and all its fields", async () => {
    const sb = fakeSupabase();
    const paths = await saveNewCheckin(sb.client, "user-a", { ...pending({ id: "abc", note: null, location: null }) });
    expect(paths).toEqual({ photo_path: null, thumb_path: null });
    expect(sb.uploads).toHaveLength(0);
    expect(insertOf(sb.queries)).toEqual([
      {
        id: "abc",
        product_id: "tin-1",
        rating: 4.5,
        note: null,
        location: null,
        tried_on: "2026-12-15",
        visibility: "friends",
        photo_path: null,
        thumb_path: null,
      },
    ]);
  });

  it("OFF-4.2 a photo is uploaded as <user>/<id>.jpg and <user>/<id>_thumb.jpg (JPEG) to the checkin-photos bucket and linked on the row", async () => {
    const sb = fakeSupabase();
    const photo = new Blob(["p"]);
    const thumb = new Blob(["t"]);
    await saveNewCheckin(sb.client, "user-a", pending({ id: "abc", photo, thumb }));
    expect(sb.uploads.map((u) => [u.bucket, u.path, u.body, u.opts])).toEqual([
      ["checkin-photos", "user-a/abc.jpg", photo, { contentType: "image/jpeg" }],
      ["checkin-photos", "user-a/abc_thumb.jpg", thumb, { contentType: "image/jpeg" }],
    ]);
    expect(insertOf(sb.queries)[0]).toMatchObject({ photo_path: "user-a/abc.jpg", thumb_path: "user-a/abc_thumb.jpg" });
  });

  it("OFF-4.3 retrying is safe: 'already exists' photos and a duplicate row (23505) count as done", async () => {
    const sb = fakeSupabase({
      upload: () => ({ error: { message: "The resource already exists" } }),
      query: () => ({ error: { code: "23505", message: "duplicate key" } }),
    });
    await expect(
      saveNewCheckin(sb.client, "user-a", pending({ photo: new Blob(["p"]), thumb: new Blob(["t"]) })),
    ).resolves.toEqual({ photo_path: "user-a/c1.jpg", thumb_path: "user-a/c1_thumb.jpg" });
  });

  it("OFF-4.4 any other upload error stops before the row is written", async () => {
    const sb = fakeSupabase({ upload: (path) => (path.endsWith("_thumb.jpg") ? { error: pgError("quota exceeded") } : {}) });
    await expect(
      saveNewCheckin(sb.client, "user-a", pending({ photo: new Blob(["p"]), thumb: new Blob(["t"]) })),
    ).rejects.toThrow("quota exceeded");
    expect(insertOf(sb.queries)).toEqual([]);
  });

  it("OFF-4.5 uploads only the given user's check-ins, oldest first, removes them and announces the change", async () => {
    await queueCheckin(pending({ id: "late", savedAt: "2026-12-16T11:00:00.000Z" }));
    await queueCheckin(pending({ id: "early", savedAt: "2026-12-16T08:00:00.000Z" }));
    await queueCheckin(pending({ id: "other", userId: "user-b", savedAt: "2026-12-16T07:00:00.000Z" }));
    const sb = fakeSupabase();
    const res = await uploadPending(sb.client, "user-a");
    expect(insertOf(sb.queries).map((r) => r.id)).toEqual(["early", "late"]);
    expect(res).toEqual({ uploaded: 2, waiting: 1 });
    expect((await getPending()).map((p) => p.id)).toEqual(["other"]);
    expect(changes).toBe(1);
  });

  it("OFF-4.6 a check-in the server rejects keeps its error message on the phone, and the rest still upload", async () => {
    await queueCheckin(pending({ id: "bad", savedAt: "2026-12-16T08:00:00.000Z", productId: "gone" }));
    await queueCheckin(pending({ id: "good", savedAt: "2026-12-16T09:00:00.000Z" }));
    const sb = fakeSupabase({
      query: (q) =>
        (args(q, "insert")![0] as { product_id: string }).product_id === "gone"
          ? { error: { code: "23503", message: "violates foreign key constraint" } }
          : {},
    });
    const res = await uploadPending(sb.client, "user-a");
    expect(res).toEqual({ uploaded: 1, waiting: 1 });
    const left = await getPending();
    expect(left.map((p) => [p.id, p.lastError])).toEqual([["bad", "violates foreign key constraint"]]);
  });

  it("OFF-4.7 a dropped connection stops the run, leaving that and later check-ins queued without an error", async () => {
    await queueCheckin(pending({ id: "one", savedAt: "2026-12-16T08:00:00.000Z" }));
    await queueCheckin(pending({ id: "two", savedAt: "2026-12-16T09:00:00.000Z" }));
    await queueCheckin(pending({ id: "three", savedAt: "2026-12-16T10:00:00.000Z" }));
    let n = 0;
    const sb = fakeSupabase({
      query: () => {
        n++;
        if (n === 2) throw new TypeError("Failed to fetch");
        return {};
      },
    });
    const res = await uploadPending(sb.client, "user-a");
    expect(n).toBe(2);
    expect(res).toEqual({ uploaded: 1, waiting: 2 });
    const left = await getPending();
    expect(left.map((p) => p.id).sort()).toEqual(["three", "two"]);
    expect(left.every((p) => p.lastError === undefined)).toBe(true);
    expect(changes).toBe(1);
  });

  it("OFF-4.8 check-ins that failed before are tried again on the next run and leave the queue once they succeed", async () => {
    await queueCheckin(pending({ id: "retry", lastError: "earlier failure" }));
    const sb = fakeSupabase();
    expect(await uploadPending(sb.client, "user-a")).toEqual({ uploaded: 1, waiting: 0 });
    expect(await getPending()).toEqual([]);
  });

  it("OFF-4.9 nothing uploaded means no change is announced", async () => {
    const sb = fakeSupabase();
    expect(await uploadPending(sb.client, "user-a")).toEqual({ uploaded: 0, waiting: 0 });
    expect(changes).toBe(0);
  });

  it("OFF-4.10 calls made while an upload is running share it, so nothing uploads twice", async () => {
    await queueCheckin(pending({ id: "once" }));
    const sb = fakeSupabase();
    const [a, b] = await Promise.all([uploadPending(sb.client, "user-a"), uploadPending(sb.client, "user-a")]);
    expect(a).toEqual({ uploaded: 1, waiting: 0 });
    expect(b).toBe(a);
    expect(insertOf(sb.queries)).toHaveLength(1);
    // A later call starts a fresh run.
    expect(await uploadPending(sb.client, "user-a")).toEqual({ uploaded: 0, waiting: 0 });
  });

  it("OFF-4.11 photos of a queued check-in go up under the uploading user's folder", async () => {
    await queueCheckin(pending({ id: "pic", photo: new Blob(["p"]), thumb: new Blob(["t"]) }));
    const sb = fakeSupabase();
    await uploadPending(sb.client, "user-a");
    expect(sb.uploads.map((u) => u.path)).toEqual(["user-a/pic.jpg", "user-a/pic_thumb.jpg"]);
    expect(insertOf(sb.queries)[0]).toMatchObject({ photo_path: "user-a/pic.jpg", thumb_path: "user-a/pic_thumb.jpg" });
  });
});

type Product = {
  id: string;
  name: string;
  species: string;
  subspecies: string | null;
  packings: string[] | null;
  packing: string | null;
  barcode: string | null;
  brand: { name: string } | null;
};
const product = (i: number, over: Partial<Product> = {}): Product => ({
  id: `p${String(i).padStart(5, "0")}`,
  name: `Tin ${i}`,
  species: "sardine",
  subspecies: null,
  packings: ["olive oil"],
  packing: null,
  barcode: null,
  brand: { name: "Ortiz" },
  ...over,
});

function catalogServer(data: {
  products: Product[];
  checkins?: { product_id: string; rating: number | string; tried_on: string }[];
  wishlist?: { product_id: string }[];
  profile?: { default_visibility: string } | null;
  failTable?: string;
}) {
  return (q: Query) => {
    if (q.table === data.failTable) return { error: pgError(`${q.table} failed`) };
    const range = args(q, "range") as [number, number] | undefined;
    const page = <T>(rows: T[]) => rows.slice(range![0], range![1] + 1);
    switch (q.table) {
      case "products":
        return { data: page(data.products) };
      case "checkins":
        return { data: page(data.checkins ?? []) };
      case "wishlist":
        return { data: page(data.wishlist ?? []) };
      case "profiles":
        return { data: data.profile ?? null };
      default:
        return {};
    }
  };
}

describe("OFF-2 refreshing the saved catalog", () => {
  it("OFF-2.1 downloads every product in pages of 1000 until a short page", async () => {
    const products = Array.from({ length: 2005 }, (_, i) => product(i));
    const sb = fakeSupabase({ query: catalogServer({ products }) });
    await refreshCatalog(sb.client, "user-a");
    const productQueries = sb.queries.filter((q) => q.table === "products");
    expect(productQueries.map((q) => args(q, "range"))).toEqual([
      [0, 999],
      [1000, 1999],
      [2000, 2999],
    ]);
    expect(args(productQueries[0], "order")).toEqual(["id"]);
    expect(args(productQueries[0], "neq")).toEqual(["status", "rejected"]);
    expect(await getTins()).toHaveLength(2005);
  });

  it("OFF-2.2 each tin keeps id, name, brand, fish, kind, packings (old single packing too) and barcode", async () => {
    const products = [
      product(1, { name: "Albacore", species: "tuna", subspecies: "albacore", packings: ["olive oil", "lemon"], barcode: "12345678" }),
      product(2, { packings: null, packing: "water", brand: null }),
      product(3, { packings: [], packing: null }),
    ];
    const sb = fakeSupabase({ query: catalogServer({ products }) });
    await refreshCatalog(sb.client, "user-a");
    const tins = (await getTins()).sort((a, b) => a.id.localeCompare(b.id));
    expect(tins[0]).toEqual({
      id: "p00001",
      name: "Albacore",
      brand: "Ortiz",
      species: "tuna",
      subspecies: "albacore",
      packings: ["olive oil", "lemon"],
      barcode: "12345678",
      count: 0,
      lastRating: null,
      lastTriedOn: null,
      wanted: false,
    });
    expect(tins[1]).toMatchObject({ brand: "", packings: ["water"] });
    expect(tins[2].packings).toEqual([]);
  });

  it("OFF-2.3 each tin carries the user's own history: count, and rating/date of the most recent check-in", async () => {
    const sb = fakeSupabase({
      query: catalogServer({
        products: [product(1), product(2)],
        // Already newest first, as the query asks.
        checkins: [
          { product_id: "p00001", rating: "4.5", tried_on: "2026-12-10" },
          { product_id: "p00001", rating: 2, tried_on: "2026-11-01" },
          { product_id: "p00001", rating: 3, tried_on: "2026-10-01" },
        ],
      }),
    });
    await refreshCatalog(sb.client, "user-a");
    const checkinQuery = sb.queries.find((q) => q.table === "checkins")!;
    expect(args(checkinQuery, "eq")).toEqual(["user_id", "user-a"]);
    expect(allArgs(checkinQuery, "order")).toEqual([
      ["tried_on", { ascending: false }],
      ["created_at", { ascending: false }],
    ]);
    const tins = await getTins();
    expect(tins.find((t) => t.id === "p00001")).toMatchObject({ count: 3, lastRating: 4.5, lastTriedOn: "2026-12-10" });
    expect(tins.find((t) => t.id === "p00002")).toMatchObject({ count: 0, lastRating: null, lastTriedOn: null });
  });

  it("OFF-2.4 tins on the user's want-to-try list are flagged", async () => {
    const sb = fakeSupabase({ query: catalogServer({ products: [product(1), product(2)], wishlist: [{ product_id: "p00002" }] }) });
    await refreshCatalog(sb.client, "user-a");
    const wishQuery = sb.queries.find((q) => q.table === "wishlist")!;
    expect(args(wishQuery, "eq")).toEqual(["user_id", "user-a"]);
    const tins = await getTins();
    expect(tins.find((t) => t.id === "p00001")?.wanted).toBe(false);
    expect(tins.find((t) => t.id === "p00002")?.wanted).toBe(true);
  });

  it("OFF-2.5 meta records the user, the time of the refresh and their default visibility (falling back to friends)", async () => {
    let sb = fakeSupabase({ query: catalogServer({ products: [product(1)], profile: { default_visibility: "private" } }) });
    await refreshCatalog(sb.client, "user-a");
    expect(await getMeta()).toEqual({ userId: "user-a", catalogAt: NOW.toISOString(), defaultVisibility: "private" });
    expect(args(sb.queries.find((q) => q.table === "profiles")!, "eq")).toEqual(["id", "user-a"]);
    expect(changes).toBe(1);

    sb = fakeSupabase({ query: catalogServer({ products: [product(1)], profile: null }) });
    await refreshCatalog(sb.client, "user-b");
    expect(await getMeta()).toMatchObject({ userId: "user-b", defaultVisibility: "friends" });
  });

  it("OFF-2.6 an empty product list (usually a lapsed session) keeps the copy already on the phone", async () => {
    await saveCatalog([tin({ id: "kept" })], meta());
    const sb = fakeSupabase({ query: catalogServer({ products: [] }) });
    await refreshCatalog(sb.client, "user-a");
    expect((await getTins()).map((t) => t.id)).toEqual(["kept"]);
    expect(await getMeta()).toEqual(meta());
    expect(changes).toBe(0);
  });

  it("OFF-2.7 a failing query throws and leaves the saved copy untouched", async () => {
    await saveCatalog([tin({ id: "kept" })], meta());
    const sb = fakeSupabase({ query: catalogServer({ products: [product(1)], failTable: "wishlist" }) });
    await expect(refreshCatalog(sb.client, "user-a")).rejects.toThrow("wishlist failed");
    expect((await getTins()).map((t) => t.id)).toEqual(["kept"]);
  });
});
