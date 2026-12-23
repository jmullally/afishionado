# Server: actions, sign-in gate, auth routes and metadata

**Scope.** Everything that runs on the server outside page components: the server actions in
`src/app/actions.ts`, `src/app/social-actions.ts` and `src/app/admin-actions.ts`; the admin gate in
`src/lib/admin.ts`; the request gate in `src/proxy.ts`; the
email-link routes `src/app/auth/callback/route.ts` and `src/app/auth/confirm/route.ts`; the Supabase
client factories `src/lib/supabase/server.ts` and `src/lib/supabase/client.ts`; the metadata routes
`src/app/robots.ts`, `src/app/sitemap.ts`, `src/app/manifest.ts` and `src/app/opengraph-image.tsx`; and
the behavioural parts of `next.config.ts`. Row-level security in the database (see the database spec)
is the real permission boundary; this spec describes what the server code asks the database to do.

"Refreshes the app" means `revalidatePath("/", "layout")`. "Redirects" means Next's `redirect()`, which
throws, so nothing after it runs.

## §1 Supabase clients

**SRV-1.1** The server client calls `connection()` before reading cookies, so per-user data is always
rendered at request time.

**SRV-1.2** The server client is built from `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
Its cookie adapter reads all of the request's cookies and writes each refreshed cookie with its name,
value and options.

**SRV-1.3** A cookie write that fails (because it happens while rendering a Server Component) is ignored;
the proxy refreshes the session instead.

**SRV-1.4** `requireUser()` returns `{ supabase, user }` for a signed-in user.

**SRV-1.5** `requireUser()` redirects to `/login` when nobody is signed in. Every server action starts with
it, so a signed-out caller of any action is sent to `/login` and no data is read or written.

**SRV-1.6** The browser client uses the same public URL and key.

## §2 Wishlist (`toggleWishlist(productId, saved)`)

**SRV-2.1** When `saved` is true, the user's wishlist row for that tin is deleted (filtered by `user_id`
and `product_id`).

**SRV-2.2** When `saved` is false, a row `{ user_id, product_id }` is inserted.

**SRV-2.3** Afterwards `/tins/<productId>` and `/wishlist` are refreshed.

## §3 Deleting a check-in (`deleteCheckin(id)`)

**SRV-3.1** The check-in is looked up by `id` and the user's own `user_id`. If it is not found (missing,
or someone else's) the action does nothing: no delete, no storage call, no refresh, no redirect.

**SRV-3.2** Otherwise the row is deleted and its photo and thumbnail paths (whichever are set) are removed
from the `checkin-photos` storage bucket in one call. A check-in without a photo makes no storage call.

**SRV-3.3** The app is refreshed and the user is redirected to `/tins/<product_id>`.

## §4 Adding a tin (`addTin(prevState, form)`)

**SRV-4.1** `brand`, `name` and `species` are trimmed; if any is empty the action returns
`{ error: "Brand, name and species are required." }` and writes nothing.

**SRV-4.2** `subspecies` (the kind) is kept, trimmed, only if it is one of the kinds for the chosen
species; otherwise it is stored as null.

**SRV-4.3** `packings` keeps only known packing options (after trimming), without duplicates, in the
canonical `PACKINGS` order.

**SRV-4.4** `size_g` is stored rounded to whole grams when it is a finite number above 0; otherwise null.

**SRV-4.5** `barcode` is normalised (non-digits removed, 8–14 digits kept); anything else becomes null.

**SRV-4.6** An existing brand is found by a case-insensitive exact match (`ilike`) on the trimmed name,
with `\`, `%` and `_` escaped so they match literally, and reused.

**SRV-4.7** If no brand matches, a brand `{ name, created_by: user }` is created. If that fails, the
action returns `{ error: <database message> }` and no tin is created.

**SRV-4.8** The tin is inserted with `brand_id, name, species, subspecies, packings, size_g, barcode,
created_by`. A unique-violation (code `23505`) returns
`{ error: "Another tin in the catalog already has this barcode." }`; any other error returns its message.

**SRV-4.9** On success `/tins` is refreshed and the user is redirected to `/checkin/new?product=<new id>`.

## §5 Linking a scanned barcode (`linkBarcode(form)`)

**SRV-5.1** With a valid barcode and a `product` id, the RPC `set_product_barcode` is called with
`{ p_product_id, p_barcode }` (barcode normalised).

**SRV-5.2** With an invalid barcode or no product id, no database call is made.

**SRV-5.3** In every case `/tins` is refreshed, then the user is redirected to
`/checkin/new?product=<id>` when `for` is `"checkin"`, otherwise to `/tins/<id>`.

## §6 Signing out

**SRV-6.1** `signOut()` signs the user out of Supabase and redirects to `/login`.

## §7 Deleting the account (`deleteAccount()`)

**SRV-7.1** Photos are removed first: the user's folder in `checkin-photos` is listed 1000 at a time and
each page is removed (as `<user id>/<file name>`) until a listing comes back empty. Then the RPC
`delete_my_account` runs, the user is signed out, and `{}` is returned.

**SRV-7.2** If listing fails: `{ error: "Couldn't remove your photos: <message>" }`; the account is kept.

**SRV-7.3** If removing fails: the same `"Couldn't remove your photos: <message>"` error; the account is kept.

**SRV-7.4** If the RPC fails: `{ error: "Couldn't delete your account: <message>" }`; the user stays
signed in.

## §8 Social actions

**SRV-8.1** `addFriend(otherId)` with the user's own id does nothing (no query, no refresh).

**SRV-8.2** If the other person already sent the user a request (a friendship with
`requester = other, addressee = me`), it is accepted: `status: "accepted"` and `accepted_at` set to now
(ISO string).

**SRV-8.3** Otherwise a request `{ requester: me, addressee: other }` is inserted.

**SRV-8.4** After a change, the app is refreshed.

**SRV-8.5** `addFriendByEmail` trims the email; if it has no `@` it returns
`{ error: "Enter their email address." }` without a lookup.

**SRV-8.6** The email is looked up with the RPC `find_profile_by_email({ p_email })`. No match returns
`{ error: "No one with that email is on afishionado yet. Send them your invite link instead." }`.

**SRV-8.7** A match that is the user returns `{ error: "That's you!" }`.

**SRV-8.8** Otherwise it behaves as `addFriend` for that person and returns
`{ sent: <display name, or the email if they have none> }`.

**SRV-8.9** `removeFriend(otherId)` (decline, cancel or unfriend) deletes the friendship in either
direction, then refreshes the app.

**SRV-8.10** `blockUser(otherId)` inserts `{ blocked: otherId }` (the database fills in the blocker),
unless it is the user's own id. The app is refreshed either way.

**SRV-8.11** `unblockUser(otherId)` deletes the block on that person (the database limits it to the
user's own blocks) and refreshes the app.

**SRV-8.12** `toggleToast(checkinId, toasted)` deletes the user's toast on that check-in when `toasted`,
otherwise inserts `{ checkin_id }`; then refreshes the app.

**SRV-8.13** `reportCheckin(checkinId, reportedUser, reason)` inserts a report with the reason cut to 500
characters, or null when empty. It does not refresh anything.

**SRV-8.14** `setDefaultVisibility(v)` sets `default_visibility` on the user's profile and refreshes.

**SRV-8.15** `shareAllCheckins()` changes every one of the user's `private` check-ins to `friends` and
refreshes.

**SRV-8.16** `updateDisplayName(form)` saves `display_name` trimmed and cut to 40 characters; a blank name
is ignored. The app is refreshed either way.

## §9 Sign-in gate (`proxy`)

**SRV-9.1** When the Supabase URL or key is not configured, `/setup` is served and every other request is
redirected to `/setup`; Supabase is not contacted.

**SRV-9.2** Public paths are `/login`, `/setup`, `/auth`, `/welcome`, `/privacy`, `/terms`, `/offline`
and anything beneath them (`<path>/…`). A path that merely starts with the same letters (e.g. `/loginx`,
`/authors`) is not public.

**SRV-9.3** A signed-out visitor to `/` is shown the landing page: the request is rewritten (not
redirected) to `/welcome`.

**SRV-9.4** A signed-out visitor to any other non-public path is redirected to
`/login?next=<URL-encoded path>`. Only the path is kept; the query string is dropped.

**SRV-9.5** A signed-in user opening `/login` or `/welcome` is redirected to `/`.

**SRV-9.6** All other requests pass through unchanged (signed-in users anywhere else, including `/`;
signed-out users on public paths).

**SRV-9.7** If Supabase cannot be reached the visitor is treated as signed out.

**SRV-9.8** The session is read from the request's cookies. Cookies refreshed during the check are set on
the forwarded request and on the response, whichever outcome (pass-through, rewrite or redirect).

**SRV-9.9** The `?next=` redirect always targets `/login` on the same site, and `next` is always a path
starting with `/`. (A path like `//host` passes through as-is; whoever reads `next` must reject it.)

