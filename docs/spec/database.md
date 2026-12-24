# Database (Supabase Postgres)

Scope: the data model, triggers, functions and row-level security that back afishionado, plus the
starter catalog. Source files: `supabase/migrations/0001_init.sql`, `0002_photo_thumbnails.sql`,
`0003_barcodes.sql`, `0004_social.sql`, `0005_delete_account.sql`,
`0006_subspecies_and_packings.sql`, `0007_social_policy_fixes.sql`, `0008_admin.sql` and
`supabase/seed.sql`.

All requirements are verified against a real Postgres (PGlite, in-process WASM) in
`tests/database/`. "Signed-in user" means the `authenticated` role with `auth.uid()` = their id;
"signed out" means the `anon` role. Tables are reached through the Supabase API, so the API roles
hold table privileges and RLS policies are what restrict them.

**Test environment shim.** PGlite has no Supabase, so `tests/database/db.ts` creates, before the
migrations: the roles `anon`, `authenticated`, `service_role` (bypassrls); `auth.users (id, email,
raw_user_meta_data, created_at)` and `auth.uid()` (reads `request.jwt.claim.sub`); `storage.buckets`,
`storage.objects (id, bucket_id, name, owner, created_at)` with RLS enabled and
`storage.foldername(name)`; Supabase-style grants (usage on `public`/`auth`/`storage`, default
privileges on tables, functions and sequences in `public` for the three API roles). No extension is
needed (`gen_random_uuid()` is built in). Every migration and the seed run unmodified.

## §1 Migrations and environment

**DB-1.1** Migrations 0001–0008 apply cleanly in filename order on a Supabase database, followed by
`seed.sql`.

**DB-1.2** The public tables are exactly `admins`, `profiles`, `brands`, `products`, `checkins`,
`wishlist`, `friendships`, `blocks`, `toasts`, `reports`, and every one has row-level security enabled.

**DB-1.3** Signed-out callers read no rows from any public table, cannot insert, and get
"permission denied" calling `product_stats`, `set_product_barcode`, `are_friends`,
`find_profile_by_email`, `delete_my_account`, `is_admin`, `is_reported_checkin`,
`admin_merge_products`, `admin_merge_brands`, `admin_delete_product`, `admin_delete_brand` and
`admin_clear_display_name` (execute is revoked from `public` and `anon` and granted only to
`authenticated`). Signed-out callers get "permission denied" reading `admins`. All policies are
`to authenticated`.

## §2 Profiles

**DB-2.1** `profiles` has `id` (uuid primary key, references `auth.users`, cascade delete),
`display_name` (text, nullable), `created_at` (default now()) and `default_visibility`
(not null, default `'friends'`) — the visibility new check-ins start with.

**DB-2.2** Creating an auth user creates their profile automatically (trigger
`on_auth_user_created` → `handle_new_user`). `display_name` is the sign-up metadata's
`display_name`, or else the part of the email before `@`.

**DB-2.3** Any signed-in user can read every profile.

