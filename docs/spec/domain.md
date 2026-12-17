# Domain library spec

**Scope.** Pure and shared library code used by both the server pages and the client components:
the tin catalogue vocabulary (`src/lib/types.ts`, `src/lib/fish.ts`), badge rules (`src/lib/badges.ts`),
date formatting (`src/lib/format.ts`), barcode handling and the Open Food Facts lookup (`src/lib/barcode.ts`),
friendship and toast helpers (`src/lib/social.ts`), signed photo URLs (`src/lib/photos.ts`), the native
app shell (`src/lib/native.ts`), sharing a file (`src/lib/share.ts`), photo resizing (`src/lib/resize-image.ts`),
the share-card image (`src/lib/share-card.ts`) and configuration constants (`src/lib/site.ts`,
`src/lib/supabase/config.ts`). Types in `types.ts` (`Brand`, `Product`, `Checkin`, `Profile`, `Visibility`)
are checked by the TypeScript compiler, not by tests.

## §1 Catalogue vocabulary

**DOM-1.1** The fish (`SPECIES`) are, in display order: sardines, mackerel, anchovies, tuna, salmon, trout,
herring, mussels, cockles, clams, oysters, octopus, squid, other.

**DOM-1.2** The packed-in options (`PACKINGS`) are, in display order: olive oil, sunflower oil, tomato sauce,
escabeche, spicy, lemon, smoked, brine, water, ink, other.

**DOM-1.3** Every fish has a non-empty starter list of kinds (`SUBSPECIES`) except cockles and other, which
have none. Only fish from `SPECIES` have kinds. For example tuna: albacore, yellowfin, skipjack, bluefin,
bigeye, tongol; sardines: european, brisling, pacific, sardinella.

**DOM-1.4** `kindsFor(fish)` returns that fish's kinds, or an empty list for a fish without kinds, an
unknown fish or an empty string.

**DOM-1.5** Kind names are lower-case and unique within a fish.

