"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { BarcodeScanner, warmUpScanner } from "@/components/BarcodeScanner";
import { CheckinForm } from "@/components/CheckinForm";
import { Wordmark } from "@/components/Logo";
import { Stars } from "@/components/Stars";
import { registerServiceWorker } from "@/components/OfflineSync";
import { barcodeVariants, normalizeBarcode } from "@/lib/barcode";
import { fishLabel, fishSummary, packingsOf } from "@/lib/fish";
import { formatDate } from "@/lib/format";
import {
  announceChange,
  getMeta,
  getPending,
  getScans,
  getTins,
  OFFLINE_CHANGED,
  removePending,
  removeScan,
  saveScan,
  type OfflineMeta,
  type OfflineTin,
  type PendingCheckin,
  type PendingScan,
} from "@/lib/offline/db";
import { canReachSite, refreshCatalog, signedInUserId, uploadPending } from "@/lib/offline/sync";
import { createClient } from "@/lib/supabase/client";

type View = { name: "home" } | { name: "tin"; tin: OfflineTin } | { name: "checkin"; tin: OfflineTin } | { name: "unknown"; code: string };

const tinLabel = (t: OfflineTin) => `${t.brand} ${t.name}`.trim();

/**
 * The part of afishionado that works without a connection: scan or search the tins saved on this
 * phone, see whether you've had one, and check in. Check-ins wait here until there's a connection.
 */
