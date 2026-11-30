const { SignJWT } = require('jose');

const JWT_SECRET = process.env.JWT_SECRET || 'development-jwt-secret-key-32charslong';
const BASE_URL = process.env.ADMIN_URL || 'http://localhost:3002';
const key = new TextEncoder().encode(JWT_SECRET);

const routes = [
  '/',
  '/dashboard',
  '/bookings',
  '/live-map',
  '/payments',
  '/vehicle-evidence',
  '/fleets',
  '/pricing',
  '/chauffeur',
  '/cancellation',
  '/deposits-fines',
  '/driver-payouts',
  '/coupons',
  '/analytics',
  '/banners',
  '/audit-logs'
];

async function runTestSuite() {
  console.log(`=== Testing Admin Console Routes (${BASE_URL}) ===`);

  const token = await new SignJWT({
    userId: 'automated-test-admin',
    phone: '9999999999',
    roles: ['ADMIN']
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setExpirationTime('30d')
    .sign(key);

  let passed = 0;
  let failed = 0;

  for (const r of routes) {
    try {
      const isRoot = r === '/';
      const res = await fetch(`${BASE_URL}${r}`, {
        redirect: 'manual',
        headers: { Cookie: `kandy_session=${token}` }
      });

      if (isRoot) {
        if (res.status === 307 && res.headers.get('location') === '/dashboard') {
          console.log(`  PASS | ${r.padEnd(20)} -> 307 Redirect to /dashboard`);
          passed++;
        } else {
          console.error(`  FAIL | ${r.padEnd(20)} -> Expected 307 to /dashboard, got ${res.status}`);
          failed++;
        }
      } else {
        if (res.status === 200) {
          console.log(`  PASS | ${r.padEnd(20)} -> 200 OK`);
          passed++;
        } else {
          console.error(`  FAIL | ${r.padEnd(20)} -> Expected 200 OK, got ${res.status}`);
          failed++;
        }
      }
    } catch (err) {
      console.error(`  ERROR | ${r.padEnd(19)} -> ${err.message}`);
      failed++;
    }
  }

  console.log('----------------------------------------------------');
  console.log(`Test Results: ${passed} passed, ${failed} failed.`);
  if (failed > 0) {
    process.exit(1);
  }
}

runTestSuite();
