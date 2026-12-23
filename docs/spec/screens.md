# Screens spec

The user journey through afishionado: what each screen shows, which data it reads (and under which
conditions), empty states, not-found handling, redirects, search parameters and the links between screens.

**Source files covered:** `src/app/layout.tsx`; `src/app/(app)/layout.tsx` and `loading.tsx`; every page under
`src/app/(app)/`: `page.tsx` (diary), `tins/page.tsx`, `tins/[id]/page.tsx`, `tins/new/page.tsx`,
`checkin/new/page.tsx`, `checkins/[id]/page.tsx`, `checkins/[id]/edit/page.tsx`, `scan/[code]/page.tsx`,
`scan/[code]/link/page.tsx`, `photos/page.tsx`, `wishlist/page.tsx`, `me/page.tsx`, `friends/page.tsx`,
`u/[id]/page.tsx`, and the admin pages `admin/page.tsx`, `admin/tins/page.tsx`, `admin/tins/[id]/page.tsx`,
`admin/brands/page.tsx`, `admin/brands/[id]/page.tsx`, `admin/reports/page.tsx`; `src/app/login/page.tsx`, `src/app/reset-password/page.tsx`, `src/app/welcome/page.tsx`,
`src/app/setup/page.tsx`, `src/app/(legal)/layout.tsx`, `privacy/page.tsx`, `terms/page.tsx`.
Not covered here: the offline screen, server actions, route handlers, `proxy.ts` (which decides when `/` serves
`/welcome` and when `/setup` is shown), robots/sitemap/manifest, and the internals of the components the
screens embed (search, forms, buttons, bottom tab bar), which have their own specs.

Conventions used below:
- "Back" is the `‹` link in the page header (accessible name "Back"); a screen "has no back link" when none is shown.
- "Signed-in screens" are the ones under `(app)`. Their data comes from Supabase under row-level security (RLS):
  a screen shows whatever its query returns, so "a friend's check-in" means one RLS lets the viewer read
  (the friend shared it and the two are friends).
- Pages stream: the header (where it is outside the data boundary) renders at once and the data part shows the
  loading skeleton (§1.4) until it is ready.
- A *404* is Next's `notFound()`; a *redirect* is Next's `redirect()`.

## §1 Layouts, sign-in and loading

**SCR-1.1** The root layout renders an English (`lang="en"`) document using the display (Fraunces) and body
(Inter) fonts, and includes Vercel Analytics and the native-shell helper after the page. Default metadata:
title `afishionado`, description `Log, rate and remember every tin of fish you try.`, metadata base
`https://afishionado.app`, Apple web-app capable with title `afishionado`, a 192×192 PNG icon and a 180×180
Apple touch icon. Viewport: theme colour `#f6f1e7`, device width, initial scale 1, `viewport-fit=cover`.

**SCR-1.2** Every signed-in screen that reads data requires a user: with no signed-in user it redirects to
`/login`. (`/tins`, `/checkin/new` without `?product`, and `/scan/[code]` with an invalid code read no data
in the page itself and so do not check; the proxy gates those routes.)

**SCR-1.3** Signed-in screens are laid out in a single centred column (`<main>`) that also mounts the offline
sync helper, with the bottom tab bar rendered after (outside) that column.

**SCR-1.4** The loading skeleton is a set of pulsing placeholder blocks marked `aria-busy="true"`.

## §2 Public pages

**SCR-2.1** Welcome (served at `/` to signed-out visitors). Header: wordmark and a `Sign in` link to `/login`.
H1 `A tasting diary for tinned fish.`. Calls to action: `Start your diary` → `/login?mode=signup` (shown twice:
hero and closing banner) and `I have an account` → `/login`. Four feature headings (`Rate in half-stars`,
`Photos worth sharing`, `A want-to-try list`, `Know your taste`) and three numbered steps (`Open a tin`,
`Find it or add it`, `Log it`). Footer links: `Privacy` → `/privacy`, `Terms` → `/terms`, `Sign in` → `/login`.
Metadata: title `afishionado · A tasting diary for tinned fish`, canonical `/`, Twitter card
`summary_large_image`, and no `openGraph` override (so the generated OG image is kept).

