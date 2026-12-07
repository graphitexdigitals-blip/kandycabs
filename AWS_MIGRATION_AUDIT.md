# KANDY CABS – AWS Migration Audit & Preparation Plan

> **Audit Mode:** Strictly read-only inspection of the repository. No application code, database schema, production data, or GitHub/Vercel state has been altered. No secret values are exposed.

---

## 1. Current Architecture

```text
[Customer Web: apps/web (Next.js 14, :3000)] ──(/api/* rewrite)──┐
[Admin Panel: apps/admin (Next.js 14, :3002)] ─(/api/* rewrite)──┼──> [Backend API: apps/api (Next.js 14, :3001)]
[Customer App: apps/customer-app (Expo 51)] ──(HTTPS / Railway)──┤         │
[Driver App: apps/driver-app (Expo 51)] ──────(HTTPS / Railway)──┘         ├──> [Supabase PostgreSQL (Prisma ORM)]
                                                                           ├──> [Supabase Storage (kandy-trip-photos)]
                                                                           └──> [Local Disk Fallback (public/uploads/*)]
```

### Target AWS Architecture
| Component | Target Hosting | Domain | Port / Runtime |
|---|---|---|---|
| Customer Website (`apps/web`) | Frontend EC2 (Ubuntu 24.04) | `kandycabs.in` | `:3000` (PM2 + Nginx + Certbot) |
| Admin Dashboard (`apps/admin`) | Frontend EC2 (Ubuntu 24.04) | `admin.kandycabs.in` | `:3002` (PM2 + Nginx + Certbot) |
| Backend API (`apps/api`) | Separate Backend EC2 (Ubuntu 24.04) | `api.kandycabs.in` | `:3001` (PM2 fork mode + Nginx + Certbot) |
| Database (`packages/db`) | Existing Supabase PostgreSQL | External Managed | `DATABASE_URL` (pooler) + `DIRECT_URL` |
| Media & Documents | Private Amazon S3 Bucket | `s3://<bucket>` | IAM EC2 Role + Presigned URLs + 7-day Lifecycle |
| Background Cron | Backend EC2 `crontab` | Internal (`127.0.0.1:3001`) | Calls `/api/cron/check-expiring-documents` |

---

## 2. Existing Project Structure

```text
kandycabs-main/
├── package.json                  # npm workspaces (apps/*, packages/*) + Turborepo scripts
├── turbo.json                    # Turborepo task graph (build, check-types, lint, dev)
├── tsconfig.json
├── eas.json                      # Expo EAS build profiles (development, preview, production)
├── apps/
│   ├── web/                      # Customer Website (Next.js 14, sharp, next.config.mjs rewrites)
│   ├── admin/                    # Admin Panel (Next.js 14, leaflet, middleware.ts, next.config.mjs rewrites)
│   ├── api/                      # Backend API (Next.js 14, 118 route.ts handlers, SSE, Prisma, OCR, PDF)
│   ├── customer-app/             # Customer Mobile App (Expo SDK 51 / RN 0.74.5)
│   └── driver-app/               # Driver Mobile App (Expo SDK 51 / RN 0.74.5 + Dev Client + android/)
├── packages/
│   ├── db/                       # Prisma Client singleton + schema.prisma + env-check.js + generate.js
│   ├── shared/                   # KandyApiClient, JWT/OTP/SMS auth, pricingEngine, invoice HTML, logger
│   └── typescript-config/        # Shared tsconfig presets (base, nextjs, react-native)
└── scripts/                      # APK build, asset generation, DB reset, and benchmark utilities
```

### Frontend / Backend Separation Status
- **Cleanly Separated:** Neither `apps/web` nor `apps/admin` contains `app/api/**` routes or `@kandy-cabs/db` / Prisma imports. All 118 API routes live in `apps/api/app/api/**`.
- **Same-Origin Proxy:** `apps/web/next.config.mjs` and `apps/admin/next.config.mjs` rewrite `/api/*` and `/uploads/*` to `process.env.API_URL || 'http://localhost:3001'` so `kandy_session` cookies remain same-origin.
- **Note for EC2:** `API_URL=https://api.kandycabs.in` must be set during both `next build` and `next start` on Frontend EC2 (since `next.config.mjs` reads `API_URL` when loaded).

---

## 3. Deployment Dependencies & Vercel-Specific Items

