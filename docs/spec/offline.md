# Offline (PWA) — specification

**Scope.** What afishionado keeps on the phone so tins can be looked up and checked in with no connection, and how
that data gets back to the server. Covers `src/lib/offline/db.ts` (IndexedDB storage), `src/lib/offline/sync.ts`
(catalog refresh, upload queue, network detection), `public/sw.js` (service worker), `src/components/OfflineSync.tsx`
(background sync in the signed-in app, service-worker registration), `src/components/OfflineApp.tsx` and
`src/app/offline/page.tsx` (the `/offline` page), plus the offline parts of `src/components/CheckinForm.tsx`
(queuing a new check-in), `src/components/SignOutButton.tsx` (clearing on sign-out) and the proxy matcher in
`src/proxy.ts` as it affects `/sw.js` and `/offline`.

Terms: the **catalog** is the phone's copy of every tin plus a summary of the signed-in person's history with each;
the **queue** is check-ins saved on the phone that have not reached the server; **scans** are barcodes scanned offline
that were not in the catalog; **meta** records whose catalog it is.

## §1 What is stored on the phone

**OFF-1.1** Data lives in one IndexedDB database `afishionado-offline`, version 1, with object stores `tins` (keyed by
tin `id`), `pending` (queued check-ins, keyed by `id`), `scans` (keyed by barcode `code`) and `meta` (a single record
under the key `"meta"`).

**OFF-1.2** On a phone with nothing saved, meta is `null` and there are no tins, queued check-ins or scans.

**OFF-1.3** Saving a catalog replaces every saved tin and the meta record in a single transaction; tins from the
previous catalog do not survive. Meta holds `userId`, `catalogAt` (ISO time) and `defaultVisibility`.

**OFF-1.4** A queued check-in stores `id, userId, productId, tinLabel, rating, note, location, triedOn, visibility,
photo, thumb, savedAt` and optionally `lastError`. Photo and thumbnail are stored as Blobs and read back intact. A
queued check-in can be updated in place and removed by id.

**OFF-1.5** Scans are stored once per barcode: saving the same code again replaces the earlier entry (including its
`userId`). A scan can be removed by code.

**OFF-1.6** Clearing the catalog (used on sign-out) removes tins, scans and meta but keeps every queued check-in.

**OFF-1.7** Clearing everything (used when the account is deleted) removes tins, scans, meta and queued check-ins.

**OFF-1.8** Changes to offline data are announced with the window event `afishionado:offline-changed`, so open pages
can refresh their counts.

## §2 Refreshing the catalog

**OFF-2.1** All products except hidden ones (`status` `rejected`, which admins can otherwise read) are
downloaded in pages of 1000 rows (`range(0, 999)`, `range(1000, 1999)`, …, ordered by `id`) until a page has
fewer than 1000 rows. The user's check-ins and wishlist are paged the same way.

**OFF-2.2** Each saved tin has the product's `id`, `name`, brand name (`""` if it has no brand), `species`,
`subspecies`, `packings` (the product's `packings` list, else its older single `packing` value as a one-item list,
else `[]`) and `barcode`.

**OFF-2.3** Each tin also carries the signed-in user's own history: `count` = number of their check-ins of that tin;
`lastRating` (as a number) and `lastTriedOn` from their most recent check-in (ordered by `tried_on` then `created_at`,
newest first). With no check-ins: `count` 0, `lastRating` and `lastTriedOn` `null`. Only the user's own check-ins
(`user_id = <user>`) are read.

**OFF-2.4** `wanted` is true exactly for tins on the user's own want-to-try list.

**OFF-2.5** Meta records the user id, the time of the refresh, and the user's profile `default_visibility`, falling
back to `"friends"` when there is none. A successful refresh announces a change (OFF-1.8).

**OFF-2.6** If no products come back (usually a lapsed session), the copy already on the phone is kept unchanged and
no change is announced.

**OFF-2.7** If any query fails, the refresh throws and the saved copy is untouched.

## §3 Saving a check-in with no connection

**OFF-3.1** An error counts as "no connection" (rather than the server refusing) when the device reports it is
offline, or it is a `TypeError` (failed `fetch`), or its name is `AuthRetryableFetchError`, or its status is `0`, or
its message matches "failed to fetch", "network", "load failed" or "fetch failed" (any case). Anything else, e.g. a
Postgres error, is not.

**OFF-3.2** The signed-in user is read from the saved session; no session, or a failure reading it, means nobody.

**OFF-3.3** For queuing, the owner of a check-in is the session user, or, if there is none (an expired session can't
refresh offline), the owner of the saved catalog (meta `userId`), or nobody.

