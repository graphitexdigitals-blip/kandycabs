# Kandy Cabs: Driver and Customer Flow Test Plan (Round 2)

Generated 2026-11-28 from a read-only API pass plus a code review. **No bookings or trips were created or changed.**
Everything marked **UNTESTED** needs a real device. Tick the boxes as you go.

## 0. Setup

| Item | Value |
|---|---|
| Admin and API server | `cd apps/admin && npm run dev`, port 3001. The login page redirects to `/login`. |
| Web app | `cd apps/web && npm run dev`, port 3000. It uses its own `apps/web/.env`. |
| Admin `.env` | `apps/admin/.env` is a symlink to the root `.env`. Without it, login fails with "DATABASE_URL not found". |
| Driver app | `cd apps/driver-app && EXPO_OFFLINE=1 npx expo start -c --offline --port 8082` |
| Customer app | `cd apps/customer-app && EXPO_OFFLINE=1 npx expo start -c --offline --port 8081` |
| API URL | `EXPO_PUBLIC_API_URL=http://<Mac LAN IP>:3001` in both app `.env` files. Get the IP with `ipconfig getifaddr en0`. **It changes between sessions**, so re-check it and restart Expo with `-c`. |
| Phone | Same Wi-Fi as the Mac. Use Expo Go on SDK 51 (the Play Store version is usually too new), or a dev build. |
| Test driver | Phone `9587425635` (Rakshith, APPROVED). The OTP is `1234` and is accepted by a hard-coded bypass. |
| Admin test login | Phone `9999999999`, OTP `1234` (hard-coded master admin). |
| Customer | No known test customer. Register a new phone, or ask which one to use. |

**Warning:** `DATABASE_URL` points at a remote Supabase database (`aws-0-ap-northeast…`). Anything you create is written there. Confirm it is not production before booking or paying.

## 1. Gaps found: fix or decide before testing

Severity: **H** = security or money, **M** = correctness or flow, **L** = dev experience.

| # | Sev | Gap | Evidence | Suggested fix |
|---|---|---|---|---|
| G1 | H | `POST /api/payments/verify` marks a booking PAID without a valid signature. | `payments/verify/route.ts` sets `isSignatureValid = true`, and the check only runs when both `razorpay_signature` and `razorpay_order_id` are sent. Sending only `bookingId` and `razorpay_payment_id` skips it. The handler then sets `advancePaymentStatus: PAID`. | Reject the request when the signature or order id is missing. Also fetch the payment from Razorpay to confirm the amount and order. |
| G2 | H | `POST /api/payments/create-order` needs no login and trusts a client-supplied amount (default ₹500). | Live call with no token returned `200` with an order id. I created one Razorpay **test-mode** order while testing. | Require auth. Look up the booking and compute the amount on the server. |
| G3 | H | Razorpay key id and secret are hard-coded as fallbacks in source. | `create-order` and `verify` contain `R4sQSw…`. | Remove the fallbacks, **rotate that key**, and fail startup if the env var is missing. |
| G4 | H | Booking price is taken from the client. | `customer/bookings/route.ts:288` uses `body.exactTotalFare`, and `exactAdvanceAmount` as well. The server only calculates its own price when the client sends none. | Ignore the client values, or reject the request when they differ from the server quote by more than a small tolerance. |
| G5 | H | Dev-mode auth fallbacks (only when `NODE_ENV != production`). | `lib/auth.ts:14` treats a **missing** admin token as `dev-admin-id`. `lib/driver-auth.ts:213` makes **any unresolvable token** act as the first driver in the database. Tested: `Authorization: Bearer badtoken` on `/api/driver/status` returned Rakshith's full profile. | Make sure production always sets `NODE_ENV=production`. Gate the fallbacks behind an explicit `DEV_AUTH_BYPASS` flag. Do not rely on local results for auth testing. |
| G6 | M | Pickup OTP has no attempt limit. | `driver/trip/verify-otp` only does a single compare (`verifyOtp`). A 4-digit OTP can be brute-forced. | Add a per-booking attempt counter and lockout, and log failures. |
| G7 | M | `POST /api/driver/trip/en-route` with an empty body returned `200 "Booking is already TRIP_COMPLETED"`. | The endpoint resolved a booking without a `bookingId`. | Require `bookingId` and return 400 like the other trip endpoints. Confirm it did not change data. |
| G8 | M | Single active device per driver: logging in elsewhere invalidates the phone session. | Token carries `activeDeviceId` and `sessionVersion`. My API login may have logged the phone out. | Make sure the app shows a clear "logged in on another device" message and returns to login. |
| G9 | M | Customer pricing endpoints returned 403 "ADMIN role required" for a non-admin token (`/api/pricing/quote`, `/api/coupons/validate`). | The customer app calls both. The token I used had only the DRIVER role. | **Verify with a real CUSTOMER token.** If customers get 403 too, the booking and coupon screens are broken. |
| G10 | M | Odometer photo must be live camera only, and the server accepts any image path. | The client was changed in the last commits. The server `complete` route only checks that `finalOdometerImagePath` is non-empty. | Validate on the server that the path belongs to this booking and was uploaded by this driver. |
| G11 | M | Customer app does not bundle. | `app/index.tsx:137` requires `assets/images/banner-coorg.jpg`, which is gitignored and missing. Possibly more missing assets. | Commit the file, or remove it from `.gitignore`. Add a fallback image. |
| G12 | L | Driver app `expo-image-picker` is 15.0.7, but Expo expects `~15.1.0`. | Metro warning at startup. | `npx expo install expo-image-picker`. |
| G13 | L | `react-native-web` is not installed, so `expo start --web` fails. | Startup error. | Install it, or drop `web` from the platforms list in `app.json`. |
| G14 | L | No emulator or JDK on the Mac. Android and iOS can only be tested on a physical phone. | `simctl` and `adb` not found. | Install Android Studio, or use EAS builds (`eas.json` is already set up). |
| G15 | L | Expo wants an account login in CI or non-interactive mode. | "An Expo user account is required". | Use `--offline`, or set `EXPO_TOKEN`. |
| G16 | L | The driver login screen has a hard-coded "REGISTERED ADMIN DRIVERS" demo card (Rakshith, 9587425635). | `driver-app/app/login.tsx:663`. | Hide it in production builds. |