**SCR-2.2** Login renders the login form (inside a Suspense boundary, since the form reads `?mode=signup`).
Metadata: title `Sign in · afishionado`, canonical `/login`.

**SCR-2.3** Setup (shown when Supabase is not configured) has the H1 `Almost there` and four numbered steps for
creating a Supabase project, running the migration and seed, filling in `.env.local`, and restarting.

**SCR-2.4** The legal layout wraps policy pages with a header (wordmark linking to `/` labelled
`afishionado home`, and `Sign in` → `/login`) and a footer with `Privacy` → `/privacy`, `Terms` → `/terms` and a
`mailto:hello@afishionado.app` link. The page content is in `<main>`.

**SCR-2.5** Privacy policy: H1 `Privacy policy`, a `Last updated …` line, sections in order `What we store`,
`Who can see it`, `Where it's kept`, `Cookies and storage on your device`, `Deleting your data`, `Children`,
`Changes`, `Contact`; links to the `terms of use` (`/terms`) and to the contact address. Metadata: title
`Privacy policy · afishionado`, canonical `/privacy`.

**SCR-2.6** Terms of use: H1 `Terms of use`, a `Last updated …` line, sections `Your account`, `Your content`,
`Fair use`, `No guarantees`, `Changes and ending`, `Contact`; states the minimum age (`You need to be at least
13 to use afishionado.`); links to the `privacy policy` (`/privacy`) and the contact address. Metadata: title
`Terms of use · afishionado`, canonical `/terms`.

## §3 Diary home (`/`)

**SCR-3.1** The page shows the wordmark and two tabs: `My diary` → `/` and `Friends` → `/?view=friends`.
Without `?view=friends` the My diary tab is selected.

**SCR-3.2** When there are pending incoming friend requests, the Friends tab reads `Friends · N new`.

**SCR-3.3** My diary with no check-ins shows `Your tin diary is empty`, an explanation, and
`Log your first tin` → `/checkin/new`.

**SCR-3.4** My diary lists only the signed-in user's check-ins, ordered by `tried_on` descending then
`created_at` descending, each as a card linking to `/checkins/<id>`.

**SCR-3.5** My diary shows at most 50 check-ins.

**SCR-3.6** When the user has no accepted friends and no incoming requests (outgoing requests do not count)
and at least one check-in, a `New: tin friends 🐟` prompt linking to `/friends` is shown above the list.

**SCR-3.7** Cards show the photo thumbnail (signed URL) when there is one and the toast count (`🥂 N`) when
non-zero.

**SCR-3.8** `?view=friends` selects the Friends tab. With no accepted friends it shows `No friends yet`, an
explanation, and `Add friends` → `/friends`.

**SCR-3.9** The friends feed lists check-ins accepted friends shared (`visibility` `friends`; not the
user's own, and not a friend's private check-in an admin can read because it was reported), newest
`created_at` first, at most 50, each card showing the owner's display name (`Someone` when they have none).

**SCR-3.10** With friends but nothing shared, the feed says `Your friends haven't shared any check-ins yet.`

**SCR-3.11** In the friends view, pending incoming requests show a banner `N friend request(s) waiting ›`
(singular `request` for 1) linking to `/friends`.

## §4 Tins list (`/tins`)

**SCR-4.1** Titled `Tins` (no back link). It shows the catalog search in `browse` mode with base path `/tins`,
passing the `q`, `species` and `kind` search params; each is the empty string when absent or not a single
string.

## §5 Tin detail (`/tins/[id]`)

**SCR-5.1** Shows `Brand · Country` (country omitted when unknown), the tin name as H1, and the fish summary
(`species (kind) · packing, packing`) followed by ` · N g` when the size is known. Back → `/tins`.

**SCR-5.2** An id with no matching tin is a 404.

**SCR-5.3** The `Everyone` box shows the community average from `product_stats` to one decimal and
`N check-ins` (`1 check-in` singular); with no check-ins it shows `No ratings yet`.

**SCR-5.4** The `You` box shows the user's best rating for this tin as stars and `N× tried`; with none,
`Not tried yet`. When the user has check-ins of this tin, a `Your check-ins` section lists them (newest
`tried_on` first) as cards. Only the user's own check-ins count.

