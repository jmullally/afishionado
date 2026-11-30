"use client";

import { useState } from "react";
import { deleteAccount } from "@/app/actions";
import { clearEverything } from "@/lib/offline/db";

/** Deletes the account after the user types DELETE, then clears everything this phone kept offline. */
export function DeleteAccountButton() {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="w-full py-2 text-sm text-muted underline">
        Delete my account
      </button>
    );
  }

  return (
    <section className="card space-y-3 border-coral p-4">
      <h2 className="font-semibold">Delete your account?</h2>
      <p className="text-sm text-muted">
        This permanently deletes your check-ins, photos, want-to-try list and friends. It can&apos;t be undone. Download
        your diary first if you want a copy. Tins you added stay in the catalog, without your name.
      </p>
      <label className="block text-sm">
        Type <strong>DELETE</strong> to confirm
        <input value={typed} onChange={(e) => setTyped(e.target.value)} className="field mt-1" autoCapitalize="characters" />
      </label>
      {error && <p className="text-sm text-coral">{error}</p>}
      <div className="flex gap-2">
        <button type="button" onClick={() => setOpen(false)} className="btn-ghost flex-1" disabled={busy}>
          Cancel
        </button>
        <button
          type="button"
          disabled={typed.trim().toUpperCase() !== "DELETE" || busy}
          onClick={async () => {
            setBusy(true);
            setError(null);
            const result = await deleteAccount();
            if (result.error) {
              setError(result.error);
              setBusy(false);
              return;
            }
            try {
              await clearEverything();
            } catch {
              // No offline storage in this browser.
            }
            // A full load, so nothing from the deleted session stays in memory.
            // eslint-disable-next-line @next/next/no-location-assign-relative-destination
            window.location.href = "/login?deleted=1";
          }}
          className="btn flex-1 bg-coral text-white disabled:opacity-50"
        >
          {busy ? "Deleting…" : "Delete forever"}
        </button>
      </div>
    </section>
  );
}