**OFF-3.4** The site counts as reachable only when `GET /robots.txt?ping=<now ms>` (no-store, 5 s timeout) answers
OK. When the device says it is offline, no request is made and the answer is "unreachable".

**OFF-3.5** Saving a **new** check-in while the device is offline does not contact the server: it is added to the
queue with a phone-chosen UUID, the owner (OFF-3.3), the tin label, rating, trimmed note and location (empty →
`null`), date, visibility, the resized photo (1600 px) and thumbnail (800 px), and `savedAt` = now. A change is
announced and the form's `onQueued` callback runs.

**OFF-3.6** A new check-in whose save fails with a network error part-way (OFF-3.1) is queued the same way.

**OFF-3.7** Without an `onQueued` callback, the app then goes to `/offline?queued=1` with a full page load (so the
service worker can serve the saved offline page).

**OFF-3.8** With a lapsed session, the check-in is still queued, for the owner of the saved catalog.

**OFF-3.9** When nobody is known to the phone (no session, no catalog), nothing is queued and the form shows
"You're offline. Sign in once while you're online so check-ins can be saved for later."

**OFF-3.10** When the browser cannot store the check-in, the form shows "You're offline, and this browser can't save
check-ins for later. Try again when you're back online."

**OFF-3.11** A refusal from the server (not a network error) is shown as the server's message and nothing is queued.

**OFF-3.12** Editing an existing check-in is never queued: with no connection the form shows "You're offline. Changes
to a check-in need a connection, so try again when you're back online."

## §4 Uploading the queue

**OFF-4.1** Uploading a queued check-in inserts a `checkins` row with the phone-chosen `id`, `product_id`, `rating`,
`note`, `location`, `tried_on`, `visibility`, `photo_path` and `thumb_path` (both `null` without a photo; no storage
upload is made then).

**OFF-4.2** When a check-in has both a photo and a thumbnail, they are uploaded (content type `image/jpeg`) to the
`checkin-photos` bucket at `<userId>/<id>.jpg` and `<userId>/<id>_thumb.jpg`, and those paths are stored on the row.

**OFF-4.3** Uploading is safe to repeat: an upload error saying the file "already exists" and an insert error with
code `23505` (row already there) both count as success.

**OFF-4.4** Any other storage upload error stops that check-in before its row is inserted.

**OFF-4.5** An upload run handles only the given user's queued check-ins, oldest `savedAt` first; each one that
succeeds is removed from the queue. The run returns `{ uploaded, waiting }`, where `waiting` is the number of queued
check-ins left on the phone (any user). A change is announced when at least one was uploaded.

**OFF-4.6** A check-in the server rejects (not a network error) stays queued with `lastError` set to the error
message, and the run continues with the next one.

**OFF-4.7** A network error stops the run: that check-in and all later ones stay queued, without `lastError`.

**OFF-4.8** Check-ins with a `lastError` are tried again on every run and leave the queue once they succeed.

**OFF-4.9** A run that uploads nothing does not announce a change.

**OFF-4.10** Calls made while a run is in progress share that run (same result, nothing uploaded twice); a call after
it finishes starts a new run.

**OFF-4.11** Photos of a queued check-in are uploaded under the uploading user's folder (OFF-4.2 paths).

## §5 Background sync in the signed-in app (`OfflineSync`)

**OFF-5.1** The service worker is registered as `/sw.js?v=<NEXT_PUBLIC_BUILD_ID>` only in production builds and only
in browsers that support service workers; a failed registration is ignored.

**OFF-5.2** On opening the signed-in app (when online and signed in), the user's queue is uploaded (§4); if anything
was uploaded, the page data is refreshed (`router.refresh()`) and the catalog is refreshed.

**OFF-5.3** The catalog is refreshed when there is none, when it belongs to a different user, when it is more than
15 minutes old, or when something was just uploaded; otherwise it is left alone.

**OFF-5.4** When the device is offline, or nobody is signed in, no upload or refresh is attempted. Storage or network
failures during sync are swallowed (tried again next time).

**OFF-5.5** Sync runs again when the browser fires `online` and when the page becomes visible.

**OFF-5.6** While check-ins are queued, a banner reads "1 check-in is saved on this phone, waiting to upload." or
"N check-ins are saved on this phone, waiting to upload." and links to `/offline`. With nothing queued and no scans,
nothing is rendered.

**OFF-5.7** Each saved scan of the catalog owner is offered as "You scanned <code> offline. Look it up now." linking
to `/scan/<code>?for=checkin`; following the link forgets the scan.

**OFF-5.8** The banner updates whenever offline data changes (OFF-1.8).