**SCR-5.5** `Check in` links to `/checkin/new?product=<id>`; the want-to-try button is shown with `saved` true
exactly when the tin is on the user's wishlist.

**SCR-5.6** For an admin (`isAdmin`, i.e. the `is_admin` rpc answers true) the header shows `Edit`, linking to
`/admin/tins/<id>`. Nobody else sees it.

## §6 Add a tin (`/tins/new`)

**SCR-6.1** Titled `Add a tin`, back → `/tins`. The add-tin form receives all brand names sorted by name and
defaults from the `name`, `brand`, `size_g` and `barcode` search params (empty string when absent); this is how
a scanned barcode prefills the form (§10.5).

## §7 New check-in (`/checkin/new`)

**SCR-7.1** Without `?product`, the screen is titled `Which tin?` and shows the catalog search in `checkin`
mode with base path `/checkin/new`, passing `q`, `species` and `kind`.

**SCR-7.2** With `?product=<id>` of a known tin, it is titled `Check in`, back → `/tins/<id>`, shows the tin
as a row linking to `/checkin/new` (to pick a different tin), and the check-in form with the product id, the
label `Brand Name`, and the user's profile default visibility (omitted when the user has no profile row).

**SCR-7.3** With an unknown `?product`, it says `That tin couldn't be found.`, back → `/checkin/new`, and shows
no form.

## §8 Check-in detail (`/checkins/[id]`)

**SCR-8.1** A check-in the user cannot read (not theirs and not shared with them by a friend) or that does not
exist is a 404.

**SCR-8.2** Shows the photo (signed URL, alt `Brand Name`) when present; the brand and tin name (H1) linking to
`/tins/<product id>`; stars and the rating to one decimal; the note with line breaks preserved; and
`Mon D, YYYY` plus ` · 📍 Location` when a location is set.

**SCR-8.3** For the owner: an `Edit` link → `/checkins/<id>/edit`, back → `/`, and a visibility line:
`👥 Shared with friends` or `🔒 Only you can see this`.

**SCR-8.4** For the owner, when toasted, the visibility line continues ` · 🥂 Toasted by …` listing `you`
first (if the owner toasted it) then the other toasters' names.

**SCR-8.5** Owner actions: a share-card button (card with photo URL or null, brand, name, rating, note, and
meta `date · location`; filename `afishionado-card-<first 8 chars of id>.jpg`; share title `Brand Name`;
share text `Brand Name: 4.5★` plus a newline and the note when there is one); a share-photo button (only when
there is a photo; filename `afishionado-<first 8>.jpg`, same title and text); `Check in this tin again` →
`/checkin/new?product=<product id>`; and the delete button.

**SCR-8.6** For the owner, when this check-in unlocked badges (earned counting it, but not by the owner's
check-ins created before it), a banner `Badge unlocked with this tin!` (plural `Badges` for more than one)
lists each badge's icon, name and description.

**SCR-8.7** For a friend's check-in: a header row with the owner's initial and name (`A friend` when the name
is unknown) linking to `/u/<owner id>`; back → `/?view=friends`; no Edit link, no badge banner, no visibility
line.

**SCR-8.8** Friend's check-in actions: the toast button (whether the viewer toasted it and the total count,
0 when none), `Check in this tin` → `/checkin/new?product=<product id>`, and the report button (check-in id and
owner id). The owner-only share and delete buttons are not shown.

## §9 Edit check-in (`/checkins/[id]/edit`)

**SCR-9.1** Titled `Edit check-in`, back → `/checkins/<id>`. Shows the tin as a row (linking to the tin) and the
check-in form with the product id and the existing check-in, including signed `photo_url` and `thumb_url`
(the thumbnail falls back to the photo).