**SRV-9.10** The proxy runs for app pages and APIs but not for `/_next/static`, `/_next/image`,
`favicon.ico`, `manifest.webmanifest`, `robots.txt`, `sitemap.xml`, `sw.js`, `opengraph-image`,
`/icons/`, `/zxing/`, or files ending in `.svg`, `.png`, `.jpg`, `.jpeg`, `.ico` or `.webp`.

## §10 `/auth/callback` (email links using a PKCE code)

**SRV-10.1** With a `code`, it is exchanged for a session, then the user is redirected to `next` when it
is a same-site path, otherwise to `/`.

**SRV-10.2** If the exchange fails and `next` is set (a password-reset link opened in another browser),
the user is redirected to `/login?error=link`. If it fails without `next` (sign-up confirmation), the user
still goes to `/`.

**SRV-10.3** Without a `code` nothing is exchanged and the user is redirected as in 10.1.

**SRV-10.4** The redirect never leaves the site: `next` values such as `//evil.com`, `https://evil.com/`,
`evil.com`, `javascript:…`, `/\evil.com` or a path with embedded tabs all lead to a page on this site.

## §11 `/auth/confirm` (email links using a token hash)

**SRV-11.1** With `token_hash` and `type`, the token is verified with `verifyOtp({ token_hash, type })`;
on success the user is redirected to a same-site `next`, otherwise `/`.

