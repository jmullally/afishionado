# Getting afishionado into the App Store and Google Play

The apps are Capacitor shells around https://afishionado.app (see `capacitor.config.ts`, `android/`, `ios/`,
and `.github/workflows/apps.yml`). Website deploys reach the apps without a store update; only native
changes need a new store build.

Store accounts will be under an LLC, so the stores show the company as the seller instead of your
name. The steps marked **You** need your identity, money or a signature; the rest Claude can do.

## 1. Email (do first, takes 15 minutes)

1. **You:** create a new Gmail just for afishionado (for example `afishionado.app@gmail.com`). Turn on
   2-step verification. This is the inbox everything below signs in with.
2. **You:** in Porkbun → afishionado.app → Email Forwarding, point `hello@afishionado.app` at the new Gmail
   instead of your personal address.
3. **You:** in the new Gmail → Settings → Accounts → "Send mail as" → add `hello@afishionado.app`, SMTP
   server `smtp.gmail.com`, port 587, the new Gmail address, and an
   [app password](https://myaccount.google.com/apppasswords). Replies then go out from hello@.

Use `hello@afishionado.app` as the email on the LLC paperwork, the D-U-N-S record, the Apple account,
and as the public contact on both store listings.

## 2. LLC and D-U-N-S (a few days to ~3 weeks)

1. **You:** form an LLC (for example "afishionado LLC"). Usually your home state is simplest. Forming in
   another state still means registering in your own. To keep your home address off public filings, use a
   registered-agent service and its address where the state allows. Cost is typically $50–$500 plus
   ~$50–$125 a year for the agent.
2. **You:** get a free EIN at irs.gov (about 10 minutes online). It's needed for a business bank account
   and tax forms. The stores don't charge anything for a free app.
3. **You:** get a free D-U-N-S number for the LLC through
   [Apple's D-U-N-S lookup](https://developer.apple.com/enroll/duns-lookup/). It can take up to about two
   weeks. Use the exact legal name and address from the LLC filing. Both stores check that they match.
4. **You:** a business phone number helps, since both stores may phone to verify, and Google shows an
   organization's contact details publicly. A free Google Voice number on the new Gmail works.

## 3. Developer accounts

**Apple** ($99/year):

1. **You:** create an Apple Account with `hello@afishionado.app`, with two-factor authentication.
2. **You:** enroll at developer.apple.com/programs/enroll as an **Organization**, using the LLC's legal
   name, D-U-N-S and website (afishionado.app). You must be able to bind the LLC legally, which as its
   owner you can.

**Google Play** ($25 once):

1. **You:** sign in to play.google.com/console with the new Gmail.
2. **You:** choose an **Organization** account, using the D-U-N-S, the LLC name and address, and the
   phone number.

Organization accounts skip Google's "12 testers for 14 days" rule for new personal accounts.

## 4. Connecting the builds (Claude, with your OK at each step)

- **Android upload key.** Claude generates it locally and keeps it outside the repo (back it up). It
  goes into GitHub secrets `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD` and
  `ANDROID_KEY_ALIAS`. Play App Signing holds the real signing key, so a lost upload key can be reset.
- **App Store Connect API key.** **You** create it in App Store Connect → Users and Access → Integrations
   → App Store Connect API, with the App Manager role. Download the `.p8` and add GitHub secrets
   `ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_TEAM_ID` and `ASC_KEY_P8_BASE64`. Claude gives you the exact
   commands; the key never goes into chat.
- After that, Actions → "Store apps" → Run workflow (tick TestFlight) builds and uploads both apps.

## 5. Store listings (Claude drafts, you submit)

- **Name, subtitle and description.** Claude drafts these.
- **Screenshots.** Claude captures them from the app at the required phone sizes.
- **URLs.** Privacy policy is https://afishionado.app/privacy, support is https://afishionado.app/terms
   (has the contact address).
- **Account deletion.** In the app at Me → Delete my account. Google also wants a URL; use the privacy
   page's "Deleting your data" section.
- **App Review demo account.** Claude creates a reviewer account with a few check-ins; you paste its
   login into the review notes.
- **Privacy answers** (Apple's App Privacy, Google's Data safety):
  - Collected, linked to the user, not used for tracking: email address, name, photos, other user content
     (ratings, notes, location text).
  - Analytics are aggregate only (Vercel Web Analytics, no identifiers).
  - No ads, no data sold, data encrypted in transit, users can delete their account in the app.
- **Age rating.** User-generated content is shared only with mutual friends, and there's report and
   block. Expect 12+ on Apple and Teen on Google.
- **EU Digital Services Act.** A free app with no ads or payments can declare "not a trader", so no
   address is shown in EU storefronts.

## Review risks to know about

- **Apple guideline 4.2 (minimum functionality).** Apple rejects apps that are "just a website". The app
  uses the native barcode scanner and share sheet and works offline, which usually passes. If Apple
  pushes back, the next step is native push notifications for friend requests and toasts.
- **Email links.** Sign-up confirmation and password reset links open in the phone's browser, not the
  app. Signing in afterwards in the app works. Opening them straight in the app (universal links) is a
  later improvement.