**DOM-1.6** `PRODUCT_SELECT` loads a product with its brand embedded as `brand`
(`*, brand:brands(*)`); `CHECKIN_SELECT` loads a check-in with its product (and the product's brand)
embedded as `product` (`*, product:products(*, brand:brands(*))`).

## §2 Tin wording

**DOM-2.1** `packingsOf(tin)` returns `tin.packings` when it has at least one entry.

**DOM-2.2** Otherwise it returns `[tin.packing]` when the older single value is set, else an empty list.

**DOM-2.3** `fishLabel(tin)` is `"species (kind)"`, e.g. "tuna (albacore)", or just the species when the
kind is null or empty.

**DOM-2.4** `fishSummary(tin)` is the fish label and the packings joined with ", ", separated by " · "
(e.g. "tuna (albacore) · olive oil, tomato sauce"); with no packings it is just the fish label.

## §3 Badges

Badges are worked out from a diary's check-ins every time; nothing is stored.

**DOM-3.1** There are 23 badges, each with an id, icon, name and description, in this fixed order:
first-tin, regular, devotee, afishionado ("True Afishionado", "50 check-ins"), centurion, explorer,
collector, school, sardine, mackerel, anchovy, shellfish, tentacles, ink, spicy, smoked, passport,
globetrotter, brands, photographer, perfect, critic, loyal. `ALL_BADGES` lists them all.

**DOM-3.2** An empty diary earns no badges.

**DOM-3.3** Check-in counts: First Tin at 1, Regular at 10, Devotee at 25, True Afishionado at 50,
Centurion at 100 check-ins (repeat check-ins of one tin count).

**DOM-3.4** Distinct tins (product ids): Explorer at 10, Collector at 25.

**DOM-3.5** School of Fish: 5 distinct species.

**DOM-3.6** Sardine Squad, Holy Mackerel, Anchovy Aficionado: 5 check-ins of sardines, mackerel or
anchovies respectively.

**DOM-3.7** Shell Game: at least one check-in of mussels, clams, cockles or oysters. Eight Arms: at
least one of octopus or squid.

**DOM-3.8** Ink Blot: at least one tin packed in ink. Feeling Hot: 3 check-ins of tins packed spicy.
Smoke Signals: 3 check-ins of smoked tins. A packing counts wherever it appears in the tin's packings.

**DOM-3.9** Packed-in badges read packings through `packingsOf` (DOM-2.2), so tins with only the older
single packing value count.

**DOM-3.10** Passport: tins from 3 distinct brand countries; Globetrotter: 5. Brands with no country
are not counted.

**DOM-3.11** Brand Hopper: 10 distinct brands.

**DOM-3.12** Food Photographer: 10 check-ins with a photo.

**DOM-3.13** Perfect Tin: any rating of exactly 5. Tough Critic: any rating of 1 or less. Ratings are
compared as numbers, so numeric strings from the database count.

**DOM-3.14** Old Faithful: the same tin checked in 3 times.

**DOM-3.15** `earnedBadges(checkins)` returns the earned badges in the fixed order of DOM-3.1.

**DOM-3.16** `badgesUnlockedBy(checkin, all)` returns the badges earned by the check-ins created before
`checkin` (by `created_at`) plus `checkin` itself, minus those already earned without it. The order of
`all` does not matter and later check-ins are ignored.

**DOM-3.17** It works when `checkin` is missing from `all`, and copies of `checkin` in `all` are ignored.

## §4 Dates

**DOM-4.1** `formatDate("YYYY-MM-DD")` renders the date in US English as "Mon D, YYYY", e.g. "Jan 5, 2026".

**DOM-4.2** Only the first 10 characters (the date) are used, so a full timestamp shows its calendar date
with no timezone shift.

**DOM-4.3** `todayLocal()` returns the device's local calendar date as zero-padded "YYYY-MM-DD".

## §5 Barcodes

**DOM-5.1** `normalizeBarcode(raw)` removes every non-digit character.

**DOM-5.2** It returns the digits when there are 8 to 14 of them (EAN-8 up to GTIN-14), otherwise null.

**DOM-5.3** `barcodeVariants(code)` for a 12-digit UPC-A code returns `[code, "0" + code]`.

**DOM-5.4** For a 13-digit code starting with 0 it returns `[code, code without the leading 0]`.

**DOM-5.5** For any other code it returns `[code]`.

**DOM-5.6** `lookupOpenFoodFacts(code)` GETs
`https://world.openfoodfacts.org/api/v2/product/<code>.json?fields=product_name,product_name_en,brands,quantity`
with a `User-Agent` identifying afishionado and a 4-second timeout.

**DOM-5.7** On a found product it returns `{ name, brand, sizeG }`: the English name if present (trimmed),
the first comma-separated brand (trimmed), and the gram amount from `quantity`.

**DOM-5.8** Otherwise the name falls back to the local name; blank names or brands become null; grams
accept a dot or comma decimal and an optional space before "g" (any case) and are rounded to whole grams;
a quantity without grams (e.g. "80 ml", "4 oz") gives null.

**DOM-5.9** It returns null when Open Food Facts doesn't know the product (status ≠ 1 or no product), the
response isn't OK, the body isn't JSON, or the request errors or times out. It never throws.

## §6 Friends and toasts

**DOM-6.1** `getFriendships(supabase, me)` reads the friendship rows visible to the user and returns the
other user's id in `friends` (accepted, either direction), `incoming` (pending, addressed to me) and
`outgoing` (pending, sent by me).

**DOM-6.2** With no rows or a failed query all three lists are empty.

**DOM-6.3** `getRelationship(supabase, me, other)` is "self" when the ids are equal, without querying.

**DOM-6.4** It is "blocked" when `me` has blocked `other` (a `blocks` row with blocker = me and
blocked = other), whatever the friendship.

**DOM-6.5** Otherwise, from the friendship between the two: "friends" if accepted, "sent" if pending and
requested by me, "received" if pending and requested by the other user, "none" if there is no row.

**DOM-6.6** The friendship is looked up in both directions (requester/addressee either way round).

**DOM-6.7** `getNames(supabase, ids)` returns a map from each distinct id to its display name, or
"Someone" when the profile has none. It makes no query for an empty list.

**DOM-6.8** `getToasts(supabase, me, checkinIds)` returns, for each check-in with toasts, `{ count, mine,
names }`: the number of toasts, whether `me` toasted it, and the display names of the other toasters
("Someone" when unknown), in row order. Check-ins without toasts have no entry.

**DOM-6.9** It returns an empty map without querying for an empty list of check-ins.

## §7 Check-in photos

**DOM-7.1** `withPhotoUrls(supabase, checkins)` signs every set `photo_path` and `thumb_path` in the
`checkin-photos` bucket in a single request, valid for one hour (3600 s), and returns copies of the
check-ins with `photo_url` and `thumb_url` filled in (null for check-ins without a photo).

**DOM-7.2** A check-in with a photo but no thumbnail gets the photo URL as its `thumb_url`.

**DOM-7.3** When signing fails the URLs are null; the check-ins are still returned.

**DOM-7.4** When no check-in has a photo it returns the same list without calling storage.

**DOM-7.5** `photoPaths(checkin)` lists the photo and thumbnail storage paths that are set (to delete
with the check-in).

## §8 Native app shell

**DOM-8.1** `isNativeApp()` is true inside the Capacitor iOS/Android app and false in a browser.

**DOM-8.2** `nativeScan()` opens the phone's barcode scanner for EAN-13, EAN-8, UPC-A and UPC-E and
returns `{ code }` with the first code read.

**DOM-8.3** It returns `{ canceled: true }` when no code comes back or the scanner reports it was canceled.

**DOM-8.4** It returns `{ unavailable: true }` on any other scanner error (so the caller can fall back to
the in-page scanner).

**DOM-8.5** On Android, if Google's scanner module isn't installed it starts installing it in the
background (ignoring install failures) and returns `{ unavailable: true }` without scanning.

**DOM-8.6** `nativeShareFile(blob, filename, title, text?)` writes the file, base64-encoded, to the app's
cache folder under `filename` and opens the native share sheet with that file, the title and text
(the dialog titled with `title`). It returns null on success.

**DOM-8.7** It returns null when the user dismisses the sheet (an error mentioning "cancel", any case) and
"Couldn't open the share sheet." on any other failure, including failing to write the file.

**DOM-8.8** `nativeShareLink({ title, text, url })` opens the native share sheet with those values (dialog
titled with `title`); a dismissed sheet is not an error, other errors are thrown.

**DOM-8.9** `handleBackButton()` does nothing outside Android.

**DOM-8.10** On Android it makes the hardware back button go back one page, or exit the app when there is
no page to go back to.

## §9 Sharing a file

`shareFile(file, title, text)` must be called directly from a tap (iOS rejects `navigator.share` after an await).

**DOM-9.1** In the native app it delegates to `nativeShareFile` with the file's own name and returns its result.

**DOM-9.2** In a browser that can share the file (`navigator.canShare({ files: [file] })`), it opens the Web
Share sheet with the file, title and text and returns null.

**DOM-9.3** If the user dismisses the sheet (a DOMException named "AbortError") it returns null; any other
failure returns "Couldn't open the share sheet.".

**DOM-9.4** Without file sharing it downloads the file under its own name via an object URL, returns null,
and frees the object URL one second later.

## §10 Photo resizing

**DOM-10.1** `resizeImage(file, maxSide = 1600, quality = 0.82)` decodes the photo honouring its EXIF
orientation.

**DOM-10.2** It scales the image so its longest side is at most `maxSide` (default 1600 px), keeping the
aspect ratio.

**DOM-10.3** It never enlarges an image already within the limit.

**DOM-10.4** Dimensions are rounded to whole pixels.

**DOM-10.5** The result is a JPEG blob at the given quality (default 0.82); the decoded bitmap is released.

**DOM-10.6** It rejects with "Canvas not supported" when no 2D canvas is available, and "Could not encode
image" when encoding fails.

## §11 Share card

`renderShareCard({ photoUrl, brand, name, rating, note, meta })` draws a check-in as an image for sharing.

**DOM-11.1** The card is a 1080×1350 px (Instagram portrait) JPEG at quality 0.9.

**DOM-11.2** It shows the brand in capitals, the tin name, the rating to one decimal (e.g. "4.0"), the
`meta` line (date/place) in the footer and the "afishionado" wordmark (drawn as "a", "fish", "ionado").

**DOM-11.3** It draws five stars, the gold part filled in proportion to rating ÷ 5.

**DOM-11.4** The name wraps to at most two lines within the 936 px text width; text that doesn't fit ends
with "…" on the second line.

**DOM-11.5** The note, when present, has its whitespace collapsed and wraps to at most two lines the same
way; with no note nothing is drawn for it.

**DOM-11.6** The footer `meta` is cut to one line of at most 516 px (leaving room for the wordmark), ending
with "…" when cut.

**DOM-11.7** Text uses the page's `--font-display-face` and `--font-body` CSS font stacks, falling back to
"Georgia, serif" and "system-ui, sans-serif".

**DOM-11.8** Before drawing it preloads only the first font of each stack (bold 64 px display, 600 32 px
body, 400 34 px body); a failed font load is logged and does not stop the card.

**DOM-11.9** With a photo URL, the photo is downloaded and cover-cropped, centred, into a 936×720 frame
with rounded corners at (72, 72), then released.

**DOM-11.10** Without a photo URL nothing is downloaded and a large tin logo is drawn in the frame instead
(a small tin logo also sits beside the wordmark).

**DOM-11.11** If the photo can't be downloaded (non-OK status or network error) or decoded, a warning is
logged and the card is drawn with the tin logo instead.

**DOM-11.12** Where the canvas lacks `roundRect`, plain rectangles are used.

**DOM-11.13** It rejects with "Canvas not supported" without a 2D canvas and "Could not create the card"
when encoding fails.

## §12 Configuration

**DOM-12.1** The public contact address (`CONTACT_EMAIL`) is "hello@afishionado.app".

**DOM-12.2** `SUPABASE_URL` and `SUPABASE_KEY` come from `NEXT_PUBLIC_SUPABASE_URL` and
`NEXT_PUBLIC_SUPABASE_ANON_KEY` (empty strings when unset); `isConfigured` is true only when both are set.

**DOM-12.3** Check-in photos are stored in the `checkin-photos` bucket (`PHOTO_BUCKET`).

## Traceability

All files are under `tests/domain/`. Shared helpers: `fixtures.ts`, `fake-supabase.ts`, `canvas-mock.ts`.

| Requirements | Test file |
| --- | --- |
| DOM-1.1 – DOM-1.6, DOM-2.1 – DOM-2.4 | `catalog.test.ts` |
| DOM-3.1 – DOM-3.17 | `badges.test.ts` |
| DOM-4.1 – DOM-4.3 | `format.test.ts` |
| DOM-5.1 – DOM-5.9 | `barcode.test.ts` |
| DOM-6.1 – DOM-6.9 | `social.test.ts` |
| DOM-7.1 – DOM-7.5 | `photos.test.ts` |
| DOM-8.1 – DOM-8.10 | `native.test.ts` (Capacitor plugins mocked; real device behaviour not automated) |
| DOM-9.1 – DOM-9.4 | `share.test.ts` |
| DOM-10.1 – DOM-10.6 | `resize-image.test.ts` (canvas and `createImageBitmap` mocked) |
| DOM-11.1 – DOM-11.13 | `share-card.test.ts` (canvas, fonts, fetch and `createImageBitmap` mocked; visual layout not automated) |
| DOM-12.1 – DOM-12.3 | `config.test.ts` |