**SRV-11.2** A failed verification, or a missing `token_hash` or `type` (no verification attempted),
redirects to `/login?error=link`.

**SRV-11.3** The redirect never leaves the site, with the same hostile `next` values as SRV-10.4.

## §12 Metadata routes

**SRV-12.1** `robots.txt` allows everything for all agents except `/auth/` and `/setup`, and names
`https://afishionado.app/sitemap.xml`.

**SRV-12.2** The sitemap lists exactly `/` (monthly, priority 1), `/login` (yearly, 0.5), `/privacy` and
`/terms` (yearly, 0.2) on `https://afishionado.app`.

**SRV-12.3** The web app manifest names the app "afishionado" (short name too), description
"Log, rate and remember every tin of fish you try.", `start_url` `/`, `display` `standalone`, background
and theme colour `#f6f1e7`, and icons 192 and 512 px plus a 512 px maskable icon under `/icons/`.

**SRV-12.4** The Open Graph image is 1200×630 PNG with alt text
"afishionado: a tasting diary for tinned fish".

**SRV-12.5** The image fetches its fonts from Google Fonts; if that fails it still renders, with
fallback fonts.

## §13 Build configuration

**SRV-13.1** `NEXT_PUBLIC_BUILD_ID` (which versions the service worker) is the first 12 characters of
`VERCEL_GIT_COMMIT_SHA`, or the build time in milliseconds when that is not set.

**SRV-13.2** Cache Components and the React Compiler are enabled.

## §14 Admin