**SCR-9.2** Only the owner can edit: any check-in not owned by the user (even a friend's visible one) is a 404.

## §10 Scan result (`/scan/[code]`)

**SCR-10.1** Titled `Scanned tin`, back → `/tins`.

**SCR-10.2** The code is URL-decoded and reduced to digits; if that is not 8–14 digits the screen says
`That doesn't look like a product barcode.` with `Back to search` → `/tins` (or `/checkin/new` when
`?for=checkin`), and nothing is looked up.

**SCR-10.3** If a catalog tin has this barcode, the user is redirected to `/tins/<id>`, or to
`/checkin/new?product=<id>` when `?for=checkin`.

**SCR-10.4** Matching accepts the UPC-A / EAN-13 variants of the code (12 digits ↔ the same with a leading 0).

**SCR-10.5** Otherwise the barcode is looked up in Open Food Facts. The screen says
`Barcode <code> isn't in the catalog yet.`, adds `It looks like <Brand> <Name>.` when a name was found, and links
`Add it as a new tin` → `/tins/new?barcode=<code>` plus `name`, `brand` and `size_g` for whatever was found.

**SCR-10.6** Below, `Or is it one of these?` shows the catalog search with base path `/scan/<code>`, the barcode,
no species, mode `checkin` when `?for=checkin` else `browse`, and query `?q` if given, else the Open Food Facts
brand, else empty.

## §11 Link barcode (`/scan/[code]/link`)

**SCR-11.1** Titled `Link barcode`, back → `/tins`. Shows the chosen tin (`?product`), the question
`Is this the tin with barcode <code>? …`, and a form with hidden `barcode`, `product` and `for` (`checkin` only
when `?for=checkin`, else empty) fields, submitted by `Yes, link this barcode` to the link-barcode action.

**SCR-11.2** An invalid code, a missing `?product`, or an unknown product is a 404.

## §12 Photos (`/photos`)

**SCR-12.1** Titled `Photos` with the explanation `Every tin you've photographed, …`. With no photographed
check-ins it shows `Add a photo when you check in a tin and it'll show up here.`

**SCR-12.2** Otherwise a grid of the user's own check-ins that have a photo, newest `tried_on` (then
`created_at`) first; each tile shows the thumbnail (falling back to the full photo) with the tin name as alt
text and the rating badge `N.N★`, and links to `/checkins/<id>`.

## §13 Want to try (`/wishlist`)

**SCR-13.1** Titled `Want to try`, back → `/me`. Empty state: `Tap ☆ Want to try on any tin to save it here for
your next shop.` and `Browse tins` → `/tins`.

**SCR-13.2** Lists the user's saved tins, most recently saved first, as tin rows linking to `/tins/<id>`;
entries whose tin no longer resolves are skipped.

## §14 Me (`/me`)

**SCR-14.1** The title is the user's display name, or `Me` when there is none. No back link.

