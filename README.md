# Lakeview Stay

*Stay Comfortably. Feel at Home.* Live at https://lakeviewstay.space. A direct-booking website for furnished apartments in Uttara, Dhaka. It includes an owner dashboard and Airbnb calendar synchronisation (iCal).

## Screenshots

**Home page**

![Lakeview Stay home page](docs/screenshots/home.png)

| Apartments | Apartment details |
|---|---|
| ![Apartment list with filters](docs/screenshots/properties.png) | ![Apartment details page](docs/screenshots/property.png) |

**Guest accounts**: customers sign up with their email, then see every booking, its dates and the stay details

| My account | Booking details |
|---|---|
| ![Guest account with upcoming and past stays](docs/screenshots/account.png) | ![Booking details with dates, address, map and price](docs/screenshots/account-booking.png) |

![Create an account](docs/screenshots/account-signup.png)

**Owner sign-in** (the admin dashboard is behind this login)

![Owner sign-in page](docs/screenshots/admin-login.png)

*Screenshots are from local development. Floretta Apartments (Sector 10) has real photos and its address; the other listing is still a placeholder. The account screenshots use sample bookings.*

One Next.js 16 app, deployed to Vercel as a whole: the website, the admin and the API.
TypeScript, Tailwind 4, shadcn/ui, Lucide, node-postgres, Argon2, Vitest.

```
src/app/            pages: public site, guest account, admin
src/app/api/        the API (route handlers, run as Vercel functions)
src/server/         business logic and database access (server-only)
src/components/     UI components;  src/lib/  shared client and page helpers
db/migrations/      PostgreSQL schema
scripts/            migrate, seed, create-admin, vapid-keys
tests/              Vitest tests against a real PostgreSQL
vercel.json         daily cron
dev/                local PostgreSQL for development and tests (embedded-postgres)
```

## Architecture

```
Browser ──► Next.js on Vercel ──► PostgreSQL (Neon)
              ├─ pages (server components call the API handlers in-process)
              ├─ /api/* route handlers (all business logic)
              └─ daily cron /api/cron/daily ─► fetch Airbnb .ics, reminders, clean-up
Airbnb fetches /api/ical/{token}.ics
```

- **One Next.js app**, front end and back end together, hosted on Vercel. All business logic, validation, authorisation and database access live in `src/server/` (`booking` rules, availability and transactional service; `calendar` parse, export, SSRF-safe fetch and sync; `auth`, `guest`, `security` (rate limits, CSRF, audit), `notify` (outbox, email, push) and `admin`). The REST API is `src/app/api/**/route.ts`; every file there imports `server-only` code, so none of it reaches the browser.
- **Pages** call the same handlers directly (`src/lib/api.ts`), and browser code calls same-origin `/api/*`, so the session cookies are first-party and the Origin check sees the site's own origin.
- **Background work without a server:** after API requests (and whenever the admin app polls for new work), the app runs due reminders, expiries and queued messages, and re-imports Airbnb calendars at most every 30 minutes. A Vercel Cron job (`vercel.json`) calls `/api/cron/daily` once a day as the backstop.
- **OpenAPI.** `openapi.json` describes the API and is served at `GET /api/openapi.json` (signed-in admins only, since it lists the admin routes). The frontend's TypeScript types are generated from it with `npm run gen:api`; edit the spec by hand when the API changes.

### Booking correctness (the core guarantee)

