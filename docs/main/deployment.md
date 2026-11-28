# Deployment

| App | Host | Build / start | Env |
| --- | --- | --- | --- |
| api | Railway (`kandycabs-production.up.railway.app`); root `npm start` now starts api | `npm run build` / `npm start` (uses `$PORT`, default 3001) | everything in `apps/api/.env.example` |
| web | Vercel, root `apps/web` → kandycabs.com | `npx next build` | `API_URL` = deployed api URL, plus `apps/web/.env.example` |
| admin | Vercel, root `apps/admin` → admin.kandycabs.com | `npx next build` | `API_URL`, `JWT_SECRET` (same as api), plus `apps/admin/.env.example` |
| mobile | EAS (`eas build --profile production` in each app dir) | n/a | `EXPO_PUBLIC_*` only |

## Go-live checklist for the api split
1. **Deploy api first, and check `GET <api>/api/health` returns 200.**
   - Railway's root `npm start` used to start admin, so that host served admin pages as well as the API. It now serves only the API, at the same `/api/*` paths, so mobile builds pointing at it keep working.
   - Admin pages must be reached via admin.kandycabs.com.
2. Set `API_URL` on the web and admin Vercel projects, then redeploy. **Without it, `/api/*` proxies to localhost and the sites break.** The build only prints a warning.
3. Set `JWT_SECRET` on admin to the api value.
4. Point the **Razorpay webhook** at `<api>/api/payments/webhook`. The old web URL also keeps working through the proxy.
5. If any cron job calls `/api/cron/check-expiring-documents`, point it at the api host.
   - The api middleware requires an ADMIN session for `/api/cron/*`, as admin's did before. A caller that only sends `CRON_SECRET` gets 401. That was already the case before the split.
6. Keep the uptime monitor on `<api>/api/health` (stops Supabase from pausing).
7. Run api as **one instance**: realtime SSE uses an in-process emitter.

## Mobile
- The production API URL is hard-coded in `apps/*/lib/api.ts` (`PROD_API_URL`, the Railway host). Change it there on the next release if the api moves.
- Only `EXPO_PUBLIC_*` vars are bundled into the app.