| File | Current Implementation | AWS EC2 Impact / Replacement |
|---|---|---|
| `apps/api/vercel.json`, `apps/admin/vercel.json`, `apps/web/vercel.json` | Vercel build/output metadata | Keep untouched; use `npm run build --workspace=<app>` + PM2 on EC2 |
| `apps/*/package.json` (`vercel-build`) | Build script alias | Use `npm run build` |
| `apps/api/app/api/cron/check-expiring-documents/route.ts` | HTTP GET handler with empty `if (cronSecret && authHeader !== ...)` check; `/api/cron/` missing from `PUBLIC_PATHS` in `apps/api/middleware.ts` | Fix `CRON_SECRET` 401 guard, add `/api/cron/` to `PUBLIC_PATHS`, trigger via Backend EC2 `crontab` with lock/idempotency |
| `apps/api/app/api/admin/blog/upload/route.ts` | Writes uploaded images to `../web/public/uploads` and `../admin/public/uploads` on local disk | **Breaks across separate EC2s.** Migrate to S3 `permanent/blog/` |
| `apps/api/lib/supabase-storage.ts` & `lib/web/supabase-storage.ts` | Uploads trip/inspection photos to Supabase `kandy-trip-photos` bucket with local `public/uploads/` fallback | Replace with S3 `temporary/` (7-day lifecycle) + presigned URLs |
| `apps/api/lib/couponStore.ts` | Falls back to local `.coupons_store.json` files on disk | Persist strictly in PostgreSQL (`Prisma`) |
| `apps/api/lib/realtime-events.ts` & `lib/web/realtime-events.ts` | In-memory `EventEmitter` singleton for `/api/customer/events` & `/api/driver/events` SSE | Run `apps/api` in **PM2 `fork` mode (1 instance)** and disable Nginx `proxy_buffering` |

---

## 4. Security Issues Found

| Severity | File Path | Current Implementation | Risk | Recommended Fix |
|---|---|---|---|---|
| **Critical** | `apps/api/app/api/payments/verify/route.ts:121-135` | `let isSignatureValid = true;`; skips HMAC if `razorpay_signature` or `razorpay_order_id` omitted; hardcoded secret fallback; `===` comparison; HTML `<script>` interpolation | Unauthenticated payment bypass & XSS | Fail closed (`false` default), require both fields, use `crypto.timingSafeEqual`, remove hardcoded secret fallback, sanitize output |
| **Critical** | `apps/api/lib/auth.ts:52-196` | Accepts `token-<phone>` in production; base64-decodes invalid JWTs without signature check; authenticates by `fallbackPhone` alone | Complete customer authentication bypass | Remove unverified JWT & phone-only fallbacks; gate test tokens strictly behind `NODE_ENV !== 'production' && ALLOW_TEST_ACCOUNTS === 'true'` |
| **Critical** | `apps/api/lib/driver-auth.ts:45-160`, `apps/api/lib/web/driver-auth.ts:37-114` | Accepts `driver_session_<phone>_...` without `NODE_ENV` guard; auto-approves `KNOWN_DRIVERS` | Driver impersonation & unauthorized approval | Require verified JWTs in production; disable synthetic tokens unless `ALLOW_TEST_ACCOUNTS === 'true'` in non-prod |
| **Critical** | `apps/api/app/api/payments/webhook/route.ts:22`, `create-order/route.ts`, `wallet/withdraw/route.ts`, `admin/driver-payouts/route.ts`, `packages/shared/src/auth/jwt.ts` | Hardcoded fallback strings for `JWT_SECRET`, `RAZORPAY_*`, `RAZORPAYX_*` when env vars are missing | Predictable secrets if env var is omitted | Throw/fail closed on missing secrets in production |
| **High** | `apps/api/lib/cors.ts:4-10`, `apps/api/middleware.ts:32, 41` | `Access-Control-Allow-Origin: '*'` or arbitrary reflected `Origin` + `Allow-Credentials: true` | Invalid/insecure cross-origin credentialed requests | Strict origin allowlist (`https://kandycabs.in`, `https://admin.kandycabs.in`) |
| **High** | `apps/api/app/api/cron/check-expiring-documents/route.ts:16-18` | Empty auth `if` block + blocked by `middleware.ts` | Unauthenticated or broken cron execution | Enforce `Bearer ${CRON_SECRET}` with `401` and add `/api/cron/` to `PUBLIC_PATHS` |
| **Medium** | `apps/api/app/api/customer/events/route.ts:11-20` | Unauthenticated SSE endpoint | Anyone with a `bookingId` can stream live trip events | Require customer JWT or scoped booking token |

---

## 5. Required Code Changes (For AWS Readiness & 24/7 Operation)