- Stays are `DATE` values in half-open ranges `[check_in, check_out)`. One guest's check-out day can be the next guest's check-in day. "Today" is computed in Asia/Dhaka.
- A date is **unavailable** if it is covered by a booking that is AWAITING_PAYMENT (until its payment deadline), PAYMENT_SUBMITTED, CONFIRMED or COMPLETED, by an event from an active imported calendar (e.g. Airbnb), or by a manual block. Requests waiting for approval do **not** hold dates. Many guests can request the same dates, and only one can be approved.
- **5-minute hold while booking:** choosing dates on an apartment page keeps them for that visitor for 5 minutes (`HOLD_MINUTES` in `src/server/booking/holds.ts`) and starts a countdown on the form. Meanwhile other visitors cannot choose or request those nights, and guests cannot move a booking onto them. When the time is up the dates are free again; nothing has to run for that. Each browser tab has one hold, reloading does not restart the clock, and sending the request or clearing the dates ends it. Holds never block the host in Admin and are not exported to Airbnb.
- Every write that could create an overlap opens a transaction and takes `pg_advisory_xact_lock` for that property. It then re-checks all three sources and only then writes.
- **Database backstop:** a PostgreSQL `EXCLUDE USING gist (property_id WITH =, daterange(check_in, check_out, '[)') WITH &&) WHERE status IN ('CONFIRMED','COMPLETED')` constraint. Even a bug or a manual SQL insert cannot create two overlapping confirmed bookings. That violation returns HTTP 409 `DATES_UNAVAILABLE`.
- Before an admin confirms a request, the property's Airbnb calendars are re-imported if they are older than 5 minutes. A guest request triggers the same refresh after 30 minutes.
- Nights, totals, minimum and maximum stay, guest limits, the advance window and "not in the past" are all enforced server-side. Prices are whole BDT (`BIGINT`).

Tests prove this against a real PostgreSQL. In `tests/booking.test.ts`, 20 concurrent confirmed bookings for overlapping dates race over 20 connections, and exactly one wins. Another test shows the constraint rejects raw SQL overlaps.

### Approval and payment flow

```
PENDING_APPROVAL --approve--> AWAITING_PAYMENT --guest submits TrxID--> PAYMENT_SUBMITTED --host verifies--> CONFIRMED --> COMPLETED
       |                         |      ^                                      |
     reject                 6 h pass   '------ payment not received ----------'
       v                         v          (new link, new 6 h)
    REJECTED                 CANCELLED (dates released, guest emailed)
```

