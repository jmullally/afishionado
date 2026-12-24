# afishionado

A tasting diary for tinned fish. Like Untappd, but for sardines.

Log a tin, rate it with half-stars, add tasting notes and a photo, and keep a "want to try" list. Share check-ins with friends, toast theirs, and earn badges along the way. It works offline too: scan or search a tin in the shop, check in, and it uploads when you're back online.

**Stack:** Next.js 16 (App Router), Tailwind CSS 4, Supabase (Postgres, auth, storage). It is an installable web app (PWA), and the App Store and Google Play apps are Capacitor shells around the live site (see [docs/store-launch.md](docs/store-launch.md)).

## Features

- Email/password accounts, with password reset by email
- Catalog of 45 starter tins, searchable by brand, name, fish or kind, with filters by fish and then kind (e.g. tuna, then albacore)
- Each tin has its fish, an optional kind, and everything it is packed in (pick several, e.g. olive oil + tomato sauce + spicy)
- Add a missing tin (it goes straight into the catalog)
- Barcode scanning: scan a tin to find it (or look it up on Open Food Facts), and link a barcode to a catalog tin
- Check-ins: half-star rating, notes, photo, where you ate it, and the date, editable afterwards
- Tin pages with your ratings plus the community average
- Photo gallery, a **Share or save photo** button (the phone's share sheet) and share cards for a check-in
- "Want to try" wishlist
- Profile stats (check-in count, top tins, a breakdown by fish) and badges
- Friends: add by email or invite link, a friends feed, toasts on check-ins, mutual friends; each check-in is "Friends" or "Only me"
- Block people and report check-ins
- Admin pages for the owner: edit, hide, merge or delete tins and brands, and act on reports (remove a photo or note, delete a check-in, clear a display name)
- Offline mode: the catalog and your history are saved on the phone, and check-ins made offline upload later
- Download your diary (with photos) as a zip, and delete your account from inside the app

Check-ins are only visible to you, or to your accepted friends when you share them. Nothing is public.

## Setup

### 1. Supabase project

1. Create a free project at [supabase.com](https://supabase.com).
2. Open **SQL Editor**, then paste and run each file in `supabase/migrations/` in order (`0001_init.sql`, `0002_…`, and so on, through `0008_admin.sql`).
3. Run `supabase/seed.sql` the same way to load the starter catalog.
4. Under **Authentication → Sign In / Providers → Email**, either keep **Confirm email** on (users get a link) or turn it off so sign-up is instant. Turning it off is easiest for a private hobby app.
5. Under **Authentication → URL Configuration**, set **Site URL** and the redirect URLs (see Deploy below).
6. Make yourself an admin. Sign up in the app first, then run this in the **SQL Editor** with your email:

   ```sql
   insert into public.admins (user_id) select id from auth.users where email = 'you@example.com';
   ```

   An **Admin** link then appears on your profile page (`/me`), and an **Edit** link on each tin's page. The app has no way to make someone an admin; only the SQL Editor can. Remove a row from `admins` the same way to take it away.

### 2. Run locally

```bash
cp .env.local.example .env.local   # then fill in URL + anon key from Project Settings → API
npm install
npm run dev
```

Open http://localhost:3000. Without `.env.local`, the app shows a setup page instead.

### 3. Deploy

The live app is at **https://afishionado.app**. It's hosted on Vercel (Hobby plan) from the `main` branch of [jmullally/afishionado](https://github.com/jmullally/afishionado), and every push to `main` redeploys automatically. `www.afishionado.app` and `afishionado.vercel.app` keep working too.

How it was set up, in case you need to redo it:

1. Import the GitHub repo at [vercel.com/new](https://vercel.com/new); Next.js is detected automatically.
2. Add `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` under Environment Variables for Production and Preview.
3. Under **Vercel → Settings → Domains**, add `afishionado.app` (Production) and `www.afishionado.app` (redirecting to `afishionado.app`).
4. In **Porkbun DNS** for afishionado.app, delete the default parking records, then add:
   - `A` record: host blank, value `216.198.79.1`
   - `CNAME` record: host `www`, value `a81fdcbf443b38e6.vercel-dns-017.com`
5. In Supabase, go to **Authentication → URL Configuration**. Set **Site URL** to `https://afishionado.app` and add these redirect URLs:
   - `https://afishionado.app/auth/callback`
   - `https://afishionado.vercel.app/auth/callback`
   - `http://localhost:3000/auth/callback`

### 4. Put it on an iPhone

1. Open https://afishionado.app in **Safari**. It must be Safari, not Chrome.
2. Sign in, or create an account.
3. Tap the **Share** button (the square with an arrow), scroll down, and tap **Add to Home Screen**, then **Add**.
4. Open it from the new tin icon. It runs full-screen like a native app, and stays signed in.

## Spec and tests

`docs/spec/` describes what the app does, area by area, as numbered requirements (start at
[docs/spec/README.md](docs/spec/README.md)). `tests/` checks each requirement:

```bash
npm test           # all tests
npm run typecheck  # route types + tsc
npm run lint
```

The database tests run the real migrations in PGlite (in-process Postgres), so row-level security
is tested for real. GitHub Actions runs lint, typecheck and tests on every push.

## Project layout

```
src/app/(app)/        signed-in screens (diary, tins, check-in, scan, photos, me, wishlist, friends)
src/app/login         sign in / sign up
src/app/actions.ts    server actions (wishlist, add tin, barcodes, delete check-in, sign out, delete account)
src/app/social-actions.ts  friends, blocks, toasts, reports
src/app/offline       the page that works with no connection
src/components/       UI pieces (CheckinForm, StarInput, SharePhotoButton, …)
src/lib/supabase/     browser + server clients
src/lib/offline/      on-phone catalog and upload queue (IndexedDB)
public/sw.js          service worker (offline page and assets)
src/proxy.ts          session refresh + sign-in gate
supabase/             schema migrations + seed catalog
docs/spec/            the specification (numbered requirements)
tests/                Vitest tests, one folder per spec area
scripts/make-icons.mjs  regenerates PWA / Home Screen icons
android/, ios/        Capacitor store apps (built by .github/workflows/apps.yml)
```

## Toward a public launch

- **Moderation:** new tins go straight into the catalog (`products.status` defaults to `'approved'`). Admins fix, hide, merge or delete them at `/admin`, and handle reports at `/admin/reports`. To review tins before anyone sees them, change the default to `'pending'` (the admin pages don't have an approval queue yet).
- **Store apps:** see [docs/store-launch.md](docs/store-launch.md). If you add Google sign-in, App Store rules also require Sign in with Apple.
- **Ideas for later:** where-to-buy.
