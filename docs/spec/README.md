# afishionado specification

This folder describes what afishionado does, written down from the app as built (December 2026). Each
area has numbered, testable requirements (e.g. **DB-7.6**), and every requirement is checked by an
automated test that names its ID. Change the spec and the tests together.

| Area | Spec | Prefix | Requirements | Tests |
|---|---|---|---|---|
| Domain rules: fish, kinds and packings, badges, dates, barcodes, friends, photos, sharing, share cards, native shell | [domain.md](domain.md) | DOM- | 89 | `tests/domain/` |
| Database: tables, constraints, triggers, functions, row-level security, photo storage, seed catalog, admin | [database.md](database.md) | DB- | 79 | `tests/database/` |
| Server: server actions, sign-in gate (proxy), email-link routes, Supabase clients, robots/sitemap/manifest, admin actions | [server.md](server.md) | SRV- | 91 | `tests/server/` |
| UI components: forms, star rating, search, scanner, sharing, export, friends and moderation buttons, admin forms | [components.md](components.md) | UI- | 87 | `tests/components/` |
| Screens: every page, what it shows and reads, empty states, redirects and navigation, admin pages | [screens.md](screens.md) | SCR- | 91 | `tests/screens/` |
| Offline: saved catalog, queued check-ins and scans, upload, service worker, the /offline page | [offline.md](offline.md) | OFF- | 82 | `tests/offline/` |

Each spec ends with a traceability table that maps requirements to test files.

## Running the tests

```bash
npm test            # all tests, once (about 15 s)
npm run test:watch  # re-run on change
npm run typecheck   # generates Next's route types, then tsc
npm run lint
```

The Tests workflow (`.github/workflows/test.yml`) runs lint, typecheck and the tests on every push.

How the tests work:

- **Vitest** (`vitest.config.mts`), with `@/` mapped to `src/`. Files that render React start with
  `// @vitest-environment jsdom` and use Testing Library.
- **Database tests** run the real migrations and seed in PGlite (Postgres compiled to WebAssembly,
  in-process), behind a small shim for Supabase's `auth` and `storage` schemas
  (`tests/database/db.ts`). Row-level security is exercised for real, as each test user.
- **Server and screen tests** replace the Supabase client with in-memory fakes and mock
  `next/navigation`, `next/cache` and `next/headers`. Async Server Components are rendered with
  `react-dom/static`'s `prerender` (`tests/screens/helpers/render.ts`).
- **Offline tests** use `fake-indexeddb`, and run `public/sw.js` in a Node `vm` with fake caches.

Not automated (needs a real device or browser): the camera and barcode decoding, the native share
sheet and back button, the service worker's real lifecycle, how the share card looks, and the loading
skeleton while it streams.

## Bugs the tests found (all fixed on 2026-12-16)

| Requirement | Bug | Fix |
|---|---|---|
| SRV-10.4, SRV-11.3, UI-10.5 | Open redirect: `?next=/\evil.com` (or a tab inside the path) passed the "same-site" check after email links and sign-in, and went to another site. | `src/lib/safe-next.ts`, used by `/auth/callback`, `/auth/confirm` and `LoginForm` |
| DB-7.6 | Whoever received a friend request could rewrite who sent it while accepting, and so befriend anyone and read their friends-only check-ins. | Migration 0007: only `status` and `accepted_at` can be updated |
| DB-7.9 | A blocked person could still send friend requests to whoever blocked them. | Migration 0007: `is_blocked()` checks blocks in both directions |
| DB-13.5 | Anyone who knew a photo's path could read it by putting that path on their own check-in. | Migration 0007: shared photos must be in the check-in owner's folder |
| OFF-8.5 | A second person on the same phone saw (and could delete) the first person's queued check-ins. | `OfflineSync` / `OfflineApp` filter by user |
| OFF-3.9, OFF-3.10, UI-2.11, UI-2.12 | On an offline phone, a new check-in showed the edit-only "Changes to a check-in need a connection" message, instead of the actual reason. | `CheckinForm` |
| UI-2.13 | Editing a check-in whose photo preview failed to load deleted the photo on save. | `CheckinForm` keeps it unless removed |

**Migration 0007 must be run on the live database** (Supabase SQL editor), like the earlier ones.