## 2. API checks already done (re-run to confirm)

These all passed. Anything that failed is listed in section 1. Run them again after your fixes.

```bash
B=http://localhost:3001
# Public
curl $B/api/banners ; curl $B/api/fleets ; curl $B/api/settings/cancellation-rates ; curl $B/api/settings/pet-rates   # expect 200
# Validation
curl -X POST $B/api/auth/send-otp -H 'content-type: application/json' -d '{"phone":"123"}'      # expect 400
curl -X POST $B/api/auth/verify-otp -H 'content-type: application/json' -d '{"phone":"9587425635","otp":"9999"}'  # expect 400
# Auth required
curl $B/api/auth/me ; curl $B/api/customer/bookings/list ; curl $B/api/driver/status             # expect 401 each
curl -X POST $B/api/customer/bookings -H 'content-type: application/json' -d '{}'               # expect 401
# Driver, with token from verify-otp (phone 9587425635, otp 1234, role DRIVER)
# status, profile, documents, payout, dispatches, trips -> expect 200
# Role guard: driver token on /api/admin/bookings -> expect 403
# Empty-body validation on trip start/complete/odometer/verify-otp/waiting and dispatches accept/decline -> expect 400
```

Result snapshot for the test driver: APPROVED, online, 11 dispatches (all ACCEPTED), 40 trips (30 completed), payout BANK verified.

## 3. Driver flow, device test (all UNTESTED)

Account: 9587425635, OTP 1234. Use a booking that is safe to change.