**OFF-5.9** `OfflineSync` is rendered at the top of every signed-in screen (the `(app)` layout).

## §6 Service worker (`public/sw.js`)

**OFF-6.1** The worker's version is the `v` query parameter of its script URL, or `dev` without one. It uses two
caches, `shell-<version>` and `assets-<version>`.

**OFF-6.2** On install it fetches `/offline` with `cache: "no-store"` and saves it in the shell cache; it then saves in
the assets cache every `/_next/static/…` path found in that HTML (including paths that only appear escaped inside
inline script data), plus `/zxing/zxing_reader.wasm` and `/icons/icon-192.png`; then it activates immediately
(`skipWaiting`).

**OFF-6.3** Install fails ("Couldn't fetch /offline") if `/offline` does not answer OK. A build file that fails to
download does not fail the install.

**OFF-6.4** On activate it deletes every cache other than its own two and takes control of open pages
(`clients.claim`).

**OFF-6.5** Non-GET requests, requests to other origins, and same-origin requests that are neither page navigations
nor assets (OFF-6.9) are not intercepted.

**OFF-6.6** Page navigations go to the network first and use the network response when there is one.

**OFF-6.7** When a navigation fails (no connection): a request for `/offline` (any query string) gets the saved
`/offline` page; any other page gets a `302` redirect to `/offline`.

**OFF-6.8** When a navigation fails and no `/offline` page is saved, the response is a network error.

**OFF-6.9** Assets (paths under `/_next/static/`, `/zxing/`, `/icons/`) are served cache-first; on a miss they are
fetched, and saved to the assets cache only if the response is OK.

**OFF-6.10** `/sw.js`, `/robots.txt`, build files, `/zxing/` and `/icons/` bypass the sign-in proxy entirely, and
`/offline` is a public page, so a signed-out phone can load the worker, the reachability ping and the offline page.

## §7 The `/offline` page (`OfflineApp`)

**OFF-7.1** `/offline` has the title "afishionado · offline", is not indexed by search engines, and renders the
offline app. It renders nothing until offline storage has been read. It also registers the service worker (OFF-5.1).

**OFF-7.2** With no saved catalog it shows "Nothing saved on this phone yet." and explains "Open afishionado once
while you're online and signed in, and the tin catalog will be saved here for next time you're offline."; scanning and
search are not offered.

**OFF-7.3** While unreachable, a badge reads "Offline" and the page says "No connection right now. You can still look
up tins and check in. Check-ins are saved on this phone and upload to your diary by themselves once you're back
online." When the device reports offline, no reachability request is made.

**OFF-7.4** The badge reads "Online" only when the site answers (OFF-3.4) — Wi-Fi alone is not enough. Online, the
page says "You're online." with an "Open my diary" link to `/`. The `offline` browser event switches the badge back to
"Offline".

**OFF-7.5** The search box ("Search N saved tins") shows tins for which every whitespace-separated word of the query
appears (case-insensitive) in the tin's brand, name, fish label (e.g. "tuna (albacore)") or packed-in values (including
the older single value). Each result shows brand and name, plus the user's last rating as "4.5★", or "⭐" when the
tin is wanted and unrated. A query with no matches shows "No saved tins match “<query>”."; a blank query shows no
results.

**OFF-7.6** At most 30 search results are shown.

**OFF-7.7** Below the search: "Catalog saved today at <time>." when saved today, else "Catalog saved on <Mon D>.".

**OFF-7.8** Opening a tin shows its brand, name and fish summary; if the user has had it, "You've had this once." /
"You've had this N times." with their last rating (stars and number) and "· last on <date>"; and, if any are queued,
"1 check-in for this tin waiting to upload." / "N check-ins for this tin waiting to upload.". "‹ Back" returns home.

**OFF-7.9** A tin the user hasn't had shows "New to you. You haven't checked this one in yet."; a wanted tin shows
"⭐ It's on your want-to-try list.".

**OFF-7.10** "Check in this tin" opens the check-in form with the user's default visibility from meta. A check-in
saved there while offline is queued (§3), and the page returns home with the notice "Saved on this phone. It'll
upload to your diary when you're back online." and lists it under "Waiting to upload".

**OFF-7.11** Opening `/offline?queued` shows the same notice.

**OFF-7.12** "Scan a barcode" opens the scanner. A scanned code matching a saved tin's barcode — including the UPC-A /
EAN-13 forms of the same code — opens that tin.

**OFF-7.13** A scan that isn't a product barcode (not 8–14 digits) closes the scanner and shows "That doesn't look
like a product barcode."