The app's owner (an "admin", listed in `public.admins`) can fix tins and brands and act on reports. The
gate is `src/lib/admin.ts`; the actions are in `src/app/admin-actions.ts`. The database decides who is an
admin and what an admin may touch (see the database spec); this section describes what the server asks
it to do.

### The gate

**SRV-14.1** `isAdmin(supabase)` calls the RPC `is_admin` and returns true only when it answers `true`.
An error, or any other answer, counts as not an admin.

**SRV-14.2** `requireAdmin()` runs `requireUser()` (so a signed-out visitor is redirected to `/login`
without the admin check), then calls Next's `notFound()` when the user is not an admin. For an admin it
returns `{ supabase, user }`.

**SRV-14.3** Every admin action starts with `requireAdmin()`. A non-admin (including one whose admin
check fails) gets a 404 and nothing beyond the admin check is read or written: no storage call, no
refresh. A signed-out caller is redirected to `/login` as in SRV-1.5.

**SRV-14.4** Every admin action that changes something refreshes the whole app (admin pages, the
catalog, tin pages, feeds and diaries), once. Nothing is refreshed when an action refuses or fails.

### Tins

**SRV-14.5** `updateTin(id, prevState, form)` trims `brand_id`, `name` and `species`; if any is empty it
returns `{ error: "Brand, name and species are required." }` and writes nothing. The kind
(`subspecies`) and `packings` are cleaned as in SRV-4.2 and SRV-4.3.

**SRV-14.6** An empty `size_g` clears the size. A finite number above 0 is stored rounded to whole grams.
Anything else returns `{ error: "Size must be a number of grams above 0." }` and writes nothing.

**SRV-14.7** An empty `barcode` clears the barcode. Otherwise it is normalised as in SRV-4.5; one that is
not 8–14 digits returns `{ error: "A barcode is 8 to 14 digits." }` and writes nothing (an admin's typo
never silently removes a barcode).

**SRV-14.8** `status` must be `approved` (shown), `rejected` (hidden) or `pending` (kept waiting); it defaults
to `approved` when missing. Any other value returns `{ error: "Pick whether the tin is shown or hidden." }`.

**SRV-14.9** The tin is updated by `id` with `brand_id, name, species, subspecies, packings, size_g,
barcode, status`. A unique violation (`23505`) returns
`{ error: "Another tin in the catalog already has this barcode." }`; a foreign-key violation (`23503`)
returns `{ error: "That brand no longer exists." }`; any other error returns its message. On success
the app is refreshed and `{ saved: true }` is returned.

**SRV-14.10** `setTinHidden(id, hidden)` sets the tin's `status` to `rejected` when `hidden`, otherwise
`approved`, and refreshes the app.

