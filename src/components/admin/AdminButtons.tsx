"use client";

import { useState, useTransition } from "react";
import {
  clearDisplayName,
  deleteBrand,
  deleteReportedCheckin,
  deleteTin,
  dismissReport,
  mergeBrands,
  mergeTins,
  removeCheckinNote,
  removeCheckinPhoto,
  setTinHidden,
} from "@/app/admin-actions";

type Result = { error?: string } | void;

/**
 * A button that runs one admin action, after a window.confirm when `confirmText` is set. Shows the
 * action's `{ error }` under the button. Actions that succeed usually redirect or revalidate.
 */
function ActionButton({
  label,
  pendingLabel,
  confirmText,
  run,
  disabled,
  className = "btn-ghost w-full",
}: {
  label: string;
  pendingLabel: string;
  confirmText?: string;
  run: () => Promise<Result>;
  disabled?: boolean;
  className?: string;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");
  return (
    <div className="space-y-1.5">
      <button
        type="button"
        disabled={disabled || pending}
        className={`${className} disabled:opacity-50`}
        onClick={() => {
          if (confirmText && !confirm(confirmText)) return;
          setError("");
          startTransition(async () => {
            const result = await run();
            if (result?.error) setError(result.error);
          });
        }}
      >
        {pending ? pendingLabel : label}
      </button>
      {error && <p className="rounded-xl bg-coral/10 p-3 text-sm text-coral">{error}</p>}
    </div>
  );
}

const danger = "w-full py-3 text-sm font-semibold text-coral";

export function HideTinButton({ id, hidden }: { id: string; hidden: boolean }) {
  return (
    <ActionButton
      label={hidden ? "Show tin to everyone" : "Hide tin"}
      pendingLabel="Saving…"
      run={() => setTinHidden(id, !hidden)}
    />
  );
}

export function DeleteTinButton({ id, checkinCount }: { id: string; checkinCount: number }) {
  if (checkinCount > 0) {
    return (
      <div className="space-y-1.5">
        <button type="button" disabled className={`${danger} disabled:opacity-50`}>
          Delete tin
        </button>
        <p className="text-center text-sm text-muted">
          This tin has {checkinCount} check-in{checkinCount === 1 ? "" : "s"}, so it can&apos;t be deleted. Merge it
          into another tin or hide it instead.
        </p>
      </div>
    );
  }
  return (
    <ActionButton
      label="Delete tin"
      pendingLabel="Deleting…"
      confirmText="Delete this tin for everyone? Anyone who wants to try it loses it from their list. This can't be undone."
      run={() => deleteTin(id)}
      className={danger}
    />
  );
}

export function MergeTinButton({ fromId, intoId, intoLabel }: { fromId: string; intoId: string; intoLabel: string }) {
  return (
    <ActionButton
      label="Merge into this"
      pendingLabel="Merging…"
      confirmText={`Merge this tin into "${intoLabel}"? Its check-ins and want-to-try entries move there and this tin is deleted. This can't be undone.`}
      run={() => mergeTins(fromId, intoId)}
      className="btn-ghost shrink-0 px-3 py-2 text-sm"
    />
  );
}

export function DeleteBrandButton({ id, tinCount }: { id: string; tinCount: number }) {
  if (tinCount > 0) {
    return (
      <div className="space-y-1.5">
        <button type="button" disabled className={`${danger} disabled:opacity-50`}>
          Delete brand
        </button>
        <p className="text-center text-sm text-muted">
          This brand has {tinCount} tin{tinCount === 1 ? "" : "s"}, so it can&apos;t be deleted. Merge it into another
          brand instead.
        </p>
      </div>
    );
  }
  return (
    <ActionButton
      label="Delete brand"
      pendingLabel="Deleting…"
      confirmText="Delete this brand? This can't be undone."
      run={() => deleteBrand(id)}
      className={danger}
    />
  );
}

/** Picks another brand from a list and merges this one into it. */
export function MergeBrandForm({ fromId, brands }: { fromId: string; brands: { id: string; name: string }[] }) {
  const [into, setInto] = useState("");
  const target = brands.find((b) => b.id === into);
  return (
    <div className="space-y-3">
      <label className="block space-y-1.5">
        <span className="text-sm font-semibold">Merge into</span>
        <select className="field" value={into} onChange={(e) => setInto(e.target.value)}>
          <option value="">Choose a brand…</option>
          {brands
            .filter((b) => b.id !== fromId)
            .map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
        </select>
      </label>
      <ActionButton
        label="Merge brand"
        pendingLabel="Merging…"
        disabled={!target}
        confirmText={`Merge this brand into "${target?.name ?? ""}"? Its tins move there and this brand is deleted. This can't be undone.`}
        run={() => mergeBrands(fromId, into)}
      />
    </div>
  );
}

/** What can be done about one report. Buttons for parts that are already gone are left out. */
export function ReportActions({
  reportId,
  checkinId,
  userId,
  hasPhoto,
  hasNote,
  hasName,
}: {
  reportId: string;
  checkinId: string | null;
  userId: string | null;
  hasPhoto: boolean;
  hasNote: boolean;
  hasName: boolean;
}) {
  const small = "btn-ghost w-full px-3 py-2 text-sm";
  return (
    <div className="grid grid-cols-2 gap-2">
      {checkinId && hasPhoto && (
        <ActionButton
          label="Remove photo"
          pendingLabel="Removing…"
          confirmText="Remove this check-in's photo? This can't be undone."
          run={() => removeCheckinPhoto(checkinId)}
          className={small}
        />
      )}
      {checkinId && hasNote && (
        <ActionButton
          label="Remove note"
          pendingLabel="Removing…"
          confirmText="Remove this check-in's note? This can't be undone."
          run={() => removeCheckinNote(checkinId)}
          className={small}
        />
      )}
      {userId && hasName && (
        <ActionButton
          label="Clear name"
          pendingLabel="Clearing…"
          confirmText="Clear this person's display name? They can choose a new one."
          run={() => clearDisplayName(userId)}
          className={small}
        />
      )}
      {checkinId && (
        <ActionButton
          label="Delete check-in"
          pendingLabel="Deleting…"
          confirmText="Delete this check-in and its photo? This can't be undone."
          run={() => deleteReportedCheckin(checkinId)}
          className={`${small} text-coral`}
        />
      )}
      <ActionButton
        label="Dismiss report"
        pendingLabel="Dismissing…"
        run={() => dismissReport(reportId)}
        className={small}
      />
    </div>
  );
}
