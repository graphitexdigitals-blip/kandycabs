# Kandy Cabs: Docs Index

Cab booking and fleet operations monorepo (npm workspaces + Turborepo).

```
web (3000) ─┐                       ┌─> Supabase Postgres (Prisma, packages/db)
admin (3002)┼─ /api/* proxy ─> api (3001) ─┼─> Supabase Storage, Razorpay/RazorpayX, MSG91
customer-app┤  (direct)                    └─> in-process realtime events (SSE)
driver-app ─┘
```

- **apps/api**: the only backend. All route handlers live here.
- **apps/web**, **apps/admin**: frontend only. They proxy `/api/*` to `API_URL`.
- **apps/customer-app**, **apps/driver-app**: Expo apps that call api directly via `EXPO_PUBLIC_API_URL`.

## Guides
- [main/architecture.md](main/architecture.md): apps, ports, proxying, shared code
- [main/setup.md](main/setup.md): local setup and the per-app env files
- [main/deployment.md](main/deployment.md): Vercel/Railway/EAS, env per deploy, go-live order
- [api/routes.md](api/routes.md): route groups, auth model, `/api/web/*` variants
- [assets/images.md](assets/images.md): image formats, what must stay PNG, the converter script
- [cms/blog-seo.md](cms/blog-seo.md): Admin CMS, blog engine, sitemap & SEO schema

## Change log
- **2026-12-21: Real-Time In-App Pop-Up Banners & FCM HTTP v1 Push Notifications.**
  - Upgraded `apps/api/lib/push-notifications.ts` to FCM HTTP v1 (`firebase-admin`, configured via `FIREBASE_SERVICE_ACCOUNT_JSON` or `FIREBASE_SERVICE_ACCOUNT_PATH`) + `/ws` `PUSH_NOTIFICATION` emit (`notifyDriver`, `notifyCustomer`).
  - Added `Customer.pushToken` (`packages/db/prisma/schema.prisma`), `POST /api/customer/push-token`, and `GET /api/cron/trip-reminders` (30-min driver start-trip reminder), wired into dispatch, accept, start, complete, phone-release, admin edit, cancel, KYC review, and expiring-documents cron. See [api/routes.md](api/routes.md).
  - Mounted global `InAppNotificationBanner` + `expo-notifications` device token registration in `apps/driver-app` and `apps/customer-app`.
- **2026-12-20: Single-Instance All-in-One Dev & Prod EC2 Deployment (`kandy-dev` & `kandy-prod`).**
  - Added `nginx/all-in-one-dev.conf` (`dev.kandycabs.com`, `admin-dev.kandycabs.com`, `api-dev.kandycabs.com`), `nginx/all-in-one-prod.conf` (`kandycabs.com`, `admin.kandycabs.com`, `api.kandycabs.com`), and `deploy/deploy-all.sh` (sequential swap-safe builds + PM2 reload for `kandy-api`, `kandy-web`, `kandy-admin`).
  - Added `dev.kandycabs.com` & `admin-dev.kandycabs.com` to `apps/api/lib/cors.ts`, tuned `ecosystem.config.js` heap limits for `t3.micro`/`t3.small`, and bumped default swap in `deploy/setup-ec2.sh` to 3 GB.
- **2026-12-20: Low-CPU WebSocket Gateway (`/ws`) & Polling Elimination.**
  - Added custom Node + `ws` server (`apps/api/server.mjs`), O(1) topic hub (`apps/api/lib/ws-hub-core.mjs`, `apps/api/lib/ws-hub.ts`), and `GET /api/admin/ws-token` (`apps/api/app/api/admin/ws-token/route.ts`) with `perMessageDeflate: false`, single 30s heartbeat sweep, pre-serialized broadcasts, and 15s write-behind GPS batching. See [api/routes.md](api/routes.md).
  - Replaced high-frequency polling across Admin Panel (`apps/admin/lib/wsClient.ts`), Driver App (`apps/driver-app/lib/realtime-client.ts` + WS GPS pings & instant `SESSION_TERMINATED`), and Customer App (`apps/customer-app/lib/realtime-client.ts`, eliminating 4s fleet polling & 6s/10s booking polling).
- **2026-12-19: Driver Payout Auto-Fetch, Wallet Sync & Post-Withdrawal Guard.**
  - Added `resolveBookingDriverTariff` (`apps/api/lib/driver-pricing.ts`) and `computeDriverWalletState` (`apps/api/lib/driver-wallet.ts`) so `GET/PATCH /api/admin/bookings/[id]` auto-fetches live Pricing & Tariffs (`LOCAL` packages/overages, outstation km/extra/night/bata) and enforces full-withdrawal locks (`FULL_AMOUNT_WITHDRAWN`) unless confirmed with `allowPostWithdrawalAdjustment`.
  - Preserved signed negative wallet balances (`-₹...`) across `/api/admin/driver-payouts`, `/api/admin/deposits-fines/driver-statement`, `/api/driver/wallet/withdraw`, Admin payouts UI, and Driver Wallet / My Trips (`apps/driver-app`).