1. **S3 Storage Integration (`apps/api`):**
   - Add `@aws-sdk/client-s3` and `@aws-sdk/s3-request-presigner` to `apps/api`.
   - Create centralized `apps/api/lib/s3.ts` using EC2 IAM Role (no static keys in source/mobile), supporting:
     - `temporary/trip-images/`, `temporary/odometer-photos/`, `temporary/verification/`, `temporary/temporary-documents/` (**7-day S3 Lifecycle Expiration**)
     - `permanent/customer-profiles/`, `permanent/driver-profiles/`, `permanent/vehicle-images/`, `permanent/blog/` (**never expires**)
     - `invoices/` (**never expires**)
   - Generate presigned `PUT` upload URLs (with MIME + size validation and auth) and presigned `GET` download URLs for private KYC/odometer assets.
   - Update `driver/documents`, `driver/profile`, `driver/onboarding`, `driver/trip/*`, `admin/blog/upload`, and `payments/invoices-bulk` to store S3 object keys/URLs instead of raw Base64 in PostgreSQL or local disk.
2. **Hardcoded URL Cleanup:**
   - Replace hardcoded `http://localhost:3000` / `3001` in `apps/admin/app/blog/page.tsx`, `apps/admin/app/payments/page.tsx`, `apps/admin/components/AdminTaxInvoiceModal.tsx`, `apps/admin/lib/resolveImageUrl.ts`, and `apps/web/app/*` with `NEXT_PUBLIC_WEB_URL` / `NEXT_PUBLIC_ADMIN_URL` / `API_URL`.
   - Add `images.remotePatterns` in `apps/web/next.config.mjs` for S3 bucket URLs.
3. **24/7 Backend Stability:**
   - Bound `sessionCache` `Map` in `apps/api/lib/driver-auth.ts` and `lib/web/driver-auth.ts` (max entries + TTL eviction).
   - Add `SIGTERM`/`SIGINT` graceful shutdown (`prisma.$disconnect()`) and guard `tesseract.js` OCR concurrency in `apps/api/app/api/driver/odometer/ocr/route.ts`.
   - Consolidate `apps/api/lib/web/*` with `apps/api/lib/*` so `isSessionSuperceded` and security fixes apply uniformly.
4. **Mobile Apps (`apps/customer-app`, `apps/driver-app`):**
   - Update production fallback URL from `https://kandycabs-production.up.railway.app` to `https://api.kandycabs.in` in `apps/customer-app/lib/api.ts` and `apps/driver-app/lib/api.ts` (and `RazorpayCheckoutModal.tsx` callback fallback).
   - **Existing APK Continuity:** Keep Railway / old host redirecting or DNS-aliased during cutover until existing users update to the new APK pointing to `https://api.kandycabs.in`.

---

## 6. AWS Infrastructure & Potential Deployment Failures

- **RAM / Swap on Free Tier (`t2.micro` / `t3.micro`, 1 GB RAM):** `next build` and `tesseract.js` OCR can OOM on 1 GB RAM. **Mitigation:** Configure a **2 GB swap file** on both EC2 instances (and consider `t3.small` for Backend EC2).
- **SSE Buffering in Nginx:** Default Nginx proxy buffering stalls SSE events. **Mitigation:** Set `proxy_buffering off; proxy_cache off; proxy_read_timeout 3600s;` on `/api/customer/events` and `/api/driver/events`.
- **Supabase Pooling:** `packages/db/src/client.ts` already appends `connection_limit=10&pool_timeout=30`; keep `DATABASE_URL` on port `6543` (`?pgbouncer=true`) and `DIRECT_URL` on port `5432`. Note that `packages/db/prisma/migrations` does not exist (schema uses `prisma db push`).

---

## 7. Recommended Migration Order

1. **Create Deployment & Documentation Files:** `ecosystem.config.js`, `nginx/*.conf`, `deploy/*.sh`, `.env.example` updates, `AWS-DEPLOYMENT.md`, `AWS-S3-SETUP.md`, `AWS-SECURITY-CHECKLIST.md`.
2. **Apply Security & Stability Fixes:** Payment verification fail-closed, auth bypass removal, CORS allowlist, cron auth, `sessionCache` eviction, graceful shutdown.
3. **Implement S3 Presigned Upload/Download Layer:** Without deleting existing Supabase Storage or Base64 DB records yet.
4. **Update Hardcoded URLs & Mobile Production URLs:** Point to `kandycabs.in`, `admin.kandycabs.in`, `api.kandycabs.in`.
5. **Run Local Verification:** `npm run check-types`, `npm run build --workspace=web`, `npm run build --workspace=admin`, `npm run build --workspace=api`.
6. **Provision AWS (User Action):** Create S3 bucket + 7-day `temporary/` lifecycle rule + EC2 IAM Role, launch Frontend & Backend EC2s, configure Nginx + Certbot, deploy via PM2, and test end-to-end before DNS cutover.
