"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { getMeta, getPending, getScans, OFFLINE_CHANGED, removeScan, type PendingScan } from "@/lib/offline/db";
import { refreshCatalog, signedInUserId, uploadPending } from "@/lib/offline/sync";
import { createClient } from "@/lib/supabase/client";

const CATALOG_MAX_AGE_MS = 15 * 60 * 1000;

export function registerServiceWorker() {
  if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
  navigator.serviceWorker.register(`/sw.js?v=${process.env.NEXT_PUBLIC_BUILD_ID}`).catch(() => {});
}

/**
 * Runs in the signed-in app: keeps the phone's offline copy of the catalog fresh, uploads check-ins
 * saved without a connection, and says when something is still waiting.
 */
export function OfflineSync() {
  const router = useRouter();
  const [waiting, setWaiting] = useState(0);
  const [scans, setScans] = useState<PendingScan[]>([]);

  const sync = useCallback(async () => {
    if (!navigator.onLine) return;
    try {
      const supabase = createClient();
      const userId = await signedInUserId(supabase);
      if (!userId) return;
      const { uploaded } = await uploadPending(supabase, userId);
      if (uploaded) router.refresh();
      const meta = await getMeta();
      const stale = !meta || meta.userId !== userId || Date.now() - Date.parse(meta.catalogAt) > CATALOG_MAX_AGE_MS;
      if (stale || uploaded) await refreshCatalog(supabase, userId);
    } catch {
      // Offline storage unavailable (e.g. a private window) or the connection dropped; try next time.
    }
  }, [router]);

  useEffect(() => {
    registerServiceWorker();
    const count = async () => {
      try {
        const [pending, saved, meta] = await Promise.all([getPending(), getScans(), getMeta()]);
        // Only the signed-in person's own: someone else may have used this phone before.
        const mine = (userId: string) => !meta || userId === meta.userId;
        setWaiting(pending.filter((p) => mine(p.userId)).length);
        setScans(saved.filter((s) => mine(s.userId)));
      } catch {
        // No offline storage in this browser.
      }
    };
    const onVisible = () => document.visibilityState === "visible" && sync();
    count();
    sync();
    window.addEventListener("online", sync);
    window.addEventListener(OFFLINE_CHANGED, count);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener(OFFLINE_CHANGED, count);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [sync]);

  if (!waiting && !scans.length) return null;
  return (
    <div className="mb-4 space-y-2">
      {waiting > 0 && (
        <Link href="/offline" className="card flex items-center gap-3 p-3 text-sm">
          <span aria-hidden="true">⏳</span>
          <span className="flex-1">
            {waiting === 1 ? "1 check-in is" : `${waiting} check-ins are`} saved on this phone, waiting to upload.
          </span>
          <span className="font-semibold text-sea">View</span>
        </Link>
      )}
      {scans.map((s) => (
        <Link
          key={s.code}
          href={`/scan/${s.code}?for=checkin`}
          onClick={() => removeScan(s.code).catch(() => {})}
          className="card flex items-center gap-3 p-3 text-sm"
        >
          <span aria-hidden="true">🔎</span>
          <span className="flex-1">
            You scanned <span className="font-mono">{s.code}</span> offline. Look it up now.
          </span>
          <span className="font-semibold text-sea">Look up</span>
        </Link>
      ))}
    </div>
  );
}
