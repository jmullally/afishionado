# Spec: UI components

Scope: the shared React components in `src/components/`, except `OfflineApp.tsx` and `OfflineSync.tsx`
(covered by the offline spec). Files covered: `StarInput`, `Stars`, `CheckinForm`, `AddTinForm`,
`TinSearch`, `TinRow`, `CheckinCard`, `BadgeGrid`, `WishlistButton`, `ToastButton`, `ReportButton`,
`AddFriendForm`, `FriendActions`, `InviteLink`, `DeleteCheckinButton`, `DeleteAccountButton`,
`SignOutButton`, `SharePhotoButton`, `ShareCardButton`, `ExportButton`, `ScanButton`, `BarcodeScanner`,
`LoginForm`, `BottomNav`, `PageHeader`, `Logo`, `NativeShell`, and the admin components in
`src/components/admin/`: `TinEditForm`, `BrandEditForm`, `AdminButtons` (`HideTinButton`, `DeleteTinButton`,
`MergeTinButton`, `DeleteBrandButton`, `MergeBrandForm`, `ReportActions`). `AdminTinRow` and `queries.ts` are
covered through the admin screens (SCR-18).

The components call server actions (`@/app/actions`, `@/app/social-actions`, `@/app/admin-actions`), the browser Supabase
client, and helpers in `@/lib` (offline storage, native bridges, sharing, image resizing). This spec
describes what the user sees and what each component passes to those boundaries. It does not cover
how the boundaries behave.

## §1 Star ratings

**UI-1.1** `StarInput` renders a radio group labelled "Rating" with ten buttons. Their accessible names
are "0.5 stars", "1 stars", "1.5 stars" … "5 stars", in that order. All of them are `type="button"`,
so they never submit a surrounding form.

**UI-1.2** Clicking the left-half button of star *n* (1–5) calls `onChange(n − 0.5)`. Clicking the
right-half button calls `onChange(n)`.

**UI-1.3** Keyboard: each half-star button can be focused with Tab, in ascending order, and Enter or
Space picks its value. There is no arrow-key handling.

**UI-1.4** The current value is shown beside the stars with one decimal place ("3.5", "5.0"). A value of
0 is shown as "–".

**UI-1.5** Star *n* is drawn 100% gold when value ≥ *n*, 50% when value ≥ *n* − 0.5, and 0% otherwise.

**UI-1.6** `Stars` (read-only) has the accessible label "`<rating>` out of 5". Its gold overlay is
`rating / 5 × 100%` wide, clamped to 0–100%, and hidden from assistive technology. `size` is a text-size
class and defaults to `text-base`.

## §2 Check-in form (`CheckinForm`)

**UI-2.1** For a new check-in: no rating ("–"), empty "Tasting notes" and "Where", "When" set to today's
local date (with `max` = today, and required), and the audience set to `defaultVisibility` (default
"friends"). The submit button reads "Save check-in".

**UI-2.2** When editing (`existing` given), every field starts from the saved check-in: rating, note,
location, date and audience. The saved photo's signed URL is shown as the preview (alt "Selected photo").
The submit button reads "Save changes".

**UI-2.3** Saving with no rating shows "Tap the stars to give it a rating." and sends nothing.

**UI-2.4** "Who can see it" has two toggle buttons, "👥 Friends" and "🔒 Only me". `aria-pressed`
marks the selected one.

**UI-2.5** With no photo, two pickers are shown: "Take a photo" (file input, `accept="image/*"`,
`capture="environment"`) and "Choose from library" (`accept="image/*"`, no `capture`). Picking a file
replaces the pickers with a preview of it (a local object URL) and a "Remove" button. "Remove" brings
back the pickers and frees any local object URL.

**UI-2.6** While saving, the submit button reads "Saving…" and is disabled. If saving fails, the button
is enabled again.

**UI-2.7** New check-in, online: the form generates a fresh UUID, calls
`saveNewCheckin(supabase, userId, entry)`, then goes to `/checkins/<id>` and refreshes. The entry is
`{ id, productId, rating, note, location, triedOn, visibility, photo, thumb }`. Note and location are
trimmed, and blank values become `null`. A picked photo is resized twice: a full copy (default size) and
a thumbnail (`resizeImage(file, 800, 0.75)`). With no photo, both `photo` and `thumb` are `null`.

**UI-2.8** If there is no signed-in user, new or edit, the form shows "You've been signed out. Sign in
again."