- **Approve** (`/admin` inbox) re-imports the Airbnb calendar first, then checks every calendar inside the property lock. If the dates are still free, they are held for **6 hours** and the guest is emailed a payment link (`/pay/{reference}?t=...`). Approval is refused until a bKash, Nagad or Upay number is set in Admin -> Settings.
- **Deposit:** stays of 7+ nights pay 20% now and the rest at check-in; shorter stays pay in full. Amounts are always worked out by the server; anything the browser sends is ignored.
- The guest pays by bKash/Nagad/Upay Send Money and enters the sender number and **TrxID**. A TrxID can be used only once (unique in the database). Guest-reported payments count as paid only after the host presses **Received** on `/admin/payments`, or the wallet's own SMS matches (next point).
- **Automatic checking** (`/admin/payments/automatic`, ADMIN only): an Android phone running [Incoming SMS to URL Forwarder](https://github.com/bogkonstantin/android_income_sms_gateway_webhook) sends the wallets' "money received" SMS to `POST /api/sms` with a secret key. When the TrxID, wallet, exact amount and sender number all match what the guest entered, and the money came after the approval, the booking is confirmed (or the date change applied) at once. The SMS and the guest's details can arrive in either order. Anything else waits for the host, who sees what the SMS said; so do amounts equal to a QuizFlow plan price, because that site uses the same wallets (`QUIZFLOW_PRICES`). SMS text is never stored. A new key cuts off the old one and forgets what it sent.
- **Payment page:** the bKash/Nagad/Upay number with a Copy button and Send Money steps (the mobile path: a guest can't scan a QR on the phone they pay with), plus the host's **bKash QR** (uploaded in Admin -> Settings, max 2 MB) with a "Save QR image" button for paying from another phone or a bank app.
- **Coupons** (`/admin/coupons`, ADMIN creates; both roles see): percent or fixed taka, optional expiry and max uses. The guest applies a code on the payment page **before** sending money; the server works out the discount from the price before any coupon, re-splits deposit and balance, and never takes the total below ৳1. The code is locked once a payment is reported. Uses count bookings holding the code that were not rejected or cancelled, so a released hold gives its use back. Codes are rate-limited per IP and per booking against guessing.
- **Payment link for WhatsApp:** approve and "not received" return the guest's link once (only its hash is stored); the admin shows it with Copy and WhatsApp buttons for that browser tab. "Make a new one" issues a fresh link and the old one stops working.
- **Check-ins** (`/admin/checkins`) lists confirmed stays in the next 7 days with money still due; "received" records the exact balance.
- Every action is a conditional update: a second click, a second device or a stale page gets `409 ALREADY_HANDLED` and the page refreshes. Every action is written to the audit log and shown in the booking's History.
- Unpaid holds expire on their own (checked on every booking and approval, after API traffic, and by the daily cron); the guest gets a "booking released" email.
- The payment link secret is stored only as a hash, sent to the API in the `X-Pay-Token` header (never in an API URL), and replaced when a payment is rejected. Signed-in guests can also pay from their account.
- Both admin roles can handle bookings; only ADMIN can change settings, users and payment numbers.

### Notifications and alerts

- **Outbox:** every email and push is first written to `notification_outbox` with an event-specific dedupe key (so a retried request or a second click never sends twice), then sent at once. Due retries are sent after API traffic and by the daily cron: they are claimed with `FOR UPDATE SKIP LOCKED` and a 2-minute lease (safe with several replicas), retries failures after 1 min, 5 min, 30 min and then every 2 h, and after **5 failures** marks the row DEAD and raises a `NOTIFICATION_FAILED` alert. Message content is erased once a row is finished, and finished rows are deleted after 30 days.
- **Web Push** (no third-party push service): the API signs with VAPID (ES256) and encrypts each message itself (RFC 8291 `aes128gcm`, checked against the RFC test vector). Hosts turn it on per device in **Admin -> Account**; subscriptions are only accepted for the real push services (Google, Mozilla, Apple, Microsoft), are removed when the push service says they are gone, and are deleted when a user is deactivated. Lock-screen text carries the reference and first name only. Endpoints and keys are never logged.
- **Installable admin:** `/admin` is a small PWA (`public/admin/manifest.webmanifest` and `sw.js`, scope `/admin`). **iPhone needs it added to the Home Screen** before it can receive notifications; the admin shows how in Safari.
- **Hosts are told** about new requests and payments to verify (push and email), get a reminder push after a request has waited **2 h** and **12 h**, and the guest gets one email reminder when less than 2 h of the payment window is left.
- **Requests expire after 24 h** without an answer: the booking becomes REJECTED, the guest is told "we could not reply in time", and a `REQUEST_EXPIRED` alert is raised. (This window is a business choice: `approval_expires_at`, set when the request is made.)
- **Alerts** (`/admin/alerts`, with a count in the menu): `AIRBNB_CLASH` (an Airbnb reservation overlaps dates held for a website guest), `CALENDAR_SYNC_FAILING` (no successful Airbnb read for 3 h), `NOTIFICATION_FAILED` and `REQUEST_EXPIRED`. Each is raised once and pushed and emailed to hosts; resolving is recorded with who did it.
- **Open admin pages** check for new work every 10 seconds, play a short chime (mute in the menu) and show a banner when a new request, payment or alert arrives. Nothing plays on the first load.

### Airbnb calendar sync (iCal)

- **Import:** per property, paste Airbnb's *Export calendar* URL in Admin → Properties → Calendar sync.
  - Calendars are re-imported at most every 30 minutes while the site has traffic, before every approval and booking request, and once a day by the cron. A database rate-limit row ensures one sync run at a time across instances.
  - There are **Sync now** buttons and a per-calendar log showing last attempt, last success, last error and counts.
  - Events are upserted by `(calendar_id, UID)`: added, updated, or removed when they disappear from the feed. The same feed never produces duplicates.
- **Fails closed:** if a feed can't be fetched or parsed, the previously imported dates are **kept** and the error is shown in the dashboard.
- **Fetch hardening:** HTTPS on port 443 only, no credentials in the URL, a DNS resolver that refuses private, loopback and link-local addresses, manual redirects (at most 3, each re-validated), a 15 s timeout and a 2 MB cap.
- **Export:** each property has a secret `…/api/ical/{token}.ics` URL to paste into Airbnb → *Import calendar*. It lists confirmed and completed direct bookings and manual blocks only, with no guest details. The token can be rotated.
- **Overlap warnings:** if an imported Airbnb reservation overlaps a confirmed direct booking, it is flagged in the sync result, on the booking page and in the logs.
- **Not real-time.** iCal is polling on both sides: we import every 30 minutes, and Airbnb refreshes its imports on its own schedule, typically every few hours. A short double-booking window between platforms is therefore possible. Confirm requests promptly. Airbnb offers no real-time API to individual hosts.

### Guest details and ID (for damage claims)

- With every website request, guests give their **permanent address**, an **emergency contact** (name and phone), the **names of the other adults** staying, and a **photo of their NID, passport or driving licence**. They must also tick: "*I confirm these details are true. I agree to the house rules, and I will pay for any damage to, or loss of, the apartment, its furniture or its contents during my stay.*" The exact wording and the time they agreed are saved with the booking.
- The browser shrinks the ID photo to a JPEG of at most 1800 px (typically 100–300 KB) before upload, which also removes location data. The server accepts only real JPEG/PNG/WebP images, up to 5 MB.
- These details live in their own table (`booking_guest_details`) and are shown **only in the admin**, on the booking page ("Guest identity"). The ID photo appears only when you click "Show ID photo"; it is never cached, and every view is written to the audit log. Guests' own account pages, the status lookup and emails never include them.
- **ID photos are deleted automatically** 90 days after check-out, or 30 days after a request is declined or cancelled; the rest of the record stays. Change `KEEP_ID_DAYS_*` in `src/server/booking/details.ts` if you need a different period.
- Bookings you add yourself in the admin don't need these details.

### Guest accounts

- Customers create an account with name, email, phone and a password (at least 10 characters). Before they can sign in they open the link in a **verification email** and enter their password. Requiring both the inbox and the password means someone who signs up with another person's email can't take the account over when the real owner clicks the link; the owner reclaims the address with "forgot password". Password reset works by emailed link (valid 1 hour, single use) and signs the account out everywhere.
- **My account** (`/account`) lists upcoming stays and past or cancelled ones. Each booking page shows the dates with check-in and check-out times, nights and guests, the price breakdown, payment status, house rules, the location and contact options. A private street address and map pin appear only once the booking is confirmed.
- Bookings show up if they were made while signed in **or** with the same email before the account existed. Because sign-in needs an email verified with both the link and the password, registering someone else's address never reveals their bookings.
- Guests can **withdraw a pending request** themselves. Confirmed bookings still go through the owner. The guest and the owner's notification address are emailed, and the action is in the audit log.
- **Faster booking:** when signed in, the booking form fills in name and phone, books under the account email, and links the request to the account.
- **One account per phone number** (`phoneKey()` in `src/server/guest.ts`): `+880 1712-345678` and `01712345678` count as the same. Someone signing up with a number that already has a confirmed account gets an email telling them to sign in. Booking requests are also limited by phone number. Numbers are not checked by SMS, so a phone number alone never shows bookings or signs anyone in.
- Guest accounts are completely separate from owner and staff accounts: their own tables (`guests`, `guest_sessions`, `guest_tokens`), their own `lakeviewstay_guest` cookie, and routes under `/api/account/*`. A guest session is rejected by every admin route.
- **Email is required in production** for sign-up and password reset (set `RESEND_API_KEY` and `EMAIL_FROM`). In local development (`COOKIE_SECURE=false`) with email unset, each email's text, including the link, is written to the API log instead.

### Security

| Concern | Implementation |
|---|---|
| Passwords | Argon2id (`argon2` crate), at least 12 characters; hashing runs on a blocking thread; constant-time-ish login using a dummy hash for unknown emails |
| Sessions | Random 256-bit token in an `HttpOnly; Secure; SameSite=Lax` cookie; only its SHA-256 hash is stored; expiry and revocation on logout, password change and deactivation |
| Authorisation | Every `/api/admin/*` handler calls `requireAdmin`, which returns 401 without a valid session. Roles: ADMIN (everything) and STAFF (bookings, payments, manual blocks, photos, reviews and Sync now; property details, calendar connections, settings, users and the audit log are ADMIN-only). The Next `proxy.ts` redirect is only a UX convenience |
| CSRF | SameSite=Lax cookie plus an Origin allow-list on every non-GET request (cross-site writes get 403) |
| Rate limits | Stored in PostgreSQL (works across instances): login 10 per 15 min per email and per IP; booking requests 6 per 10 min per IP and 5 per hour per email; sync 30 per 10 min; plus a honeypot field |
| Input | All input validated and normalised on the server with per-field 422 errors; control characters stripped; React escapes output; JSON-LD is `<`-escaped |
| Uploads | JPEG, PNG or WebP only, detected by **magic bytes** (not the extension or the client's content type); 8 MB per file; stored in PostgreSQL and served with `nosniff` |
| Errors | Database and internal errors are logged server-side; clients get a generic message with a code |
| Privacy | The exact address is never returned by public endpoints; calendar URLs are masked in API responses; the export feed has no personally identifiable information (PII) |
| Headers | `nosniff`, `X-Frame-Options`, `Referrer-Policy`, HSTS (Vercel), `no-store` on admin APIs, noindex on admin pages |

## Database schema

Migrations are in `db/migrations/` and are applied with `npm run db:migrate` (recorded in the `_sqlx_migrations` table).

| Table | Purpose |
|---|---|
| `users` | Admin and staff accounts (email, Argon2 hash, role, active) |
| `sessions` | Hashed session tokens, expiry, last seen, IP and user agent |
| `properties` | Listing, capacity, `nightly_price` (0 = not bookable), cleaning fee, min/max nights, check-in/out times, house rules, `is_placeholder`, `ical_export_token` |
| `property_images` and `image_blobs` | Photo metadata and order, plus the bytes (sniffed content type, ≤ 8 MB) |
| `amenities` and `property_amenities` | Amenity catalogue (with Lucide icon names) and assignments |
| `bookings` | Reference, dates, guests, pricing snapshot, status (PENDING_APPROVAL / AWAITING_PAYMENT / PAYMENT_SUBMITTED / CONFIRMED / REJECTED / CANCELLED / COMPLETED), deposit and balance, payment deadline, hashed payment-link secret, payment status, source, guest details, notes. Holds the **EXCLUDE** constraint |
| `payments` | Per booking: kind (DEPOSIT / BALANCE / OTHER), method, amount, unique TrxID, sender number, review (SUBMITTED / VERIFIED / REJECTED) and who verified it. Only VERIFIED rows count as paid |
| `external_calendars`, `external_calendar_events`, `calendar_sync_logs` | iCal feeds, imported events (unique per calendar and UID) and sync history |
| `blocked_dates` | Manual blocks (exported to Airbnb) |
| `date_holds` | Dates a visitor is booking right now: property, dates, hashed browser key, expiry (5 minutes) |
| `reviews` | Genuine guest reviews added by the owner; only published ones are shown |
| `audit_logs` | Logins and every admin change |
| `wallet_receipts` | Money the wallets' SMS say arrived: TrxID, wallet, amount, payer |
| `site_settings` | Contact details (phone, WhatsApp, email, address, social links, notification email), bKash/Nagad/Upay numbers and the bKash QR image |
| `rate_limits` | Fixed-window counters |
| `notification_outbox` | Emails and pushes to send: dedupe key, status (PENDING / SENDING / FAILED / SENT / DEAD / SKIPPED), attempts, next attempt, lease; content cleared when finished |
| `push_subscriptions` | Admin devices for Web Push (endpoint, keys, device name, last used) |
| `coupons` | Coupon codes: kind (PERCENT / AMOUNT), value, max uses, expiry, active. Bookings keep `coupon_code` and `discount_amount` |
| `admin_alerts` | Problems for a host to resolve (kind, message, booking, dedupe key, resolved by) |

### Email templates in Resend

Every email the site sends uses one of 26 branded templates published in Resend (aliases `lakeview-...`). Their source is `emails/`: `layout.mjs` is the shared design from the brand guidelines, `templates.mjs` the texts, senders and values. `src/server/notify/templates.ts` decides which template goes to whom, and with which values.

- **Changing one:** edit `emails/`, then `node scripts/emails.mjs publish --replace ALIAS` (needs `RESEND_API_KEY` with full access). `preview`, `check` and `test` are there too. Publish new or changed values before deploying code that sends them.
- **Editing in Resend's dashboard** also works, but `publish --replace` overwrites it, and our own copy below won't have it.
- **If Resend refuses a template** (deleted, or it needs a value the site doesn't send), the same design is sent from the copy in the code, and the problem is reported to Sentry.
- Resend does not escape values; `src/server/notify/branded.ts` does. The phone and WhatsApp numbers in the footer are set in `layout.mjs`, not in Admin.

## Configuration

Set these in `.env.local` for development (see `.env.example`) and in the Vercel project for production. Never commit real values; `.gitignore` excludes every `.env*` file except `.env.example`.

| Variable | Required | Description |
|---|---|---|
| `DATABASE_URL` | ✓ | PostgreSQL URL. On Neon use the **pooled** (`-pooler`) connection string with `sslmode=require` |
| `SITE_URL`, `NEXT_PUBLIC_SITE_URL` | ✓ prod | Public site URL (no trailing slash): email links, canonical URLs, sitemap, the allowed Origin, and `Secure` cookies when https |
| `ALLOWED_ORIGINS` | | Extra allowed origins, comma separated. Vercel deployment and preview URLs are allowed automatically |
| `COOKIE_SECURE` | | Defaults from `SITE_URL` (https means Secure) |
| `SESSION_TTL_HOURS` | | Admin session length, default 8 |
| `RESEND_API_KEY`, `EMAIL_FROM` | | Enables email through [Resend](https://resend.com). Without them nothing is sent (in development the text is printed to the console). Guest booking emails (requests, confirmations, payments, review requests) are sent from booking@ and host notices from admin@ on the `EMAIL_FROM` domain; account emails use the `EMAIL_FROM` address (hello@). Guest replies go to the public email in Settings |
| `EMAIL_FROM_BOOKING`, `EMAIL_FROM_ADMIN` | | Optional: a different sender for that group, e.g. `booking@lakeviewstay.space` or `Lakeview Stay <booking@lakeviewstay.space>`. Unset ones follow `EMAIL_FROM` |
| `ADMIN_NOTIFY_EMAILS` | | Comma-separated host addresses for new requests and payments to verify (added to the address in Admin → Settings). `ADMIN_NOTIFICATION_EMAIL` is the older single-address form |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | prod | Web Push keys for admin notifications. Create once with `npm run vapid-keys`. Changing the pair means every device has to turn notifications on again. Without them push is off and email still works |
| `CRON_SECRET` | ✓ prod | Protects `/api/cron/daily`; Vercel Cron sends it automatically. Without it the cron route refuses to run |
| `NEXT_PUBLIC_SENTRY_DSN` | | Turns on error reports to [Sentry](https://sentry.io). Errors only: no request bodies, cookies, IP addresses or recordings (`src/lib/sentry-options.ts`) |
| `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, `SENTRY_PROJECT` | | Optional, build time: upload source maps so reports show the real file and line |
| `NEXT_PUBLIC_POSTHOG_KEY`, `NEXT_PUBLIC_POSTHOG_HOST` | | Turns on visitor statistics in [PostHog](https://posthog.com) for the guest pages: page views, dates picked, bookings, payments, WhatsApp taps. No cookies. The host must match the project's region (`https://us.i.posthog.com`, the default, or `https://eu.i.posthog.com`) |
| `DB_MAX_CONNECTIONS` | | Connections per server instance, default 5 |

## Local development

Prerequisite: Node 20+.

```bash
# 1. PostgreSQL (separate terminal; data in ./.devdb)
npm --prefix dev install
npm run db

# 2. Website and API
cp .env.example .env.local   # DATABASE_URL=postgres://islamstay:islamstay@127.0.0.1:54329/islamstay_app
npm install
npm run db:migrate
npm run db:seed              # amenities and two clearly marked PLACEHOLDER apartments (price 0 = not bookable)
ADMIN_EMAIL=you@example.com ADMIN_PASSWORD='a-long-password' npm run create-admin
npm run dev                  # http://localhost:3000 ; admin at /admin
```

Tests (the dev Postgres must be running; they use a throwaway `lakeview_test` database that is recreated each run):

```bash
npm test                     # booking concurrency, iCal, guest accounts, approval and payment, every admin route, roles, notifications, calendar sync
npm run typecheck && npm run lint && npm run build
```

## Deployment

### 1. Neon (PostgreSQL)

1. Create a project and database near your users (e.g. Singapore, `ap-southeast-1`).
2. Copy the **pooled** connection string (the `-pooler` host): serverless functions open many short connections.
3. Apply migrations and create the admin from your computer, against Neon:
   ```bash
   DATABASE_URL='postgres://…-pooler…neon.tech/…?sslmode=require' npm run db:migrate
   DATABASE_URL='…' npm run db:seed          # only for a new, empty database
   DATABASE_URL='…' ADMIN_EMAIL=you@… ADMIN_PASSWORD='…' npm run create-admin
   ```

### 2. Vercel

1. Import the repository. Vercel detects Next.js; keep the default settings (Root Directory is the repository root).
2. Add the environment variables from [Configuration](#configuration) (Production, and Preview if you use it).
3. Deploy, then add your domain and make sure `SITE_URL` and `NEXT_PUBLIC_SITE_URL` match it exactly.
4. The daily cron in `vercel.json` runs at 20:30 UTC (02:30 in Dhaka). On the Hobby plan Vercel runs it once a day, at some point within that hour.
5. In Admin → Properties → *Calendar sync*:
   - Copy the export link into Airbnb → *Import calendar*.
   - Paste Airbnb's export link into *Import from Airbnb*.

Health check: `GET /healthz` returns `{"status":"ok","database":true}`.

## Completed features

- **Public site:**
  - Homepage with hero and search, featured stays, why-choose section, amenities, location map, real published reviews only, FAQ (with FAQPage JSON-LD), CTA and footer.
  - Listings with date, guest and bedroom filters, "only available", and sorting.
  - Property pages: gallery with lightbox, details, amenities, rules, map, reviews, a live availability calendar, a booking widget with a price breakdown, WhatsApp contact, `Apartment` JSON-LD, Open Graph and canonical URLs.
  - Booking-status lookup; sitemap, robots and 404 pages.
- **Guest accounts:** sign-up with email verification, sign-in, forgot and reset password, profile and password settings, a list of their bookings with full stay details, withdrawing pending requests, and auto-filled booking for signed-in guests.
- **Booking:**
  - Request flow with server-side validation and a 409 with refreshed availability on conflicts.
  - Email to guest and admin (optional).
  - Admin confirm, decline, cancel and complete, with guest emails.
  - Manual confirmed bookings, guest and notes editing, manual payments and refunds with automatic payment status.
- **Admin:**
  - Dashboard: pending, upcoming, revenue, occupancy, check-ins and check-outs, calendar health and a sync-all button.
  - Bookings search, filter and pagination.
  - Colour-coded two-month calendar (direct, pending, Airbnb, blocks) with click-to-block and block removal.
  - Property CRUD with amenities; photo upload, reorder, alt text and delete.
  - Calendar connections with sync now, pause, logs, export link and token rotation.
  - Reviews, contact settings, users and roles, audit log, change password.
  - Notifications: Web Push to phones and computers (installable admin app), host reminders, alerts page, and a 10-second live refresh with chime and banner. Emails and pushes go through a retrying outbox.
- **Platform:** one Next.js app on Vercel with a daily cron, OpenAPI spec and typed frontend client, and command-line scripts for migrations, seeding, admin accounts and VAPID keys.

## Limitations and notes

- **iCal is not real-time.** See above. Airbnb's own import refresh interval is outside our control.
- **Guest emails along the way.** When a guest reports a payment they get a receipt ("we are checking it"); the day before check-in (or straight away if confirmed later) they get the address, times, a Google Maps link, house rules and the balance due; after confirming their account email they get a welcome email from hello@.
- **Reviews.** The day after checkout, confirmed guests get an email from booking@ with a private link (`/review/{reference}?t=...`; a signed-in guest who owns the booking can open it too). Their review is saved hidden; the host publishes it in Admin -> Reviews, where reviews copied from Airbnb can also be added with their original date. Every published review is on `/reviews`, filterable by apartment.
- **No payment gateway.** Guests pay by bKash/Nagad/Upay Send Money and report the TrxID; the wallet's SMS (forwarded by the host's phone) or the host confirms it. The `payments` table has `provider` and `provider_ref` columns ready for a gateway such as SSLCommerz or the bKash API.
- **Coming later:** two-factor sign-in and the HOST / CO_HOST role names.
- **Email is optional** and needs a Resend account with a verified sending domain. Without it, nothing is sent and the server logs a warning. WhatsApp links use `wa.me`; there is no WhatsApp API integration.
- **Placeholder content.** The two seeded apartments are labelled *(placeholder)*, have price 0 (so they cannot be booked online), have no photos and are excluded from the sitemap and search indexing. Replace their name, description, location, price, rules and photos, untick *Placeholder*, and fill in Admin → Settings before launch. No property facts were invented.
- **Client IP for rate limiting** is the first entry of `x-forwarded-for`, which Vercel sets. Per-email limits, the honeypot and the database constraint apply as well.
- **Neon's monthly limits.** The free plan suspends the database until the next billing period once its compute hours or data transfer run out. To stay under them, public pages read cached data (`src/server/cache.ts`), photos are plain files, and an unused admin tab polls only every 30 minutes. If the database is unreachable anyway, guests see the last known dates, or a "check again / WhatsApp" message, never dates wrongly shown as free.
- **After adding photos in Admin**, run `DATABASE_URL=... npm run photos:export` and commit `public/photos` and `src/server/exported-photos.json`. New photos work without this, but each view that misses the CDN reads the database.
- **After changing prices, photos or reviews**, run `npm run snapshot` and commit `src/server/snapshot.json`: the public copy the site falls back to when the database is unreachable and nothing is cached.
- **Photos are stored in PostgreSQL.** This is simple and transactional and suits a few dozen photos. For large galleries, move them to object storage (S3 or R2); only `property_images.url` and the upload handler would change. Photos over 3.5 MB are shrunk in the browser before upload, because a Vercel function accepts at most about 4.5 MB per request.
- **Timing on the Hobby plan.** Without a cron more often than daily, reminders, hold expiries and Airbnb imports happen when the site gets traffic (any API request, or an open admin page, which polls every 10 seconds) and at the daily cron. On a completely quiet site they can wait until the next visit or the cron. Unpaid holds are still never counted as taken once their deadline passes, whether or not the clean-up has run.