**DB-2.4** A user can update only their own profile row (and cannot change its id to another
user's). Nobody can insert or delete profiles through the API.

**DB-2.5** `default_visibility` accepts only `'private'` or `'friends'`.

## §3 Brands

**DB-3.1** `brands` has `id` (uuid, generated), `name` (not null), `country` (nullable),
`created_by` (references `auth.users`, set null on delete) and `created_at`.

**DB-3.2** Brand names are unique ignoring case (`brands_name_unique` on `lower(name)`), e.g.
"ortiz" is refused while "Ortiz" exists.

**DB-3.3** Any signed-in user can read every brand.

**DB-3.4** A signed-in user may insert a brand only with `created_by` = themselves (missing or
someone else's id is refused). Only admins can update or delete brands (§16).

## §4 Products (tins)

**DB-4.1** `products` has `id`, `brand_id` (not null, references `brands`, cascade delete),
`name` (not null), `species` (not null), `subspecies` (nullable), `packing` (legacy single value),
`packings` (text[], not null, default `{}`), `size_g` (must be > 0), `barcode`, `image_url`,
`status` (not null, default `'approved'`, one of `approved`/`pending`/`rejected`), `created_by`
(set null on delete) and `created_at`. Deleting a brand deletes its tins.

**DB-4.2** A barcode can belong to at most one tin; any number of tins may have no barcode.

**DB-4.3** Indexes: unique `lower(brands.name)`; partial unique `products(barcode) where barcode is
not null`; `products(brand_id)`, `products(species)`, `products(species, subspecies)`, GIN on
`products(packings)`; `checkins(user_id, tried_on desc, created_at desc)`, `checkins(product_id)`;
unique `friendships(least(requester, addressee), greatest(requester, addressee))`,
`friendships(addressee)`.

**DB-4.4** Approved tins are visible to every signed-in user; pending and rejected tins only to
their creator.

**DB-4.5** A signed-in user may insert a tin only with `created_by` = themselves; it is approved
unless they say otherwise. Only admins can update or delete tins (§16); other users add barcodes via
§12.

**DB-4.6** On insert, `packing` and `packings` are kept in step (trigger `products_sync_packing`):
if `packings` is non-empty, `packing` becomes its first entry (packings wins over a conflicting
`packing`); if `packings` is empty and `packing` is set, `packings` becomes `[packing]`; with
neither, `packing` is null and `packings` is `{}`. A null `packings` is stored as `{}`.

**DB-4.7** On update, changing `packings` sets `packing` to its first entry (null when empty);
otherwise changing `packing` sets `packings` to `[packing]` (or `{}` when null). Other updates leave
both alone.

**DB-4.8** Migration 0006 backfills existing tins: a non-null `packing` is copied into an empty
`packings`; an empty `subspecies` is set from the name using a per-fish pattern list (first match in
list order, case-insensitive, some patterns whole-word, only patterns for the tin's own species);
packed-in tags found in the name (olive oil, sunflower oil, tomato sauce, escabeche, spicy, lemon,
smoked, brine, water, ink) are appended in that order after existing entries, without duplicates.
Nothing is removed.

## §5 Check-ins

**DB-5.1** `checkins` has `id`, `user_id` (default `auth.uid()`, cascade on user delete),
`product_id` (must exist, cascade on tin delete), `rating` (numeric 0.5–5 in steps of 0.5,
required), `note`, `location`, `photo_path`, `thumb_path` (thumbnail path, 0002), `tried_on`
(default today), `visibility` (not null, default `'private'`, one of `private`/`friends`) and
`created_at`. Check-ins that existed before 0004 are private.

**DB-5.2** Only the owner can insert (as themselves), update or delete a check-in; an update
cannot hand the check-in to another user.

**DB-5.3** A `private` check-in is visible only to its owner.

**DB-5.4** A `friends` check-in is also visible to the owner's accepted friends — not to pending
requesters or strangers, and not when either person has blocked the other (even if a friendship row
still exists). Friends cannot modify it.

**DB-5.5** `product_stats(product_id)` returns the average rating across every user's check-ins of
that tin (any visibility), rounded to 2 decimals, and the count; with no check-ins it returns a null
average and 0. It never exposes individual check-ins.

## §6 Wishlist

**DB-6.1** `wishlist` is keyed by (`user_id`, `product_id`); `user_id` defaults to the caller; a tin
can be on a user's wishlist once.

**DB-6.2** Users see, add and remove only their own wishlist entries.

## §7 Friendships

**DB-7.1** `friendships (requester, addressee, status, created_at, accepted_at)`: status defaults to
`'pending'` and must be `pending` or `accepted`; requester ≠ addressee; both cascade on user delete.

**DB-7.2** There is at most one friendship per pair of people, whichever way round it was requested.

**DB-7.3** A friendship row is visible only to its requester and addressee.

**DB-7.4** A user can insert a request only as the requester and only with status `pending`.

**DB-7.5** Only the addressee can accept (set status `accepted`); the requester cannot, and an
accepted friendship cannot be set back to pending.

**DB-7.6** Accepting cannot change who the friendship is between (the addressee may change only the
status / `accepted_at`). See "Fixed bugs".

**DB-7.7** Either person can delete the row (cancel, decline or unfriend); nobody else can.

**DB-7.8** A user cannot send a request to someone they have blocked.

**DB-7.9** A user cannot send a request to someone who has blocked them. See "Fixed bugs".

## §8 Blocks and `are_friends`

**DB-8.1** `blocks (blocker, blocked, created_at)`, keyed by the pair; `blocker` defaults to the
caller; nobody can block themselves; blocking the same person twice is refused.

**DB-8.2** Users see, create (only as blocker) and delete only their own blocks; the blocked person
cannot see the block.

**DB-8.3** Blocking someone deletes any friendship or pending request between the two, either way
round. Unblocking does not restore it.

**DB-8.4** `are_friends(a, b)` is true exactly when an accepted friendship exists between a and b
(either direction) and neither has blocked the other; it is symmetric.

## §9 Finding people

**DB-9.1** `find_profile_by_email(email)` returns at most one `(id, display_name)` for the user
whose email equals the input ignoring case and surrounding spaces. No partial or wildcard matching;
unknown emails return nothing.

## §10 Toasts

**DB-10.1** `toasts` is keyed by (`checkin_id`, `user_id`); one toast per person per check-in;
`user_id` defaults to the caller and must be the caller.

**DB-10.2** A user can toast only a check-in they can see (their own, or a friend's shared one; see DB-16.21).

**DB-10.3** Toasts are visible to a user exactly when the check-in is visible to them (e.g. they
disappear for friends when the owner makes the check-in private).

**DB-10.4** Users can remove only their own toasts; toasts cannot be edited.

**DB-10.5** Deleting a check-in deletes its toasts.

## §11 Reports

**DB-11.1** A signed-in user can file a report only as reporter (default `auth.uid()`);
`checkin_id`, `reported_user` and `reason` are optional. A `checkin_id` must be a check-in the
reporter can see, and a `reported_user` given with it must be that check-in's owner (DB-16.10).

**DB-11.2** Only admins can read and delete (dismiss) reports through the API (DB-16.9); nobody can
update them. For anyone else, including the reporter, an insert that asks for the row back
(`returning`) is refused.

**DB-11.3** Deleting the reported check-in keeps the report with `checkin_id` cleared; deleting the
reporter or reported user deletes the report (§14).

## §12 Barcodes: `set_product_barcode(product_id, barcode)`

**DB-12.1** Sets the barcode of a tin that has none and that the caller can see (approved, or their
own), returning `true`. Barcodes are 8–14 digits.

**DB-12.2** Returns `false` and changes nothing when the code is not 8–14 digits only, the code is
already on another tin, the tin already has a barcode, the tin is someone else's pending tin, or the
tin does not exist.

## §13 Photo storage (bucket `checkin-photos`)

**DB-13.1** The bucket `checkin-photos` exists and is private (not public).

**DB-13.2** Users can upload only into their own folder (`<user id>/…`) of that bucket; uploads to
another user's folder, the bucket root or another bucket are refused.

**DB-13.3** Users can read and delete the photos in their own folder; nobody can delete another
user's photo.

**DB-13.4** A user can also read the photo and thumbnail objects of a check-in that is visible to
them (so friends see photos on shared check-ins), but not those of check-ins they cannot see.

**DB-13.5** A photo is readable by others only through a check-in its owner made visible to them.
See "Fixed bugs".

## §14 Account deletion: `delete_my_account()`

**DB-14.1** Called with no signed-in user it raises `Not signed in`.

**DB-14.2** It deletes the caller's auth user and with it their profile, check-ins, wishlist,
friendships and requests (either side), blocks (either side), toasts they gave and toasts on their
check-ins, reports they filed and reports about them. Brands and tins they added stay in the catalog
with `created_by` cleared. Other users' data is untouched. (Photos are removed by the app through
the Storage API beforehand; see app-level spec.)

## §15 Seed catalog

**DB-15.1** `seed.sql` adds 22 brands, each with a country, and 45 tins (at least one per brand).
Every seeded tin is approved and has no creator. Most have no barcode; the five photographed with a
readable maker's barcode carry it (Patagonia Provisions lemon herb mussels, Ekone smoked oysters,
Da Morgada stuffed calamari, Matiz giant calamari, Henry & Lisa's wild sardines), each with a valid check digit. A barcode another
tin already has is left off, so re-running the seed never breaks barcode uniqueness. Re-running it
also fills in a missing size or barcode on those tins, and never overwrites one that is set. Every tin uses a fish from `SPECIES`, a kind (if
any) from `SUBSPECIES` for that fish, and one or more packed-in values from `PACKINGS`
(`src/lib/types.ts`); `packing` equals the first of `packings`. E.g. Ortiz "Bonito del Norte" is
tuna / albacore / olive oil.

**DB-15.2** Re-running the seed adds nothing (brands skipped on conflict, tins skipped when the same
brand already has a tin of that name, ignoring case).

**DB-15.3** Seeded tins are readable by every signed-in user.

## §16 Admin

The app's owner moderates the shared catalog and reports. Admins are the users listed in
`public.admins`; they are added only in the Supabase SQL editor. Admins see someone else's check-in
only while it has a report against it, so moderating doesn't open anyone's private diary.

**DB-16.1** `admins (user_id, created_at)`: `user_id` is the primary key and references
`auth.users` (cascade delete). A signed-in user can read only their own row; the API roles hold only
`select` on the table (anon nothing), so nobody, admins included, can add, change or remove an admin
through the API.

**DB-16.2** `is_admin()` (security definer) is true exactly when the caller is in `admins`.

**DB-16.3** Admins read every tin whatever its status, and update any tin (incl. hiding it with
status `rejected` and unhiding it). Barcode uniqueness and the packing sync still apply. Other users
still cannot update tins, including their own.

**DB-16.4** Admins can delete a tin only when no check-in (by anyone, any visibility) references it,
because the delete would cascade to those check-ins. Other users cannot delete tins.

**DB-16.5** Admins update any brand (names stay unique ignoring case) and delete a brand only when
it has no tins (any status). Other users cannot update or delete brands.

**DB-16.6** `admin_merge_products(from, into)` moves every check-in of `from` (all users, any
visibility) to `into`, adds `into` to the wishlist of everyone who had `from` (once, keeping the
earlier entry on conflict), copies `from`'s barcode and size to `into` where `into` has none (never
overwriting), deletes `from`, and returns the number of check-ins moved. Toasts and reports on the
moved check-ins are kept. Both tins are locked for the duration.

**DB-16.7** `admin_merge_products` raises and changes nothing when the caller is not an admin
(`Only admins can merge tins`, 42501), `from` = `into`, either tin does not exist (`Tin not found`),
or `into` is not approved (`Unhide the tin you are merging into first`), so check-ins never end up
on a tin their owners cannot read.

**DB-16.8** `admin_merge_brands(from, into)` moves every tin of `from` (any status) to `into`,
deletes `from` and returns the number of tins moved. It raises for non-admins
(`Only admins can merge brands`), `from` = `into` and a missing brand (`Brand not found`).

**DB-16.9** Admins read and delete (dismiss) every report; nobody can update reports. Non-admins
still read none (DB-11.2).

**DB-16.10** A report naming a `checkin_id` is accepted only if the reporter can see that check-in
(their own, or a friend's shared one), and its `reported_user`, if given, must be the check-in's
owner. Reports about a person alone (no check-in) are allowed. This keeps a stranger from making
someone's private check-in visible to admins by reporting its id.

**DB-16.11** An admin sees another user's check-in (any visibility, friend or not) only while at
least one report names it (`is_reported_checkin(id)`, security definer); once the reports are
dismissed it is hidden again. Unreported check-ins stay invisible to admins and cannot be updated or
deleted by them.

**DB-16.12** On another user's reported check-in, an admin's update may only set `note`,
`photo_path` and/or `thumb_path` to null; any other change (rating, tin, visibility, owner,
location, a new note or photo) raises `Admins can only remove the note or photo of someone else's
check-in` (trigger `checkins_guard_admin_edit`). Owners edit their own check-ins as before, and
security definer functions (the merge) are not affected.

**DB-16.13** Admins delete a reported check-in (its reports stay, with `checkin_id` cleared); they
cannot delete unreported check-ins.

**DB-16.14** Admins read and delete the photo and thumbnail objects in `checkin-photos` of a reported
check-in, only when the object sits in the folder of that check-in's owner. They cannot read or
delete other photos; non-admins cannot delete others' photos. The policy finds the photo through the
check-in's `photo_path`/`thumb_path`, so objects must be deleted before the paths are cleared.

**DB-16.15** `admin_clear_display_name(user_id)` sets the display name of a person named as
`reported_user` in some report to null. It raises for non-admins (`Only admins can clear display
names`) and for a person nobody has reported.

**DB-16.16** `0008_admin.sql` can be run again on a database that already has it, without errors and
keeping the admins.

**DB-16.17** `admin_delete_product(id)` (security definer) locks the tin, then deletes it and returns
`true` when no check-in references it, or returns `false` and deletes nothing when one does. It
raises for non-admins (`Only admins can delete tins`, 42501) and for a missing tin (`Tin not
found`). The lock makes a check-in added meanwhile wait, so none is lost to the cascade.

**DB-16.18** `admin_delete_brand(id)` likewise deletes a brand and returns `true` only when it has no
tins (hidden ones included), else returns `false`. It raises for non-admins (`Only admins can delete
brands`) and a missing brand (`Brand not found`).

**DB-16.19** A hidden (or pending) tin stays readable to anyone who can see a check-in of it (their own, or
a friend's shared one) or has it on their wishlist, so hiding a tin never breaks a diary, feed or export.
Nobody else can read it.

**DB-16.20** `is_reported_checkin` answers `false` to anyone but an admin, so nobody else can tell whether
a check-in has been reported.

**DB-16.21** Toasts can be read and added only on the person's own check-ins or a friend's (replacing the
"check-ins you can see" rule of §10), so an admin can't toast, or read toasts on, a stranger's check-in
they can see only because it was reported.

## Fixed bugs

These three holes were found by the tests on 2026-12-16 and closed by
`0007_social_policy_fixes.sql` (column-level update grant on `friendships`, a security definer
`public.is_blocked(a, b)` for the block check, and a folder-owner check on shared photos).
The descriptions below are kept as the record of what each test guards against.

1. **DB-7.6** — `0004_social.sql:42` policy "the invited person accepts" checks only
   `addressee = auth.uid() and status = 'accepted'`, so the addressee of any request can run
   `update friendships set requester = <anyone>, status = 'accepted'` and become accepted friends
   with a user who never asked, then read that user's friends-only check-ins and photos. Fix: grant
   column-level update (`revoke update on public.friendships from authenticated; grant update
   (status, accepted_at) on public.friendships to authenticated;`) or add a before-update trigger
   that rejects changes to `requester`/`addressee`.
2. **DB-7.9** — `0004_social.sql:99` restrictive policy "no requests across a block" queries
   `public.blocks` under the caller's RLS, which only shows blocks the caller made. A blocked person
   therefore can still send requests to the person who blocked them (which then appear in the
   blocker's incoming list). Fix: check through a `security definer` helper, e.g.
   `public.is_blocked(a uuid, b uuid)`, as `are_friends` does.
3. **DB-13.5** — `0004_social.sql:126` policy "friends read photos on shared checkins" grants read on
   any object whose name equals the `photo_path`/`thumb_path` of *any* check-in the caller can see —
   including the caller's own check-ins, whose paths they control. Anyone who knows a path (e.g. an
   ex-friend) can point their own check-in at it and keep reading the photo. Fix: also require the
   object's folder to be the check-in owner's: `and (storage.foldername(name))[1] = c.user_id::text`.

## Traceability

| Requirement | Test file |
|---|---|
| DB-1.1 – DB-1.3 | tests/database/schema.test.ts |
| DB-2.1, DB-2.2, DB-2.5 | tests/database/schema.test.ts |
| DB-2.3, DB-2.4 | tests/database/catalog.test.ts |
| DB-3.1, DB-3.2 | tests/database/schema.test.ts |
| DB-3.3, DB-3.4 | tests/database/catalog.test.ts |
| DB-4.1 – DB-4.3, DB-4.6 – DB-4.8 | tests/database/schema.test.ts |
| DB-4.4, DB-4.5 | tests/database/catalog.test.ts |
| DB-5.1 – DB-5.3, DB-5.5 | tests/database/catalog.test.ts |
| DB-5.4 | tests/database/social.test.ts |
| DB-6.1, DB-6.2 | tests/database/catalog.test.ts |
| DB-7.1 – DB-7.9 | tests/database/social.test.ts |
| DB-8.1 – DB-8.4 | tests/database/social.test.ts |
| DB-9.1 | tests/database/social.test.ts |
| DB-10.1 – DB-10.5 | tests/database/social.test.ts |
| DB-11.1 – DB-11.3 | tests/database/social.test.ts |
| DB-12.1, DB-12.2 | tests/database/catalog.test.ts |
| DB-13.1 – DB-13.5 | tests/database/storage-account.test.ts |
| DB-14.1, DB-14.2 | tests/database/storage-account.test.ts |
| DB-15.1 – DB-15.3 | tests/database/schema.test.ts |
| DB-16.1 – DB-16.21 | tests/database/admin.test.ts |