**UI-2.9** New check-in, non-network error: the error's message is shown, or "Something went wrong
saving your check-in." if it has none. If a photo was part of the save, `<user>/<id>.jpg` and
`<user>/<id>_thumb.jpg` are removed from the `checkin-photos` bucket. Nothing is queued.

**UI-2.10** New check-in with no connection: this means `navigator.onLine` is false, or the save fails
with a network error. The entry is queued on the phone (`queueCheckin`) together with `userId` (from
`sessionUserId`), `tinLabel` and `savedAt` (ISO time). The form then calls `announceChange()`. If
`onQueued` was given, it is called. Otherwise the page loads `/offline?queued=1` with a full page load.
After a network error, no photo clean-up is attempted.

**UI-2.11** Offline with no known user (no session and no stored offline user): the form shows "You're
offline. Sign in once while you're online so check-ins can be saved for later."

**UI-2.12** Offline when the browser can't store the check-in (`queueCheckin` rejects): the form shows
"You're offline, and this browser can't save check-ins for later. Try again when you're back online."

These two messages show whether the phone reports offline or the request fails while it reports
online; the edit-only message of UI-2.16 is never used for a new check-in. (Fixed 2026-12-16: it
used to replace both whenever `navigator.onLine` was false.)

**UI-2.13** Editing: the form updates the `checkins` row with `id = existing.id`, setting
`{ rating, note, location, tried_on, visibility, photo_path, thumb_path }` (note and location trimmed,
blank → null), then goes to `/checkins/<id>` and refreshes. Photo handling:
- Photo untouched: the saved `photo_path`/`thumb_path` are kept and nothing is uploaded or deleted.
  This holds even when the saved photo's signed URL failed to load and no preview is shown.
- Photo removed: both paths become `null`. After the update succeeds, the old files are deleted.
- Photo replaced: the full image and the thumbnail are uploaded to `<user>/<uuid>.jpg` and
  `<user>/<uuid>_thumb.jpg` with `contentType: "image/jpeg"`, and the new paths are saved. After the
  update succeeds, the old files are deleted.
Edits never go through the offline queue.

**UI-2.14** Editing, upload failure: any files that were uploaded are removed, the upload error's
message is shown, and the row is not updated.

**UI-2.15** Editing, update failure: the newly uploaded files are removed, the old photo is kept, and
the error's message is shown.

**UI-2.16** Editing, network error: the form shows "You're offline. Changes to a check-in need a
connection, so try again when you're back online."

## §3 Add a tin (`AddTinForm`)

**UI-3.1** The form has these fields:
- "Brand": required, pre-filled from `defaults.brand`, with suggestions from `brands` (datalist).
- "Tin name": required, pre-filled from `defaults.name`.
- "Fish": required select. Its first option, "Choose…", is disabled. The other options are `SPECIES`.
- "Kind": optional select.
- "Packed in": a group of checkboxes, one for each value of `PACKINGS`.
- "Size": a number input with `min` 1, pre-filled from `defaults.sizeG`.
The submit button reads "Add tin and check in".

**UI-3.2** "Kind" is disabled, showing "—", until a fish with kinds is chosen. It then offers "Not sure"
(empty value) followed by that fish's kinds (`SUBSPECIES`). Changing the fish resets the kind to empty.
A fish with no kinds (e.g. cockles) leaves "Kind" disabled.

**UI-3.3** The packed-in options toggle independently, so several can be chosen. Each chip shows its
state with `data-active`. Every checked option is submitted as a `packings` value.

**UI-3.4** When `defaults.barcode` is set, the form shows "Barcode `<code>` will be saved with this
tin." and submits a hidden `barcode` field. Without a barcode, neither appears.

**UI-3.5** Submitting calls the `addTin` action with the form data: `brand`, `name`, `species`,
`subspecies`, every checked `packings` value, `size_g` and `barcode`. While pending, the button reads
"Saving…" and is disabled. An `error` returned by the action is shown. The browser blocks submitting
while a required field is empty.

## §4 Tin search (`TinSearch`, `TinRow`)

`TinSearch` is an async server component.

**UI-4.1** It queries `products` (with brand), leaving out hidden tins (`status` `rejected`, which admins
can otherwise read), ordered by name, with a limit of 80. If a fish is given,
it filters on `species`. If `kind` is a valid kind of that fish, it also filters on `subspecies`. Any
other `kind` is ignored.

