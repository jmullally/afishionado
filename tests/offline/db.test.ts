// SPEC offline §1 — what is kept on the phone (src/lib/offline/db.ts)
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  announceChange,
  clearCatalog,
  clearEverything,
  getMeta,
  getPending,
  getScans,
  getTins,
  OFFLINE_CHANGED,
  queueCheckin,
  removePending,
  removeScan,
  saveCatalog,
  saveScan,
  updatePending,
} from "@/lib/offline/db";
import { meta, pending, tin } from "./fixtures";

beforeEach(async () => {
  await clearEverything();
});

describe("OFF-1 offline storage", () => {
  it("OFF-1.1 uses one IndexedDB database 'afishionado-offline' (v1) with tins, pending, scans and meta stores", async () => {
    await getTins();
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open("afishionado-offline");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    expect(db.version).toBe(1);
    expect([...db.objectStoreNames].sort()).toEqual(["meta", "pending", "scans", "tins"]);
    const tx = db.transaction(["tins", "pending", "scans"]);
    expect(tx.objectStore("tins").keyPath).toBe("id");
    expect(tx.objectStore("pending").keyPath).toBe("id");
    expect(tx.objectStore("scans").keyPath).toBe("code");
    db.close();
  });

  it("OFF-1.2 with nothing saved, there is no meta, no tins, no pending check-ins and no scans", async () => {
    expect(await getMeta()).toBeNull();
    expect(await getTins()).toEqual([]);
    expect(await getPending()).toEqual([]);
    expect(await getScans()).toEqual([]);
  });

  it("OFF-1.3 saving a catalog replaces every saved tin and the meta record in one go", async () => {
    await saveCatalog([tin({ id: "old-1" }), tin({ id: "old-2" })], meta({ userId: "user-a" }));
    await saveCatalog([tin({ id: "new-1", name: "Fresh" })], meta({ userId: "user-b", catalogAt: "2026-12-16T10:00:00.000Z" }));
    const tins = await getTins();
    expect(tins.map((t) => t.id)).toEqual(["new-1"]);
    expect(tins[0].name).toBe("Fresh");
    expect(await getMeta()).toEqual(meta({ userId: "user-b", catalogAt: "2026-12-16T10:00:00.000Z" }));
  });

  it("OFF-1.4 queued check-ins round-trip with their photo blobs, can be updated and removed", async () => {
    const photo = new Blob(["full"], { type: "image/jpeg" });
    const thumb = new Blob(["th"], { type: "image/jpeg" });
    await queueCheckin(pending({ id: "c1", photo, thumb }));
    await queueCheckin(pending({ id: "c2" }));
    let saved = await getPending();
    expect(saved.map((p) => p.id).sort()).toEqual(["c1", "c2"]);
    const c1 = saved.find((p) => p.id === "c1")!;
    expect(c1.photo).toBeInstanceOf(Blob);
    expect(await c1.photo!.text()).toBe("full");
    expect(await c1.thumb!.text()).toBe("th");

    await updatePending({ ...c1, lastError: "nope" });
    saved = await getPending();
    expect(saved.find((p) => p.id === "c1")?.lastError).toBe("nope");
    expect(saved).toHaveLength(2);

    await removePending("c1");
    expect((await getPending()).map((p) => p.id)).toEqual(["c2"]);
  });

  it("OFF-1.5 scanned barcodes are kept once per code and can be removed", async () => {
    await saveScan({ code: "12345678", userId: "user-a", scannedAt: "2026-12-16T09:00:00.000Z" });
    await saveScan({ code: "12345678", userId: "user-b", scannedAt: "2026-12-16T09:05:00.000Z" });
    await saveScan({ code: "87654321", userId: "user-a", scannedAt: "2026-12-16T09:10:00.000Z" });
    const scans = await getScans();
    expect(scans).toHaveLength(2);
    expect(scans.find((s) => s.code === "12345678")?.userId).toBe("user-b");
    await removeScan("12345678");
    expect((await getScans()).map((s) => s.code)).toEqual(["87654321"]);
  });

  it("OFF-1.6 clearing the catalog (sign-out) forgets tins, scans and meta but keeps queued check-ins", async () => {
    await saveCatalog([tin()], meta());
    await saveScan({ code: "12345678", userId: "user-a", scannedAt: "2026-12-16T09:00:00.000Z" });
    await queueCheckin(pending({ id: "keep-me" }));
    await clearCatalog();
    expect(await getTins()).toEqual([]);
    expect(await getScans()).toEqual([]);
    expect(await getMeta()).toBeNull();
    expect((await getPending()).map((p) => p.id)).toEqual(["keep-me"]);
  });

  it("OFF-1.7 clearing everything (account deleted) also removes queued check-ins", async () => {
    await saveCatalog([tin()], meta());
    await saveScan({ code: "12345678", userId: "user-a", scannedAt: "2026-12-16T09:00:00.000Z" });
    await queueCheckin(pending());
    await clearEverything();
    expect(await getTins()).toEqual([]);
    expect(await getScans()).toEqual([]);
    expect(await getMeta()).toBeNull();
    expect(await getPending()).toEqual([]);
  });

  it("OFF-1.8 announceChange fires the 'afishionado:offline-changed' window event", () => {
    const target = new EventTarget();
    vi.stubGlobal("window", target);
    const seen = vi.fn();
    target.addEventListener("afishionado:offline-changed", seen);
    expect(OFFLINE_CHANGED).toBe("afishionado:offline-changed");
    announceChange();
    expect(seen).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });
});
