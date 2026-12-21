# API Routes (`apps/api/app/api`)

127 route handlers. Groups and counts:

| Group | # | Auth | Used by |
| --- | --- | --- | --- |
| `admin/*` | 39 | ADMIN session (middleware) | admin UI |
| `driver/*` | 26 | driver Bearer token (`lib/driver-auth`) | driver-app |
| `customer/*` | 13 | customer cookie or Bearer | customer-app, web |
| `auth/*` | 5 | public (OTP login, `me`, logout) | all clients |
| `payments/*` | 3 | public; `webhook` checks the Razorpay HMAC | web, customer-app, Razorpay |
| `settings/*` | 4 | public read | all clients |
| `banners`, `fleets`, `pricing/quote`, `health` | 4 | public | all clients |
| `pay/[ref]`, `analytics/event`, `geocode/reverse` | 3 | public | web |
| `webhooks/exotel/*` | 3 | public (`PUBLIC_PATHS`) | Exotel Voice Agent (`ride-context`, `voicebot-url`, `status`) |
| `coupons/validate` | 1 | ADMIN (not on the public list) | customer-app (see note) |
| `cron/check-expiring-documents` | 1 | ADMIN plus `CRON_SECRET` | scheduler |
| `web/*` | 25 | as per the route | web, through its proxy |

- The public list is `PUBLIC_PATHS` in `apps/api/middleware.ts`. Everything else under `/api` needs an ADMIN `kandy_session` cookie or Bearer token.
- **WebSocket Gateway (`/ws`):** Hosted by `apps/api/server.mjs` on port `3001` alongside Next.js (`apps/api/lib/ws-hub-core.mjs`, `apps/api/lib/ws-hub.ts`). Supports `ADMIN` (via short-lived JWT from `GET /api/admin/ws-token`), `DRIVER` (`driver:<id>`, `driver:ALL`, upstream `GPS_PING`, instant `SESSION_TERMINATED`), `CUSTOMER` (`customer:<id>`, `booking:<id>`, `public:fleets`), and unauthenticated `fleets=1` (`public:fleets`). Existing SSE routes (`/api/driver/events`, `/api/customer/events`) remain intact for older APKs.
- **`web/*` holds the website's own copies of 25 routes that diverged from the admin/mobile copy**:
  - auth: `me`, `send-otp`, `verify-otp`, `update-profile`;
  - customer: `bookings`, `bookings/list`, `bookings/:id/invoice`, `bookings/:id/pay-advance`, `notifications`;
  - driver: `dispatches`, `dispatches/accept`, `documents`, `payout`, `ping`, `profile`, `status`, `trip/complete`, `trip/en-route`, `trip/start`, `trip/waiting`;
  - payments `create-order`, `pricing/quote`, `banners`, and settings `cancellation-rates`, `pet-rates`.

  The website proxy maps `/api/<path>` to `/api/web/<path>` for exactly these (`WEB_VARIANT_ROUTES` in `apps/web/next.config.mjs`).
- Routes that were identical, or differed only cosmetically (`health`, `fleets`, `payments/verify`, `auth/logout`), exist once.
- The website's `settings/pet-rates` used to accept an **unauthenticated `POST`** that overwrote rates. It was removed during the split; rates are edited via `admin/settings/pet-rates`.

## Known issues (carried over unchanged, need a decision)
- **Auth bypass via `token-<phone>`.** `auth/me`, `customer/bookings`, `customer/bookings/list`, `customer/bookings/[id]/pay-advance` and `customer/notifications` accept a Bearer token of the form `token-<phone>` and resolve it to that user without verification. The customer app sets such tokens in a login fallback (`app/login.tsx`, `components/AuthModal.tsx`).
- **Coupon validation is admin-only.** `coupons/validate` is not on the public list, so the customer app's call gets 401/403 for non-admin users.
- **Push notifications & reminders.** `POST /api/driver/push-token` and `POST /api/customer/push-token` save native FCM/Expo device tokens (`Driver.pushToken`, `Customer.pushToken`). `GET /api/cron/trip-reminders` (guarded by `CRON_SECRET`) sends one-time start-trip reminders to drivers within 35 min of pickup. Requires `FIREBASE_SERVICE_ACCOUNT_JSON` or `FIREBASE_SERVICE_ACCOUNT_PATH` for FCM HTTP v1; in-app `/ws` banners work without Firebase config.
