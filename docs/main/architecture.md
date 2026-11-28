# Architecture

## Apps
| App | Path | Port | Role |
| --- | --- | --- | --- |
| api | `apps/api` | 3001 | Next.js 14, API-only. All `app/api/**` route handlers, auth, payments, OTP, realtime |
| web | `apps/web` | 3000 | Customer website (frontend only) |
| admin | `apps/admin` | 3002 | Operations dashboard (frontend only) |
| customer-app | `apps/customer-app` | Expo | Customer mobile app |
| driver-app | `apps/driver-app` | Expo | Driver mobile app |

Packages: `packages/db` (Prisma schema + client), `packages/shared` (types, pricing engine, JWT/OTP helpers, API client), `packages/typescript-config`.

## How requests reach the API
- **Web and admin proxy `/api/*`.** They use Next `rewrites()` in their `next.config.mjs` to send `/api/*` (and `/uploads/*`) to `API_URL`.
  - The browser stays same-origin, so the `kandy_session` cookie and all relative `fetch('/api/...')` calls work unchanged.
  - The proxy also keeps `https://<admin-host>/api/*` alive for mobile builds that point at the admin host.
- **Mobile calls api directly** via `EXPO_PUBLIC_API_URL`.
  - The fallback in `lib/api.ts` is port 3001 (dev) or the Railway URL (prod).

## `/api/web/*`: website-specific route copies
- Before the split, web and admin each had their own copies of 46 routes, and 25 of them had **diverged**. Examples:
  - web's `auth/verify-otp` has no single-device login;
  - web's `payments/create-order` computes the fare when no amount is sent.
- To avoid changing behaviour, the admin/mobile copy is served at `/api/<path>`, and the website's copy at `/api/web/<path>`.
- `WEB_VARIANT_ROUTES` in `apps/web/next.config.mjs` maps the website's calls to the right copy.
  - **Keep that list in sync with `apps/api/app/api/web/`.**
- Web-variant routes import web's lib versions from `apps/api/lib/web/*`.
- Merging each pair into one route is a follow-up. Once merged, delete the web copy and its entry in the list.

## Non-obvious constraints
- **Realtime runs in process.** Driver and customer SSE events use a `global` `EventEmitter` (`lib/realtime-events.ts`), so the api must run as a **single instance**. Both route variants share that one emitter.
- **Local file fallbacks write into `apps/api`**: banner and coupon stores (`.banners_store.json`, `.coupons_store.json`) and `public/uploads/`. All are gitignored. The DB is the primary store.
- **Auth guard:** `apps/api/middleware.ts` requires an ADMIN session for any `/api` path not on its `PUBLIC_PATHS` list. Customer and driver routes authenticate themselves. Admin's `middleware.ts` now only guards UI pages.
- **Admin's frontend keeps local copies of client-safe libs** (`distance`, `geocoding`, `documentExpiry`, `resolveImageUrl`), and so does api.