**SCR-14.2** Three stats: `Check-ins` (count of the user's check-ins), `Tins tried` (distinct tins), and
`Avg rating` (mean to one decimal, `–` with no check-ins). With no check-ins the Top tins and By fish
sections are not shown.

**SCR-14.3** `👥 Friends` links to `/friends` and shows the number of accepted friends, plus an `N new` badge when
there are incoming requests. `☆ Want to try` links to `/wishlist` with the number of saved tins.

**SCR-14.4** `Top tins` lists up to 5 distinct tins ranked by the user's best rating of each (highest first),
showing brand, name and stars, each linking to `/tins/<id>`.

**SCR-14.5** `By fish` lists each species with its check-in count, most first, with a bar whose width is the
count relative to the top species.

**SCR-14.6** `Badges · N` (N = earned) shows every badge, with the unearned ones greyed out.

**SCR-14.7** A name form (`Your name`, field `display_name`, max 40 characters, prefilled) saved with `Save` via
the update-display-name action, with the note `Friends see this name.`

**SCR-14.8** `New check-ins are shared with friends` / `only for me` reflects the profile's default visibility
(shared unless it is `private`, including when there is no profile); `Change` sets it to the other value.

**SCR-14.9** When some check-ins are private, it says `N of your check-ins is/are private (🔒). …` and offers
`Share all N with friends` (the share-all action); hidden when there are none.

**SCR-14.10** At the bottom: the export button, the user's email, sign out and delete account.

**SCR-14.11** For an admin, a `🛠️ Admin` link to `/admin` is shown above the export button. Nobody else sees it.

## §15 Friends (`/friends`)

**SCR-15.1** Titled `Friends`, back → `/me`. The `Add friends` section shows the invite link
`https://afishionado.app/u/<my id>` and the add-by-email form.

**SCR-15.2** With no friends the `Friends (0)` section says `No friends yet. Their shared check-ins will show up
in your feed.`; the request sections are hidden when empty.

**SCR-15.3** `Friend requests` lists incoming requests with `Accept` (add-friend action for that person) and
`Decline` (remove-friend); `Friends (N)` lists accepted friends; `Waiting for them to accept` lists outgoing
requests with `Cancel` (remove-friend). Each person shows an upper-cased initial and their name (`Someone` when
unknown) linking to `/u/<id>`.

## §16 Someone's profile (`/u/[id]`)

**SCR-16.1** Visiting one's own id redirects to `/me`.

**SCR-16.2** An id with no profile is a 404.

**SCR-16.3** The title is the person's display name (`Someone` when null), back → `/friends`. For a stranger:
`Add friend`, `Block`, and `Once you're friends, you'll see the check-ins <name> shares.`

**SCR-16.4** A request the user sent shows `Request sent · Cancel`; one they received shows `Accept` and
`Decline`. `Block` is offered in every non-blocked state.

**SCR-16.5** When the user has blocked them, only `Unblock` is shown (no note, no check-ins).

**SCR-16.6** For a friend: `Friends ✓ · Unfriend`, stats `Shared check-ins` (all shared) and `Tins` (distinct),
a `Badges` section with only the badges earned from shared check-ins, and `Recent check-ins` — the 20 newest by
`tried_on` — as cards with toast counts.

**SCR-16.7** A friend who has shared nothing: `<name> hasn't shared any check-ins yet.` and `No badges yet.`

**SCR-16.8** Check-ins are only asked for when the two are friends, and only shared ones; a stranger's
check-ins never show, even ones RLS would return to an admin because they were reported.

## §17 Reset password (`/reset-password`)

**SCR-17.1** Reached from the reset email (already signed in by the auth callback). Shows a home link
(`afishionado home` → `/`), `Choose a new password.`, and two required password fields (`New password`,
`New password again`) with a minimum length of 6 and `autocomplete="new-password"`.

**SCR-17.2** If the two passwords differ, `Those passwords don't match.` is shown and nothing is sent.

**SCR-17.3** Otherwise the password is updated through Supabase auth, then the app replaces the route with `/`
and refreshes.

**SCR-17.4** A Supabase error message is shown as-is and the button becomes usable again.

**SCR-17.5** While saving, the button reads `One moment…` and is disabled.

## §18 Admin (`/admin/…`)

Tools for the app's owner to fix bad data and act on reports. Admins are listed in `public.admins` (database
spec); what each button does is in the server spec (`src/app/admin-actions.ts`) and the components spec (§12).
Admin pages are never saved for offline use: the service worker only keeps `/offline` and build files (OFF-6).

**SCR-18.1** Every admin page calls `requireAdmin()`: signed-out visitors are redirected to `/login`, and a
signed-in user who is not an admin gets a 404. The page header is inside the data boundary, so nothing about
the page shows before the check passes.

**SCR-18.2** `/admin` is titled `Admin`, back → `/me`. It links to `/admin/tins` (`🥫 Tins`, the number of tins,
plus ` · N hidden` when some have status `rejected`), `/admin/brands` (`🏷️ Brands`, the number of brands) and
`/admin/reports` (`🚩 Open reports`, the number of reports). `Newest tins added by people` lists the 20 newest
tins with `created_by` set (newest `created_at` first), each linking to its edit page with `Added <date>`; with
none it says `Nobody has added a tin yet.`

**SCR-18.3** `/admin/tins` is titled `Tins`, back → `/admin`. It lists every tin, hidden ones included (marked
`Hidden`; status `pending` is marked `Pending`), sorted by brand then name, up to 200, each linking to
`/admin/tins/<id>`, under `N tins, hidden ones included. Tap one to edit it.` The search form (field `q`,
submitting to `/admin/tins`) matches tin name, fish or kind (case-insensitive, partial), brand name, or an exact
barcode. With no match: `No tins match.`