- [ ] **D1 Login:** the demo card fills the phone, OTP `1234` logs in, and the dashboard shows "Rakshith".
- [ ] **D2 Wrong OTP:** `9999` shows an error and does not log in.
- [ ] **D3 Session:** log in on a second device. The first shows a clear logged-out message (G8).
- [ ] **D4 Dashboard:** online toggle works, earnings (about ₹42,260 pending) match `/api/driver/trips`.
- [ ] **D5 Offline:** toggling offline stops new dispatches. Pings update `lastPingAt`.
- [ ] **D6 Dispatch:** a new request appears. Accept works. A second driver accepting the same booking is refused (the transaction guards this).
- [ ] **D7 Decline:** the request disappears and the status is recorded.
- [ ] **D8 En-route:** the status changes to en route and the customer sees it.
- [ ] **D9 Waiting:** the timer starts and stops, and minutes carry through to the final bill.
- [ ] **D10 Start OTP:** the correct OTP from the customer passes. A wrong OTP shows an error. Try 10 wrong attempts and note whether it locks (G6).
- [ ] **D11 Inspection:** photos upload and are saved.
- [ ] **D12 Odometer (start):** the manual reading is mandatory. There is no gallery option and no auto-detect. Take a live photo with the card viewfinder only. The 6-digit format keeps leading zeros (for example `057612`).
- [ ] **D13 Active trip:** the screen survives an app restart and the Back button. State is restored.
- [ ] **D14 Complete:** the final odometer is mandatory. A reading below the start is rejected. Toll and parking are included. Distance, balance and payment look right.
- [ ] **D15 Breakdown and override:** the breakdown and request-override buttons work.
- [ ] **D16 Wallet and payout:** settled and pending amounts are correct. Payout details (bank, UPI) save.
- [ ] **D17 Documents and onboarding:** upload and expiry warnings work. A new driver can register and sees "pending approval".
- [ ] **D18 Notifications and language:** the list loads, and language switching works.
- [ ] **D19 Network loss:** go offline mid-trip and recover. No duplicate submissions.
- [ ] **D20 Camera permission:** denying it shows a clear message and a way out.

## 4. Customer flow, device test (all UNTESTED, blocked by G11)

Fix G11 first. Use a test customer phone with OTP `1234`, and a Razorpay **test** card.

- [ ] **C1 Launch:** the home screen shows banners (`/api/banners`) and fleets (`/api/fleets`).
- [ ] **C2 Login and register:** a new phone gets an OTP, and the name is saved (`update-profile`). Wrong OTP is rejected.
- [ ] **C3 Trip types:** one-way, round trip, airport and so on each lead to cab selection.
- [ ] **C4 Quote:** price per category matches `pricing/quote`. Check this does not return 403 for a customer (G9).
- [ ] **C5 Coupon:** a valid code applies. An invalid code shows an error (G9).
- [ ] **C6 Pets and extras:** pet fees match `/api/settings/pet-rates` (cat 200, dog 500, bird 100).
- [ ] **C7 Booking:** the booking is created. Compare the stored fare with the quote (G4).
- [ ] **C8 Payment:** the Razorpay test payment succeeds and the booking becomes PAID. Closing the sheet leaves it unpaid with a retry option. Check the payment can't be faked (G1).
- [ ] **C9 Pay on drop, and fleet approval** (Tempo Traveller, Urbania): the right payment flow shows.
- [ ] **C10 My bookings:** lists by status. The detail page shows the driver, vehicle and the pickup OTP.
- [ ] **C11 Live tracking:** location sharing toggle and ping work.
- [ ] **C12 Edit booking:** allowed only before pickup.
- [ ] **C13 Cancel:** more than 3h before pickup gets a full refund. Within 3h, the fleet fee applies (₹500 hatchback, sedan; ₹1000 SUV). The amount shown matches `cancellation-rates`.
- [ ] **C14 Rate driver:** only after completion, once per trip, 1 to 5.
- [ ] **C15 Invoice:** PDF opens and totals match the trip.
- [ ] **C16 Notifications, support, terms, profile:** each opens and saves.
- [ ] **C17 Another customer's booking:** change the booking id in a request. It must return 403 or 404.

## 5. End-to-end run (customer to driver to admin)

1. Customer books and pays an advance. Admin sees the booking.
2. Admin dispatches. The driver gets the request and accepts. Customer sees the driver.
3. Driver goes en route, reaches pickup and enters the customer's OTP.
4. Driver records the start odometer, starts the trip, then completes with final odometer, toll and parking.
5. The balance is collected. The invoice is correct and both sides can rate.
6. The driver's wallet shows the earning. Admin sees the booking as completed.

## 6. Cleanup after testing

- [ ] Cancel or delete test bookings and the test Razorpay order.
- [ ] Reset `EXPO_PUBLIC_API_URL` to the production URL before building a release.
- [ ] Remove the `apps/admin/.env` symlink only if you no longer want local admin runs.