**SRV-14.11** `deleteTin(id)` calls the RPC `admin_delete_product({ p_id })`, which locks the tin and
deletes it only when no user has a check-in on it (deleting a tin cascades its check-ins, and an admin's
row access cannot see strangers' check-ins). A `false` answer returns
`{ error: "This tin has check-ins, so it can't be deleted. Merge it into another tin or hide it instead." }`;
an RPC error (e.g. "Tin not found") returns `{ error: <database message> }`. Either way nothing is
refreshed and there is no redirect.

**SRV-14.12** A `true` answer refreshes the app and redirects the admin to `/admin/tins`.

**SRV-14.13** `mergeTins(fromId, intoId)` returns `{ error: "Pick a tin to merge into." }` when either id
is empty and `{ error: "A tin can't be merged into itself." }` when they are equal, without calling the
database. Otherwise it calls the RPC `admin_merge_products({ p_from, p_into })` (which moves check-ins
and wishlist entries and deletes the first tin). A failure returns `{ error: <database message> }`,
including the database's refusal to merge into a hidden tin ("Unhide the tin you are merging into
first"); on
success the app is refreshed and the admin is redirected to `/admin/tins/<intoId>`.

### Brands

**SRV-14.14** `updateBrand(id, prevState, form)` trims `name` and `country` (a blank country is stored as
null). An empty name returns `{ error: "A brand needs a name." }` and writes nothing. A unique violation
(`23505`, names are unique ignoring case) returns
`{ error: "Another brand already has this name. Merge them instead." }`; any other error returns its
message. On success the app is refreshed and `{ saved: true }` is returned.

**SRV-14.15** `deleteBrand(id)` calls the RPC `admin_delete_brand({ p_id })`, which locks the brand and
deletes it only when it has no tins, hidden ones included (deleting a brand cascades its tins). A
`false` answer returns
`{ error: "This brand still has tins, so it can't be deleted. Merge it into another brand instead." }`;
an RPC error (e.g. "Brand not found") returns `{ error: <database message> }`. Either way nothing is
refreshed and there is no redirect.

**SRV-14.16** A `true` answer refreshes the app and redirects the admin to `/admin/brands`.

**SRV-14.17** `mergeBrands(fromId, intoId)` validates like SRV-14.13 (`"Pick a brand to merge into."`,
`"A brand can't be merged into itself."`), then calls the RPC `admin_merge_brands({ p_from, p_into })`.
A failure returns `{ error: <database message> }`; on success the app is refreshed and the admin is
redirected to `/admin/brands/<intoId>`.

### Reports

**SRV-14.18** `removeCheckinPhoto(checkinId)` looks up the check-in's `photo_path` and `thumb_path`; if
the check-in can't be seen (gone, or not reported) it does nothing. Otherwise the photo and thumbnail
(whichever are set) are removed from `checkin-photos` in one call **before** both paths are set to null:
the storage policy finds the photo through those paths. If storage refuses, the paths are kept (so it
can be retried) and nothing is refreshed. A check-in without a photo makes no storage call.

**SRV-14.19** `removeCheckinNote(checkinId)` sets the check-in's `note` to null and refreshes the app.

**SRV-14.20** `deleteReportedCheckin(checkinId)` looks the check-in up as in SRV-14.18, removes its photo
files first, then deletes the row and refreshes the app. If storage refuses, the check-in is kept. Its
reports stay, with no check-in. It does not redirect.

**SRV-14.21** `clearDisplayName(userId)` calls the RPC `admin_clear_display_name({ p_user_id })` (the
database allows it only for someone who has been reported) and refreshes the app.

**SRV-14.22** `dismissReport(reportId)` deletes the report and refreshes the app.

## Traceability

| Requirement | Test file(s) |
| --- | --- |
| SRV-1.1 – SRV-1.4, SRV-1.6 | tests/server/supabase-clients.test.ts |
| SRV-1.5 | tests/server/supabase-clients.test.ts, tests/server/actions.test.ts, tests/server/social-actions.test.ts, tests/server/admin-actions.test.ts |
| SRV-2.1 – SRV-2.3 | tests/server/actions.test.ts |
| SRV-3.1 – SRV-3.3 | tests/server/actions.test.ts |
| SRV-4.1 – SRV-4.9 | tests/server/actions.test.ts |
| SRV-5.1 – SRV-5.3 | tests/server/actions.test.ts |
| SRV-6.1 | tests/server/actions.test.ts |
| SRV-7.1 – SRV-7.4 | tests/server/actions.test.ts |
| SRV-8.1 – SRV-8.16 | tests/server/social-actions.test.ts |
| SRV-9.1 – SRV-9.10 | tests/server/proxy.test.ts |
| SRV-10.1 – SRV-10.3 | tests/server/auth-routes.test.ts |
| SRV-10.4 | tests/server/auth-routes.test.ts |
| SRV-11.1 – SRV-11.2 | tests/server/auth-routes.test.ts |
| SRV-11.3 | tests/server/auth-routes.test.ts |
| SRV-12.1 – SRV-12.5 | tests/server/metadata.test.ts |
| SRV-13.1 – SRV-13.2 | tests/server/metadata.test.ts |
| SRV-14.1 – SRV-14.2 | tests/server/admin.test.ts |
| SRV-14.3 – SRV-14.22 | tests/server/admin-actions.test.ts |