**SCR-18.4** `/admin/tins/[id]` is titled `Edit tin`, back → `/admin/tins`, with `View` → `/tins/<id>`. An
unknown id is a 404. A summary shows brand, name and `N check-ins` (from `product_stats`, `1 check-in`
singular), plus ` · Hidden from everyone` for a hidden tin. Below it is the tin edit form (UI-12.1), saving with
`updateTin` bound to the tin's id, with every brand (A–Z) to choose from.

**SCR-18.5** The `Hide` section offers hide / show for the tin's current state (UI-12.5). At the bottom, the delete
button gets the tin's check-in count, so it is disabled when the tin has check-ins (UI-12.6).

**SCR-18.6** `Merge into another tin` lists tins to merge this one into, each with `Merge into this` (UI-12.7):
by default the brand's other tins (`Other <brand> tins:`), or with `?q=` (search form submitting to the same
page) every tin matching as in SCR-18.3, up to 30. The tin itself is never offered. With none: `No other tins
found.`

**SCR-18.7** `/admin/brands` is titled `Brands`, back → `/admin`. It lists every brand A–Z with its country and
`N tins` (`1 tin` singular), each linking to `/admin/brands/<id>`. `?q=` filters by brand name
(case-insensitive, partial); with no match: `No brands match.`

**SCR-18.8** `/admin/brands/[id]` is titled `Edit brand`, back → `/admin/brands`; an unknown id is a 404. It shows
the brand edit form (UI-12.4) bound to the brand's id, a `N tins` section listing the brand's tins (hidden
included) linking to their edit pages, `Merge into another brand` with every brand to choose from (UI-12.9), and
the delete button with the brand's tin count (UI-12.8).

**SCR-18.9** `/admin/reports` is titled `Reports`, back → `/admin`; with none it says `No open reports.` Each
report, newest first, shows `<date> · reported by <name>` (`Someone` without a name), the reason (`No reason
given.` when empty), `Reported person:` linking to `/u/<id>` (the report's `reported_user`, else the check-in's
owner; `Someone (no name)` when they have no display name), and the reported check-in: the photo (signed URL),
brand and tin name linking to the tin's edit page, the rating as stars and the note. Its action buttons
(UI-12.10) are told the report, check-in and person ids and whether there is a photo, a note and a name.

**SCR-18.10** A report whose check-in is gone still shows: `The check-in has been deleted.` (no `checkin_id`) or
`The check-in can't be found.` (the row isn't readable), with only the actions that still apply (dismiss, and
clear name when the person has one).

## Traceability

| Requirement | Test file(s) (under `tests/screens/`) |
|---|---|
| SCR-1.1, 1.3, 1.4 | public.test.tsx |
| SCR-1.2 | auth.test.tsx, diary.test.tsx, tins.test.tsx |
| SCR-2.1 – 2.6 | public.test.tsx |
| SCR-3.1 – 3.11 | diary.test.tsx |
| SCR-4.1, 5.1 – 5.5, 6.1 | tins.test.tsx |
| SCR-5.6, 14.11 | admin.test.tsx |
| SCR-7.1 – 7.3, 8.1 – 8.8, 9.1 – 9.2 | checkin.test.tsx |
| SCR-10.1 – 10.6, 11.1 – 11.2 | scan.test.tsx |
| SCR-12.1 – 12.2, 13.1 – 13.2 | photos-wishlist.test.tsx |
| SCR-14.1 – 14.10 | me.test.tsx |
| SCR-15.1 – 15.3, 16.1 – 16.8 | friends.test.tsx |
| SCR-17.1 – 17.5 | reset-password.test.tsx |
| SCR-18.1 – 18.10 | admin.test.tsx (the admin buttons are stubbed; their behaviour is UI-12) |

Not automated: the streaming behaviour itself (the skeleton appearing while data loads) needs a real Next
server; tests render each page to completion with `react-dom/static`'s `prerender` and check the finished
HTML. RLS is emulated by fixtures (the fake client returns only rows the user could read); the policies
themselves belong to the database spec.
