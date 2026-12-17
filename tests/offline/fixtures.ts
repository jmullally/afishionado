import type { OfflineMeta, OfflineTin, PendingCheckin } from "@/lib/offline/db";

export const tin = (over: Partial<OfflineTin> = {}): OfflineTin => ({
  id: "tin-1",
  name: "Sardines in Olive Oil",
  brand: "Ortiz",
  species: "sardine",
  subspecies: null,
  packings: ["olive oil"],
  barcode: "8411320000017",
  count: 0,
  lastRating: null,
  lastTriedOn: null,
  wanted: false,
  ...over,
});

export const meta = (over: Partial<OfflineMeta> = {}): OfflineMeta => ({
  userId: "user-a",
  catalogAt: "2026-12-16T09:00:00.000Z",
  defaultVisibility: "friends",
  ...over,
});

export const pending = (over: Partial<PendingCheckin> = {}): PendingCheckin => ({
  id: "c1",
  userId: "user-a",
  productId: "tin-1",
  tinLabel: "Ortiz Sardines in Olive Oil",
  rating: 4.5,
  note: "Lovely",
  location: "Home",
  triedOn: "2026-12-15",
  visibility: "friends",
  photo: null,
  thumb: null,
  savedAt: "2026-12-16T09:00:00.000Z",
  ...over,
});