export function OfflineApp() {
  const [loaded, setLoaded] = useState(false);
  const [meta, setMeta] = useState<OfflineMeta | null>(null);
  const [tins, setTins] = useState<OfflineTin[]>([]);
  const [pending, setPending] = useState<PendingCheckin[]>([]);
  const [scans, setScans] = useState<PendingScan[]>([]);
  const [online, setOnline] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [view, setView] = useState<View>({ name: "home" });
  const [scanning, setScanning] = useState(false);
  const [q, setQ] = useState("");

  const load = useCallback(async () => {
    try {
      const [m, t, p, s] = await Promise.all([getMeta(), getTins(), getPending(), getScans()]);
      setMeta(m);
      setTins(t);
      // Only the saved person's own: someone else may have used this phone before.
      const mine = (userId: string) => !m || userId === m.userId;
      setPending(p.filter((x) => mine(x.userId)).sort((a, b) => b.savedAt.localeCompare(a.savedAt)));
      setScans(s.filter((x) => mine(x.userId)));
    } catch {
      // No offline storage (e.g. a private window); the page explains below.
    }
    setLoaded(true);
  }, []);

  const upload = useCallback(async () => {
    const reachable = await canReachSite();
    setOnline(reachable);
    if (!reachable) return;
    setUploading(true);
    try {
      const supabase = createClient();
      const userId = await signedInUserId(supabase);
      if (userId) {
        const { uploaded } = await uploadPending(supabase, userId);
        if (uploaded) setNotice(`Uploaded ${uploaded === 1 ? "1 check-in" : `${uploaded} check-ins`} to your diary.`);
        await refreshCatalog(supabase, userId);
        warmUpScanner();
      }
    } catch {
      // Connection dropped again; the next attempt picks up where this one stopped.
    }
    setUploading(false);
  }, []);

  useEffect(() => {
    registerServiceWorker();
    const queued = new URLSearchParams(window.location.search).has("queued");
    const goOffline = () => setOnline(false);
    // load() only sets state after reading IndexedDB, not synchronously.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load().then(() => queued && setNotice("Saved on this phone. It'll upload to your diary when you're back online."));
    upload();
    window.addEventListener("online", upload);
    window.addEventListener("offline", goOffline);
    window.addEventListener(OFFLINE_CHANGED, load);
    return () => {
      window.removeEventListener("online", upload);
      window.removeEventListener("offline", goOffline);
      window.removeEventListener(OFFLINE_CHANGED, load);
    };
  }, [load, upload]);

  const results = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    return tins
      .filter((t) => {
        const text = `${t.brand} ${t.name} ${fishLabel(t)} ${packingsOf(t).join(" ")}`.toLowerCase();
        return words.every((w) => text.includes(w));
      })
      .slice(0, 30);
  }, [q, tins]);

  const onScanned = useCallback(
    async (raw: string) => {
      setScanning(false);
      const code = normalizeBarcode(raw);
      if (!code) return setNotice("That doesn't look like a product barcode.");
      const variants = barcodeVariants(code);
      const tin = tins.find((t) => t.barcode && variants.includes(t.barcode));
      if (tin) return setView({ name: "tin", tin });
      if (meta) await saveScan({ code, userId: meta.userId, scannedAt: new Date().toISOString() }).catch(() => {});
      announceChange();
      setView({ name: "unknown", code });
    },
    [tins, meta],
  );

  if (!loaded) return null;

  const header = (
    <header className="mb-5 flex items-center justify-between">
      <Wordmark />
      <span className={`rounded-full px-3 py-1 text-xs font-semibold ${online ? "bg-sea/10 text-sea" : "bg-gold/20 text-ink"}`}>
        {online ? "Online" : "Offline"}
      </span>
    </header>
  );

  if (view.name === "checkin") {
    const { tin } = view;
    return (
      <Shell>
        {header}
        <BackButton onClick={() => setView({ name: "tin", tin })} />
        <TinHeading tin={tin} />
        <div className="mt-5">
          <CheckinForm
            productId={tin.id}
            tinLabel={tinLabel(tin)}
            defaultVisibility={meta?.defaultVisibility}
            onQueued={() => {
              setNotice("Saved on this phone. It'll upload to your diary when you're back online.");
              setView({ name: "home" });
              load();
            }}
          />
        </div>
      </Shell>
    );
  }

  if (view.name === "tin") {
    const { tin } = view;
    const waitingHere = pending.filter((p) => p.productId === tin.id).length;
    return (
      <Shell>
        {header}
        <BackButton onClick={() => setView({ name: "home" })} />
        <div className="card space-y-4 p-5">
          <TinHeading tin={tin} />
          {tin.count > 0 && tin.lastRating != null ? (
            <div className="rounded-xl bg-sea/10 p-3 text-sm">
              <p className="font-semibold">
                You&apos;ve had this {tin.count === 1 ? "once" : `${tin.count} times`}.
              </p>
              <p className="mt-1 flex items-center gap-2">
                <Stars rating={tin.lastRating} /> {tin.lastRating.toFixed(1)}
                {tin.lastTriedOn && <span className="text-muted">· last on {formatDate(tin.lastTriedOn)}</span>}
              </p>
            </div>
          ) : (
            <p className="rounded-xl bg-gold/15 p-3 text-sm font-semibold">New to you. You haven&apos;t checked this one in yet.</p>
          )}
          {tin.wanted && <p className="text-sm">⭐ It&apos;s on your want-to-try list.</p>}
          {waitingHere > 0 && (
            <p className="text-sm text-muted">
              {waitingHere === 1 ? "1 check-in" : `${waitingHere} check-ins`} for this tin waiting to upload.
            </p>
          )}
          <button type="button" className="btn w-full" onClick={() => setView({ name: "checkin", tin })}>
            Check in this tin
          </button>
        </div>
      </Shell>
    );
  }

  return (
    <Shell>
      {header}
      {scanning && <BarcodeScanner onDetected={onScanned} onClose={() => setScanning(false)} />}

      {notice && (
        <p className="mb-4 rounded-xl bg-sea/10 p-3 text-sm text-sea" role="status">
          {notice}
        </p>
      )}

      {online ? (
        <div className="card mb-5 space-y-3 p-4 text-sm">
          <p>
            You&apos;re online.{" "}
            {pending.length > 0 && (uploading ? "Uploading your saved check-ins…" : "Some check-ins haven't uploaded yet.")}
          </p>
          <div className="flex gap-2">
            <Link href="/" className="btn flex-1">
              Open my diary
            </Link>
            {pending.length > 0 && (
              <button type="button" className="btn-ghost" disabled={uploading} onClick={upload}>
                Retry upload
              </button>
            )}
          </div>
        </div>
      ) : (
        <p className="mb-5 text-sm text-muted">
          No connection right now. You can still look up tins and check in. Check-ins are saved on this phone and upload
          to your diary by themselves once you&apos;re back online.
        </p>
      )}

      {!meta ? (
        <div className="card space-y-2 p-5 text-sm">
          <p className="font-semibold">Nothing saved on this phone yet.</p>
          <p className="text-muted">
            Open afishionado once while you&apos;re online and signed in, and the tin catalog will be saved here for next
            time you&apos;re offline.
          </p>
        </div>
      ) : (
        <>
          {view.name === "unknown" && (
            <div className="card mb-5 space-y-2 p-4 text-sm">
              <p>
                Barcode <span className="font-mono">{view.code}</span> isn&apos;t in the tins saved on this phone.
              </p>
              <p className="text-muted">
                We&apos;ve saved it, and the app will offer to look it up when you&apos;re back online. Or search for the tin
                by name below.
              </p>
            </div>
          )}

          <button type="button" className="btn mb-3 w-full" onClick={() => setScanning(true)}>
            Scan a barcode
          </button>
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={`Search ${tins.length} saved tins`}
            className="field"
            type="search"
          />
          {results.length > 0 && (
            <ul className="mt-3 space-y-2">
              {results.map((t) => (
                <li key={t.id}>
                  <button
                    type="button"
                    onClick={() => setView({ name: "tin", tin: t })}
                    className="card flex w-full items-center gap-3 p-3 text-left"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs font-semibold uppercase tracking-wide text-sea">{t.brand}</span>
                      <span className="block truncate font-semibold">{t.name}</span>
                    </span>
                    {t.lastRating != null ? (
                      <span className="text-sm text-muted">{t.lastRating.toFixed(1)}★</span>
                    ) : (
                      t.wanted && <span className="text-sm">⭐</span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {q && !results.length && <p className="mt-3 text-sm text-muted">No saved tins match “{q}”.</p>}
          <p className="mt-2 text-xs text-muted">Catalog saved {formatSaved(meta.catalogAt)}.</p>
        </>
      )}

      {pending.length > 0 && (
        <section className="mt-8 space-y-2">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Waiting to upload</h2>
          {pending.map((p) => (
            <PendingRow key={p.id} p={p} />
          ))}
        </section>
      )}

      {scans.length > 0 && (
        <section className="mt-8 space-y-2">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Barcodes to look up later</h2>
          {scans.map((s) => (
            <div key={s.code} className="card flex items-center gap-3 p-3 text-sm">
              <span className="flex-1 font-mono">{s.code}</span>
              {online ? (
                <Link href={`/scan/${s.code}?for=checkin`} onClick={() => removeScan(s.code).catch(() => {})} className="font-semibold text-sea">
                  Look up
                </Link>
              ) : (
                <button type="button" className="text-muted" onClick={() => removeScan(s.code).then(load)}>
                  Remove
                </button>
              )}
            </div>
          ))}
        </section>
      )}
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return <main className="pt-safe pb-safe mx-auto min-h-dvh max-w-md px-4 py-6">{children}</main>;
}

function BackButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="mb-3 text-sm font-semibold text-sea">
      ‹ Back
    </button>
  );
}

function TinHeading({ tin }: { tin: OfflineTin }) {
  return (
    <div>
      <p className="text-xs font-semibold uppercase tracking-wide text-sea">{tin.brand}</p>
      <h1 className="font-display text-2xl font-bold leading-tight">{tin.name}</h1>
      <p className="mt-1 text-sm capitalize text-muted">{fishSummary(tin)}</p>
    </div>
  );
}

function PendingRow({ p }: { p: PendingCheckin }) {
  const thumb = useMemo(() => (p.thumb ? URL.createObjectURL(p.thumb) : null), [p.thumb]);
  useEffect(() => () => void (thumb && URL.revokeObjectURL(thumb)), [thumb]);

  return (
    <div className="card flex items-center gap-3 p-3">
      {thumb ? (
        // eslint-disable-next-line @next/next/no-img-element -- local object URL
        <img src={thumb} alt="" className="h-12 w-12 rounded-lg object-cover" />
      ) : (
        <span className="flex h-12 w-12 items-center justify-center rounded-lg bg-sea/10 text-xl">🥫</span>
      )}
      <div className="min-w-0 flex-1 text-sm">
        <p className="truncate font-semibold">{p.tinLabel || "A tin"}</p>
        <p className="text-muted">
          {Number(p.rating).toFixed(1)}★ · {formatDate(p.triedOn)}
        </p>
        {p.lastError && <p className="text-coral">Couldn&apos;t upload: {p.lastError}</p>}
      </div>
      {p.lastError && (
        <button
          type="button"
          className="text-sm text-muted"
          onClick={async () => {
            if (!confirm("Delete this check-in from the phone? It hasn't been uploaded, so it'll be gone.")) return;
            await removePending(p.id);
            announceChange();
          }}
        >
          Delete
        </button>
      )}
    </div>
  );
}

function formatSaved(iso: string) {
  const d = new Date(iso);
  const sameDay = d.toDateString() === new Date().toDateString();
  return sameDay
    ? `today at ${d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`
    : `on ${d.toLocaleDateString([], { month: "short", day: "numeric" })}`;
}
