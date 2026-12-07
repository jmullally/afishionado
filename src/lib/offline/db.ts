/**
 * The phone's offline copy of the catalog, plus check-ins and barcodes waiting to upload.
 * Plain IndexedDB, so it works in Safari and Chrome without a library.
 */

import type { Visibility } from "@/lib/types";

/** A tin as stored offline, with a summary of the signed-in person's own history with it. */
export type OfflineTin = {
  id: string;
  name: string;
  brand: string;
  species: string;
  /** Missing on catalogs saved before kinds existed; they fill in at the next refresh. */
  subspecies?: string | null;
  packings?: string[];
  /** Older single packed-in value, only on catalogs saved before multi-select. Read packingsOf(). */
  packing?: string | null;
  barcode: string | null;
  count: number;
  lastRating: number | null;
  lastTriedOn: string | null;
  wanted: boolean;
};

/** A check-in saved on the phone that hasn't reached the server yet. */
export type PendingCheckin = {
  id: string;
  userId: string;
  productId: string;
  tinLabel: string;
  rating: number;
  note: string | null;
  location: string | null;
  triedOn: string;
  visibility: Visibility;
  photo: Blob | null;
  thumb: Blob | null;
  savedAt: string;
  lastError?: string;
};

/** A barcode scanned offline that wasn't in the saved catalog, to look up later. */
export type PendingScan = { code: string; userId: string; scannedAt: string };

export type OfflineMeta = {
  userId: string;
  catalogAt: string;
  defaultVisibility: Visibility;
};

const DB_NAME = "afishionado-offline";
type Store = "tins" | "pending" | "scans" | "meta";

let opening: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  opening ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      db.createObjectStore("tins", { keyPath: "id" });
      db.createObjectStore("pending", { keyPath: "id" });
      db.createObjectStore("scans", { keyPath: "code" });
      db.createObjectStore("meta");
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      opening = null;
      reject(req.error);
    };
  });
  return opening;
}

function done(tx: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

function result<T>(req: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function all<T>(store: Store): Promise<T[]> {
  const db = await open();
  return result(db.transaction(store).objectStore(store).getAll() as IDBRequest<T[]>);
}

async function put(store: Store, value: unknown, key?: string) {
  const db = await open();
  const tx = db.transaction(store, "readwrite");
  tx.objectStore(store).put(value, key);
  await done(tx);
}

async function remove(store: Store, key: string) {
  const db = await open();
  const tx = db.transaction(store, "readwrite");
  tx.objectStore(store).delete(key);
  await done(tx);
}

export const getTins = () => all<OfflineTin>("tins");

export async function getMeta(): Promise<OfflineMeta | null> {
  const db = await open();
  return (await result(db.transaction("meta").objectStore("meta").get("meta"))) ?? null;
}

/** Replaces the saved catalog in one go, so a half-finished download never leaves a partial copy. */
export async function saveCatalog(tins: OfflineTin[], meta: OfflineMeta) {
  const db = await open();
  const tx = db.transaction(["tins", "meta"], "readwrite");
  const store = tx.objectStore("tins");
  store.clear();
  for (const tin of tins) store.put(tin);
  tx.objectStore("meta").put(meta, "meta");
  await done(tx);
}

export const getPending = () => all<PendingCheckin>("pending");
export const queueCheckin = (c: PendingCheckin) => put("pending", c);
export const updatePending = (c: PendingCheckin) => put("pending", c);
export const removePending = (id: string) => remove("pending", id);

export const getScans = () => all<PendingScan>("scans");
export const saveScan = (s: PendingScan) => put("scans", s);
export const removeScan = (code: string) => remove("scans", code);

/** Forgets the catalog and saved barcodes (on sign-out). Check-ins still waiting to upload are kept. */
export async function clearCatalog() {
  const db = await open();
  const tx = db.transaction(["tins", "scans", "meta"], "readwrite");
  for (const s of ["tins", "scans", "meta"] as const) tx.objectStore(s).clear();
  await done(tx);
}

/** Removes everything kept offline, including check-ins waiting to upload (used when the account is deleted). */
export async function clearEverything() {
  const db = await open();
  const stores = ["tins", "pending", "scans", "meta"] as const;
  const tx = db.transaction([...stores], "readwrite");
  for (const s of stores) tx.objectStore(s).clear();
  await done(tx);
}

/** Lets pages show fresh counts when a check-in is queued or uploaded. */
export const OFFLINE_CHANGED = "afishionado:offline-changed";
export const announceChange = () => window.dispatchEvent(new Event(OFFLINE_CHANGED));