**UI-4.2** A search term is first cleaned: the characters `% , ( ) * " \` are replaced by spaces and the
result is trimmed. A non-empty term looks up brands with `name ilike %term%`. It then matches products
where name, species or subspecies `ilike %term%`, or whose `brand_id` is one of the matched brands. The
brand clause is left out when no brand matches. A term that is empty after cleaning adds no filter.

**UI-4.3** Results are sorted by brand name, then by tin name.

**UI-4.4** The search form submits (GET) to `basePath`. It has a `q` search box (placeholder "Search
brand, tin or fish…", pre-filled), hidden `species` and `kind` fields when they are set, and a "Go"
button. It also has a "Scan a barcode" button, except when linking a barcode. When linking a barcode in
check-in mode, it also has a hidden `for=checkin` field.

**UI-4.5** A row of fish chips shows "All" followed by every fish. Each chip links to `basePath` with
the current `q` kept, plus `species` (and `for=checkin` when linking a barcode in check-in mode). The
current fish, or "All" when none is chosen, has `data-active="true"`.

**UI-4.6** When the chosen fish has kinds, a second row shows "All `<fish>`" followed by each kind,
linking with `species` and `kind`. The current kind, or "All `<fish>`" when none is chosen, is active.
The row is absent when no fish is chosen or the fish has no kinds.

**UI-4.7** Where each result links to:
- When linking a barcode: `/scan/<code>/link?product=<id>`, plus `&for=checkin` in check-in mode.
- Otherwise, in check-in mode: `/checkin/new?product=<id>`.
- Otherwise (browse mode): `/tins/<id>`.

**UI-4.8** Unless a barcode is being linked, a footer reads "No tins match." when there are no results,
and "Can't find your tin?" otherwise. It has an "Add a new tin" link to `/tins/new`, with
`?name=<URL-encoded q>` when there is a search term.

**UI-4.9** `TinRow` shows the brand, the tin name and the fish summary (e.g. "tuna (albacore) · olive
oil, spicy"). It appends " · added by you" for pending tins. It links to `href`, or to `/tins/<id>` when
no `href` is given.

## §5 Lists: check-in cards and badges

**UI-5.1** `CheckinCard` links to `/checkins/<id>`. It shows the brand, the tin name, the formatted date
(e.g. "Dec 1, 2026") and a read-only star rating.

**UI-5.2** With `owner` (a friend's check-in), the card has a header with the owner's upper-case initial
and name. Without `owner`, there is no header.

**UI-5.3** The card shows the thumbnail (`thumb_url`), the note, and "📍 `<location>`" when each is
present.

**UI-5.4** The card shows "🥂 `<n>`" when `toasts` > 0. It shows "🔒" only for the viewer's own
(no `owner`) private check-ins.

**UI-5.5** `BadgeGrid` lists only the earned badges by default. Each one shows its name and description
and has the description as a tooltip. With nothing to list, it shows "No badges yet.".

**UI-5.6** With `showLocked`, `BadgeGrid` lists every badge (`ALL_BADGES`) and greys out the ones not
earned (`opacity-50 grayscale`).

## §6 Social and list actions

**UI-6.1** `WishlistButton` reads "★ Want to try" when the tin is saved and "☆ Want to try" when it is
not. A tap flips the label at once (optimistic) and calls `toggleWishlist(productId, <state before the
tap>)`.

**UI-6.2** `ToastButton` reads "🥂 Toast" or "🥂 Toasted" and shows "· `<count>`" when count > 0.
`aria-pressed` reflects whether the user has toasted. A tap flips the state at once and adds or removes
1 from the count, then calls `toggleToast(checkinId, <state before the tap>)`.

**UI-6.3** `ReportButton` ("Report this check-in") prompts "What's wrong with this check-in?
(optional)". If the prompt is cancelled, nothing happens. Otherwise, including with an empty reason, it
calls `reportCheckin(checkinId, userId, reason)` and is replaced by "Thanks, we'll take a look.".

**UI-6.4** `AddFriendForm` has a required email input ("Friend's email") and an "Add" button, which
shows "…" and is disabled while pending. It submits to `addFriendByEmail`. It shows the returned
`error`, or "Friend request sent to `<sent>`." on success.

**UI-6.5** `FriendActions` depends on the relationship:
- `self`: nothing.
- `blocked`: "Unblock" (`unblockUser`).
- `none`: "Add friend" (`addFriend`) and "Block".
- `received`: "Accept" (`addFriend`), "Decline" (`removeFriend`) and "Block".
- `sent`: "Request sent · Cancel" (`removeFriend`) and "Block".
- `friends`: "Friends ✓ · Unfriend" (`removeFriend`) and "Block".
"Block" calls `blockUser`. Every action receives the profile's user id first.

**UI-6.6** `InviteLink` shows the URL and a "Share my invite link" button. The share data is
`{ title: "Add me on afishionado", text: "I'm logging tinned fish on afishionado. Add me as a friend:", url }`.
The button tries, in order:
1. The native share sheet, in the store app.
2. `navigator.share`. If the user dismisses it (`AbortError`), nothing more happens.
3. Copying the URL to the clipboard, after which the button reads "Link copied" for 2 seconds.
A failure at step 1 or 2 (other than a dismissal) falls through to the next step.

## §7 Destructive actions

**UI-7.1** `DeleteCheckinButton` ("Delete check-in") asks "Delete this check-in and its photo? This
can't be undone.". If the user cancels, nothing happens. If they confirm, it calls `deleteCheckin(id)`
and reads "Deleting…" (disabled) while pending.

**UI-7.2** `DeleteAccountButton`:
- "Delete my account" opens a panel headed "Delete your account?" that explains what will be deleted.
  "Cancel" closes it.
- "Delete forever" stays disabled until the box "Type DELETE to confirm" contains DELETE (any case,
  surrounding spaces ignored).
- While deleting, both buttons are disabled and the button reads "Deleting…".
- If `deleteAccount()` returns an error, the error is shown and the buttons are enabled again.
- On success, the component clears everything stored offline (errors ignored), then does a full page
  load of `/login?deleted=1`.

**UI-7.3** `SignOutButton` ("Sign out"):
- If check-ins are waiting to upload, it asks first, e.g. "1 check-in hasn't uploaded yet. It stays on
  this phone and uploads next time you sign in here. Sign out anyway?", or "`<n>` check-ins haven't…"
  for several.
- If the user declines, nothing happens.
- Otherwise it clears the offline catalog, then calls `signOut()`.
- If the browser has no offline storage, it signs out anyway.

## §8 Sharing and export

**UI-8.1** `SharePhotoButton` fetches `url` when it loads. Until the photo arrives, the button reads
"Preparing photo…" and is disabled. Then it reads "Share or save just the photo". A tap calls
`shareFile(file, title, text)` with a `File` named `filename`, typed as the fetched blob's type or
`image/jpeg`. An error returned by `shareFile` is shown. If the fetch fails, "Couldn't load the photo."
is shown.

**UI-8.2** `ShareCardButton` builds the card (`renderShareCard(card)`) when it loads, showing "Making
your card…" (disabled) until it is ready.
- When ready, the button reads "Share as a card" and shares a JPEG `File` named `filename`. A "Preview
  the card" disclosure shows the image.
- If building fails, the component shows "Couldn't create the card (`<message>`)." (or "Couldn't create
  the card." when there is no message) and a "Try making the card again" button that rebuilds it.
- The preview's object URL is released on unmount.

**UI-8.3** `ExportButton` ("Download (.zip)") builds a zip for the signed-in user. The zip contains:
- `checkins.csv`;
- `afishionado.json`: `exported_at`, `checkins` (each with `product` and `photo_file`) and
  `want_to_try` (products);
- every full-size photo, as `photos/<tried_on>-<slug of brand + tin>-<first 8 chars of id>.jpg`.
Check-ins are read with `user_id = me`, ordered by `tried_on`. A photo that can't be downloaded is
skipped. In a browser, the zip downloads as `afishionado-diary-<YYYY-MM-DD>.zip`. When it is done, the
button shows "Done: `<n>` check-ins and `<m>` photos.".

**UI-8.4** The CSV header is `date,brand,tin,fish,kind,packing,rating,notes,where,photo`. Packings are
joined with "; ". Cells that contain a comma, a double quote or a newline are quoted, with quotes
doubled.

**UI-8.5** In the native app, the zip is handed to the native share sheet (title "Your afishionado
diary") instead of being downloaded. A share error becomes "Export failed: `<error>`".

**UI-8.6** While working, the button reads "Preparing…" (disabled). The status line shows progress:
"Gathering your check-ins…", "Downloading photos (`<i>` of `<n>`)…" and "Packing it up…". Any failure
shows "Export failed: `<message>`", or "Export failed." for a non-Error value, and the button is enabled
again.

## §9 Barcode scanning

**UI-9.1** `ScanButton` (accessible name "Scan a barcode") opens the scanner, which is loaded on demand.
When a code is read, it closes the scanner and navigates to `/scan/<code>`, adding `?for=checkin` in
check-in mode. If the scanner is cancelled, it closes without navigating.

**UI-9.2** In the native app, `BarcodeScanner` first opens the phone's own scanner:
- A code is reported with `onDetected`.
- A cancellation calls `onClose`.
- If that scanner is unavailable, the in-page camera view is used instead.

**UI-9.3** In-page camera view:
- It requests the back camera (`facingMode: "environment"`, ideal 1280×720, no audio) and scans for
  EAN-13, EAN-8, UPC-A and UPC-E codes.
- The first code read is reported once with `onDetected`, together with a 60 ms vibration.
- A frame that can't be read is skipped, and scanning carries on.
- If the camera is unavailable, it shows "Camera not available. Allow camera access, or type the numbers
  under the barcode instead."

**UI-9.4** Typed entry ("Or type the barcode number", numeric keyboard): non-digits are ignored. "Look
up" is enabled only when there are at least 8 digits. Submitting reports the digits with `onDetected`.

**UI-9.5** "Cancel" calls `onClose`. Closing the scanner stops the camera.

**UI-9.6** The reader's WebAssembly file is loaded from `/zxing/zxing_reader.wasm`, not a CDN.
`warmUpScanner()` preloads it and never rejects.

## §10 Sign in (`LoginForm`)

**UI-10.1** The form starts in sign-in mode. In sign-in mode it has:
- an email field (required);
- a password field (required, at least 6 characters, `autocomplete="current-password"`);
- a "Sign in" button;
- "New here? Create an account" and "Forgot your password?".
`?mode=signup` starts in sign-up mode instead. Sign-up mode adds "Your name", uses
`autocomplete="new-password"`, has a "Create account" button, and shows links to the terms (`/terms`)
and the privacy policy (`/privacy`).

**UI-10.2** "New here? Create an account" and "Already have an account? Sign in" switch between sign-in
and sign-up. "Forgot your password?", shown only in sign-in mode, switches to reset mode: the password
field is removed, the button reads "Send reset link", and "Back to sign in" returns to sign-in. Every
mode switch clears the current message.

**UI-10.3** `?error=link` shows (as an error) "That link didn't work. It may have expired, or been opened
in a different browser from the one you requested it in. Request a new one below.". `?deleted=…` shows
(as info) "Your account and everything in it have been deleted.".

**UI-10.4** Sign in calls `signInWithPassword({ email, password })`. On success, it replaces the route
with the `next` destination and refreshes. On failure, it shows the error's message. While busy, the
button reads "One moment…" and is disabled.

**UI-10.5** `next` is used only when it is a path on this site. Anything else falls back to "/":
anything not starting with "/", anything starting with "//", any path containing a backslash or a
control character, and any path that resolves to another origin.

**UI-10.6** Sign up calls `signUp` with `email`, `password` and these options:
- `data.display_name`: the trimmed name, or undefined when blank;
- `emailRedirectTo`: `<origin>/auth/callback`.
If a session comes back, the user goes to `next`.

**UI-10.7** If sign-up returns no session (email confirmation required), the form shows "Check your
email for a link to confirm your account." and stays on the page. A sign-up error is shown as an error.

**UI-10.8** Reset calls `resetPasswordForEmail(email, { redirectTo: "<origin>/auth/callback?next=/reset-password" })`.
On success it shows "If that email has an account, a link to reset your password is on its way.". On
failure it shows the error's message.

## §11 Navigation and chrome

**UI-11.1** `BottomNav` shows, in order: "Diary" (`/`), "Tins" (`/tins`), a round "+" link labelled
"Check in a tin" (`/checkin/new`), "Photos" (`/photos`) and "Me" (`/me`).

**UI-11.2** The tab for the current page is highlighted (`text-sea`). "Diary" matches only "/". The
other tabs match their path as a prefix (e.g. `/tins/abc` highlights "Tins"). Pages such as `/friends`
highlight no tab.

**UI-11.3** `PageHeader` shows `title` as a level-1 heading. When `back` is set, it adds a "Back" link
to that path. It shows `action` when one is given.

**UI-11.4** `TinMark` is a decorative SVG (`aria-hidden`) that accepts a class. `Wordmark` reads
"afishionado".

**UI-11.5** `NativeShell` renders nothing. In the native app, it hooks up the Android back button once,
ignoring any error. In a browser, it does nothing.

## §12 Admin (`src/components/admin/`)

Used by the admin screens (SCR-18). Every action button reads a pending label (e.g. "Deleting…") and is
disabled while its action runs, and shows the `error` an action returns under the button.

**UI-12.1** `TinEditForm` is prefilled from the tin: Brand (a select of the given brands, field `brand_id`),
"Tin name" (required), Fish (every species), Kind (the fish's kinds, "Not sure" = none; blank when the saved kind
isn't in the list), "Packed in" (the `PACKINGS` checkboxes, field `packings`), Size (grams, min 1, blank when
unknown), Barcode, and "Shown to" (`approved` "Everyone" / `rejected` "Nobody (hidden)", starting at the tin's
status; a pending tin also has `pending` "Only whoever added it (waiting for review)", so saving never publishes it).

**UI-12.2** As in AddTinForm, changing the fish clears the kind; the kind list is disabled for a fish with no
kinds.

**UI-12.3** "Save tin" submits every field to `updateTin(tinId, prevState, formData)` (useActionState). An
`error` in the result is shown; `saved` shows "Saved.".

**UI-12.4** `BrandEditForm`: "Brand name" (required, prefilled) and "Country (optional)"; "Save brand" submits
`name` and `country` to `updateBrand(brandId, prevState, formData)`, showing an `error` or "Saved." like UI-12.3.

**UI-12.5** `HideTinButton` reads "Hide tin" for a visible tin and "Show tin to everyone" for a hidden one, and
calls `setTinHidden(id, !hidden)` without asking.

**UI-12.6** `DeleteTinButton`: when the tin has check-ins, "Delete tin" is disabled with "This tin has N
check-in(s), so it can't be deleted. Merge it into another tin or hide it instead." Otherwise it asks "Delete
this tin for everyone? This can't be undone." and on confirm calls `deleteTin(id)`; cancelling does nothing.

**UI-12.7** `MergeTinButton` ("Merge into this") asks `Merge this tin into "<brand> <name>"? …` and on confirm
calls `mergeTins(fromId, intoId)`.

**UI-12.8** `DeleteBrandButton`: disabled with "This brand has N tin(s), so it can't be deleted. Merge it into
another brand instead." when the brand has tins; otherwise asks "Delete this brand? This can't be undone." and
calls `deleteBrand(id)`.

**UI-12.9** `MergeBrandForm`: "Merge into" lists every other brand (never the brand itself); "Merge brand" is
disabled until one is chosen, then asks `Merge this brand into "<name>"? …` and calls `mergeBrands(fromId,
intoId)`.

**UI-12.10** `ReportActions` shows, in order, "Remove photo" (check-in with a photo), "Remove note" (check-in
with a note), "Clear name" (reported person with a display name), "Delete check-in" (check-in still there) and
always "Dismiss report".

**UI-12.11** "Remove photo", "Remove note", "Clear name" and "Delete check-in" ask first and on confirm call
`removeCheckinPhoto(checkinId)`, `removeCheckinNote(checkinId)`, `clearDisplayName(userId)` and
`deleteReportedCheckin(checkinId)`; "Dismiss report" calls `dismissReport(reportId)` without asking.

## Traceability

| Requirement | Test file(s) (in `tests/components/`) |
|---|---|
| UI-1.1 – UI-1.6 | stars.test.tsx |
| UI-2.1 – UI-2.10, UI-2.13 – UI-2.16 | checkin-form.test.tsx |
| UI-2.11, UI-2.12 | checkin-form.test.tsx (both when the phone reports online and when it reports offline) |
| UI-3.1 – UI-3.5 | add-tin-form.test.tsx |
| UI-4.1 – UI-4.8 | tin-search.test.tsx |
| UI-4.9 | display.test.tsx |
| UI-5.1 – UI-5.6 | display.test.tsx |
| UI-6.1 – UI-6.6 | actions.test.tsx |
| UI-7.1 – UI-7.3 | actions.test.tsx |
| UI-8.1 – UI-8.6 | share-export.test.tsx |
| UI-9.1 – UI-9.6 | scanner.test.tsx (camera, ZXing reader and native scanner mocked; the real camera and scanning are not automated) |
| UI-10.1 – UI-10.8 | login-form.test.tsx |
| UI-11.1 – UI-11.5 | display.test.tsx |
| UI-12.1 – UI-12.11 | admin.test.tsx |
