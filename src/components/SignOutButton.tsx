"use client";

import { signOut } from "@/app/actions";
import { clearCatalog, getPending } from "@/lib/offline/db";

/** Signs out, first removing the phone's offline copy of the catalog and saved barcodes. */
export function SignOutButton() {
  return (
    <form
      action={async () => {
        try {
          const waiting = (await getPending()).length;
          if (
            waiting &&
            !confirm(
              `${waiting === 1 ? "1 check-in hasn't" : `${waiting} check-ins haven't`} uploaded yet. It stays on this phone and uploads next time you sign in here. Sign out anyway?`,
            )
          ) {
            return;
          }
          await clearCatalog();
        } catch {
          // No offline storage in this browser; nothing to clear.
        }
        await signOut();
      }}
    >
      <button className="btn-ghost w-full">Sign out</button>
    </form>
  );
}
