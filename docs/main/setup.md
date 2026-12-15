# Local Setup

Requires Node 18.18+ or 20+, and npm 10.

```bash
npm install
for d in apps/api apps/web apps/admin apps/customer-app apps/driver-app packages/db; do
  cp -n $d/.env.example $d/.env   # then fill in real values
done
npm run db:generate
```

## Run
```bash
npm run dev --workspace=api            # http://localhost:3001  (start this first)
npm run dev --workspace=web            # http://localhost:3000
npm run dev --workspace=admin          # http://localhost:3002
npm run start --workspace=customer-app # Expo
npm run start --workspace=driver-app   # Expo
```
`npm run dev` starts everything via Turbo, including the Expo bundlers.

## Env files (one per app, never committed)
| File | Holds |
| --- | --- |
| `apps/api/.env` | Every secret: DB, `JWT_SECRET`, Supabase service role, Razorpay/RazorpayX, MSG91, Exotel Voice (`EXOTEL_*`, `API_PUBLIC_URL`), `CRON_SECRET`, `FCM_SERVER_KEY` |
| `apps/web/.env` | `API_URL`, public keys (`NEXT_PUBLIC_RAZORPAY_KEY_ID`, `NEXT_PUBLIC_SUPABASE_*`), `NEXT_PUBLIC_ADMIN_URL` |
| `apps/admin/.env` | `API_URL`, `JWT_SECRET` (**must equal api's**, because admin middleware verifies the cookie), `NEXT_PUBLIC_SUPABASE_*`, `NEXT_PUBLIC_WEB_URL` |
| `apps/customer-app/.env`, `apps/driver-app/.env` | `EXPO_PUBLIC_API_URL` (LAN IP `:3001` on a device, `10.0.2.2:3001` on the Android emulator), `EXPO_PUBLIC_OLA_MAPS_*` |
| `packages/db/.env` | `DATABASE_URL` and `DIRECT_URL` for the Prisma CLI (`db:push`, `db:migrate`, `db:studio`, `db:seed`) |

- Each `.env.example` lists its keys with comments.
- Repo `scripts/*.js` that need DB or secrets load `apps/api/.env`.
- Anything `EXPO_PUBLIC_*` or `NEXT_PUBLIC_*` ships to the client, so never put a secret there.

## Checks
```bash
npm run check-types   # all workspaces
npm run build
```
`npm run lint` currently fails in web and admin because there's no ESLint config yet. `next lint` stops at its setup prompt.