**OFF-7.14** A valid barcode not in the catalog is saved as a scan for the catalog owner, and the page shows
"Barcode <code> isn't in the tins saved on this phone." with a note that it will be offered for lookup when online.
Saved scans are listed under "Barcodes to look up later"; while offline each has a "Remove" button that forgets it.

**OFF-7.15** While online, each saved scan has a "Look up" link to `/scan/<code>?for=checkin`; following it forgets
the scan.

**OFF-7.16** "Waiting to upload" lists queued check-ins newest first, each with its tin label (or "A tin"), "<rating
to 1 dp>★ · <date>", and the photo thumbnail when there is one. A check-in whose upload failed shows "Couldn't upload:
<error>" and a "Delete" button; deleting asks "Delete this check-in from the phone? It hasn't been uploaded, so it'll
be gone." and removes it only if confirmed.

**OFF-7.17** On opening, if the site is reachable and someone is signed in, the page uploads that user's queue, shows
"Uploaded 1 check-in to your diary." / "Uploaded N check-ins to your diary." when any went up, refreshes the catalog
and preloads the barcode reader for offline use.

**OFF-7.18** The same upload runs when the browser fires `online`.

**OFF-7.19** Online with check-ins still queued, the page says "Some check-ins haven't uploaded yet." (or "Uploading
your saved check-ins…" while a run is in progress) and offers "Retry upload", which runs the upload again.

**OFF-7.20** If nobody is signed in, nothing is uploaded or refreshed and the queue stays.

## §8 Another person on the same phone

**OFF-8.1** Signing out first warns when check-ins are queued — "1 check-in hasn't uploaded yet. It stays on this phone
and uploads next time you sign in here. Sign out anyway?" (or "N check-ins haven't …") — and cancelling keeps the
person signed in. Otherwise it clears the catalog, scans and meta (OFF-1.6), keeps the queue, and signs out. With
nothing queued, it signs out without asking.

**OFF-8.2** When a different person signs in, the saved catalog (including per-tin history and wanted flags) is
replaced with theirs (OFF-5.3).

**OFF-8.3** Scans saved by someone other than the catalog owner are not shown (banner or offline page).

**OFF-8.4** Check-ins queued by one person are never uploaded under another's account; they wait on the phone and go
up when their owner next signs in.

**OFF-8.5** The waiting banner and the offline page's "Waiting to upload" list show only the current person's queued
check-ins: those queued by the person whose catalog is saved on the phone (the signed-in person once the
catalog refreshes), the same rule as for saved scans.

## Fixed bugs

Both were found by these tests and fixed on 2026-12-16; the tests now guard against them returning.

- **OFF-3.9 / OFF-3.10 (offline device).** `CheckinForm.submit` mapped every error to the edit-only
  message whenever `isNetworkError(err)` was true, which is always the case while `navigator.onLine` is
  false, so a new check-in on an offline phone never showed "Sign in once…" or "this browser can't save…".
- **OFF-8.5.** `OfflineSync` and `OfflineApp` did not filter queued check-ins by user, so a second
  person on the same phone saw the first person's queued check-ins, with photo thumbnails, and could
  delete failed ones.

## Traceability

| Requirement | Test file(s) |
|---|---|
| OFF-1.1 – OFF-1.8 | tests/offline/db.test.ts |
| OFF-2.1 – OFF-2.7 | tests/offline/sync.test.ts |
| OFF-3.1 – OFF-3.4 | tests/offline/sync.test.ts |
| OFF-3.5 – OFF-3.12 | tests/offline/CheckinForm.offline.test.tsx |
| OFF-4.1 – OFF-4.11 | tests/offline/sync.test.ts |
| OFF-5.1 – OFF-5.8 | tests/offline/OfflineSync.test.tsx |
| OFF-5.9 | tests/screens/public.test.tsx (the `(app)` layout test, shared with SCR-1) |
| OFF-6.1 – OFF-6.10 | tests/offline/sw.test.ts |
| OFF-7.1 – OFF-7.20 | tests/offline/OfflineApp.test.tsx |
| OFF-8.1, OFF-8.2 | tests/offline/isolation.test.tsx |
| OFF-8.3 | tests/offline/OfflineSync.test.tsx, tests/offline/OfflineApp.test.tsx |
| OFF-8.4 | tests/offline/isolation.test.tsx, tests/offline/OfflineApp.test.tsx |
| OFF-8.5 | tests/offline/OfflineSync.test.tsx, tests/offline/OfflineApp.test.tsx |

Not automated anywhere in this area: the real camera scanner (replaced by a stub), real Cache Storage / service-worker
lifecycle in a browser (the worker runs in a fake `ServiceWorkerGlobalScope`), and the 5 s timeout of the
reachability ping.