- **2026-12-16: Driver Local Rental Package Payout Rates (`4h / 8h / 12h / Extra KM & Hour / Allowance / Night`).**
  - Extended `DynamicRateOverrides` (`packages/shared/src/pricing/types.ts`) and `calculateFare` (`pricingEngine.ts`) to support explicit Driver Local package payouts (`driverLocalPackage4hrBase`, `8hrBase`, `12hrBase`, per-package `ExtraKmRate`, `driverExtraHourRate`), persisted via `driver_pricing_rules` (`apps/api/app/api/admin/pricing/route.ts` and `apps/api/lib/driver-pricing.ts`).
  - Wired into quote routes, booking creation, `apps/api/lib/local-rental.ts` trip completion payouts, and Admin Fare Matrix (`apps/admin/app/pricing/page.tsx`).
- **2026-12-16: Admin Booking Exotel Voice Confirmation & Payment Status Context.**
  - Updated `POST /api/admin/bookings` (`apps/api/app/api/admin/bookings/route.ts`) and `apps/api/lib/exotel-voice.ts` so Admin manual bookings always dispatch `BOOKING_CONFIRMED` calls (both `PAID` and `PENDING` advance), fixing `advance_paid` (`₹0` when `PENDING`) and adding `advance_payment_status`, `advance_received`, and `payment_summary` to `/api/webhooks/exotel/ride-context`.
- **2026-12-16: Local Rental Extra-Hour Calculation & Admin Breakdown.**
  - Added shared `apps/api/lib/local-rental.ts` helper used by `driver/trip/complete`, `web/driver/trip/complete`, and `driver/status` to resolve `PricingRule` / `FleetCategory` `extraHourRate` (default ₹150/hr after 15-min grace) and persisted `packageHours` in `BOOKING_CREATED`.
  - Updated `apps/admin/components/BookingDetailDrawer.tsx` to itemize booked package fare vs extra-hour / extra-km charges, and aligned `apps/driver-app/app/trip/complete.tsx`.
- **2026-12-15: Exotel AI Voice Reminders & Preferred Language Sync.**
  - Added `apps/api/lib/exotel-voice.ts` and public `/api/webhooks/exotel/*` routes (`ride-context`, `voicebot-url`, `status`) to trigger automated Exotel Voice Agent calls (`Kandy Cabs Bot`) once payment is confirmed (`PAID` via `/api/payments/verify`, `/api/payments/webhook`, `pay-advance`, paid bookings, or Admin payment update), on cancellation, and on trip start in `en`, `kn`, or `hi`.
  - Online Razorpay checkouts (`POST /api/customer/bookings`) stay hidden (`deletedAt != null`) until verified in `/api/payments/verify` or `/api/payments/webhook`, and unpaid abandoned checkouts are filtered from Admin and Customer booking lists.
  - Synced `preferredLanguage` (`Customer.savedAddresses.preferredLanguage`) across auth (`/api/web/auth/*`), booking creation (mobile, web, admin), and admin customer lookup. See [api/routes.md](api/routes.md) and [main/setup.md](main/setup.md).
- **2026-12-02: Admin Customers Directory.**
  - Added `GET /api/admin/customers` (`apps/api/app/api/admin/customers/route.ts`) and Admin `/customers` page (`apps/admin/app/customers/page.tsx`) to view all logged-in/registered customers, contact details, language, active device sessions, and booking totals.
- **2026-11-29: Blog & SEO CMS Implemented (Approach B).**
  - Added `BlogPost` Prisma model, public `/api/blog` and protected `/api/admin/blog` API endpoints.
  - Added Admin Panel CMS (`/blog`) with live Google SERP preview and metrics.
  - Added customer website blog pages (`/blog` and `/blog/[slug]`), dynamic `sitemap.xml`, `robots.txt`, and rich JSON-LD schemas.
- **2026-11-28: backend extracted, envs split, images cleaned.**
  - `apps/web/app/api` and `apps/admin/app/api` moved into a new `apps/api` app.
  - Web and admin now proxy to it. Admin dev moved to port 3002.
  - Each app has its own `.env` / `.env.example`. The root `.env` is gone.
  - Tracked images went from 57.8 MB to 14.1 MB (unused files removed, fleet/icon assets converted to WebP).
  - See [deployment.md](main/deployment.md#go-live-checklist-for-the-api-split) before deploying.
