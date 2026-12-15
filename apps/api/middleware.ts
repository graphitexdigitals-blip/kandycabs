import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { verifyAuthToken, UserRole } from '@kandy-cabs/shared';
import { resolveAllowedOrigin } from '@/lib/cors';

// Paths that skip the ADMIN guard. Customer & driver routes do their own Bearer/cookie auth.
// This is the old admin-app list, plus the routes that used to live only in apps/web
// (served unguarded there) so the website keeps working through its /api proxy.
const PUBLIC_PATHS = [
  '/api/payments',
  '/api/auth',
  '/api/banners',
  '/api/blog',
  '/api/driver',
  '/api/customer',
  '/api/settings/pet-rates',
  '/api/settings/night-charges',
  '/api/settings/airport-rates',
  '/api/settings/cancellation-rates',
  '/api/fleets',
  '/api/health',
  '/api/cron/',
  '/api/uploads/',
  '/api/webhooks/',
  // formerly apps/web only
  '/api/web/',
  '/api/pay/',
  '/api/analytics/event',
  '/api/geocode/',
];

const CORS_HEADERS = {
  'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
  'Access-Control-Allow-Headers':
    'Content-Type, Authorization, X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Date, X-Api-Version',
  'Access-Control-Allow-Credentials': 'true',
};

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // CORS preflight for all API routes
  if (req.method === 'OPTIONS') {
    const res = new NextResponse(null, { status: 200 });
    const allowedOrigin = resolveAllowedOrigin(req.headers.get('origin'));
    if (allowedOrigin) {
      res.headers.set('Access-Control-Allow-Origin', allowedOrigin);
      res.headers.set('Vary', 'Origin');
      for (const [k, v] of Object.entries(CORS_HEADERS)) res.headers.set(k, v);
    } else {
      res.headers.set('Access-Control-Allow-Methods', CORS_HEADERS['Access-Control-Allow-Methods']);
      res.headers.set('Access-Control-Allow-Headers', CORS_HEADERS['Access-Control-Allow-Headers']);
    }
    res.headers.set('Access-Control-Max-Age', '86400');
    return res;
  }

  if (PUBLIC_PATHS.some((path) => pathname.startsWith(path))) {
    return NextResponse.next();
  }

  // Everything else under /api requires an ADMIN session (cookie or Bearer token)
  let token = req.cookies.get('kandy_session')?.value;
  if (!token) {
    const authHeader = req.headers.get('authorization');
    if (authHeader && authHeader.startsWith('Bearer ')) {
      token = authHeader.substring(7).trim();
    }
  }

  if (!token) {
    return NextResponse.json(
      { error: 'Unauthorized', message: 'Authentication required for admin access' },
      { status: 401 }
    );
  }

  const payload = await verifyAuthToken(token);
  if (!payload || !payload.userId) {
    return NextResponse.json(
      { error: 'Unauthorized', message: 'Invalid or expired session token' },
      { status: 401 }
    );
  }

  if (!payload.roles || !payload.roles.includes(UserRole.ADMIN)) {
    return NextResponse.json(
      { error: 'Forbidden', message: 'Access denied: ADMIN role required' },
      { status: 403 }
    );
  }

  return NextResponse.next();
}

export const config = {
  matcher: '/api/:path*',
};
