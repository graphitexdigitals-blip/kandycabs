# KANDY CABS – AWS Production Security Checklist

- [ ] **EC2 Network & Ports:** Only ports `22` (restricted to admin IP), `80`, and `443` open in AWS Security Groups. Ports `3000`, `3001`, and `3002` are bound to localhost/private proxy only.
- [ ] **HTTPS / TLS:** Certbot SSL active for `kandycabs.in`, `www.kandycabs.in`, `admin.kandycabs.in`, and `api.kandycabs.in` with `certbot renew --dry-run` verified.
- [ ] **Environment Secrets:**
  - `JWT_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `RAZORPAYX_*`, `MSG91_AUTH_KEY`, `CRON_SECRET`, and `FCM_SERVER_KEY` exist **only** on Backend EC2 (`apps/api/.env`) — except `JWT_SECRET` on Admin Next.js middleware (`apps/admin/.env`).
  - Zero private secrets in `NEXT_PUBLIC_*` or `EXPO_PUBLIC_*`.
- [ ] **Authentication & Payment Guards:**
  - `NODE_ENV=production` verified on all PM2 processes (`ecosystem.config.js`).
  - `ALLOW_TEST_ACCOUNTS` is unset or `false` in production.
  - Razorpay webhook (`https://api.kandycabs.in/api/payments/webhook`) configured with `RAZORPAY_WEBHOOK_SECRET`.
- [ ] **S3 & KYC Privacy:**
  - S3 bucket has **Block All Public Access** enabled.
  - Backend EC2 uses an **IAM Instance Role** (no long-lived IAM user keys).
  - Driver KYC docs (`licenseDocUrl`, `rcDocUrl`, `insuranceDocUrl`) are accessed only via short-lived presigned `GET` URLs after admin/owner authorization.
- [ ] **Database (Supabase):**
  - `DATABASE_URL` uses PgBouncer pooler (`:6543?pgbouncer=true`).
  - `DIRECT_URL` uses direct connection (`:5432`) for schema operations.
