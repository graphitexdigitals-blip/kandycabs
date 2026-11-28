import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { verifyAuthToken, UserRole } from '@kandy-cabs/shared';

// Guards admin UI pages only. /api/* is proxied to apps/api (see next.config.mjs),
// which enforces its own ADMIN guard in apps/api/middleware.ts.
const PUBLIC_PATHS = ['/login', '/checkout', '/_next', '/favicon.ico', '/static', '/images'];

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  if (PUBLIC_PATHS.some((path) => pathname.startsWith(path))) {
    return NextResponse.next();
  }

  const loginUrl = new URL('/login', req.url);
  loginUrl.searchParams.set('redirect', pathname);

  // 1. Resolve token from cookie or Authorization header
  let token = req.cookies.get('kandy_session')?.value;
  if (!token) {
    const authHeader = req.headers.get('authorization');
    if (authHeader && authHeader.startsWith('Bearer ')) {
      token = authHeader.substring(7).trim();
    }
  }
  if (!token) {
    return NextResponse.redirect(loginUrl);
  }

  // 2. Verify token
  const payload = await verifyAuthToken(token);
  if (!payload || !payload.userId) {
    return NextResponse.redirect(loginUrl);
  }

  // 3. Verify ADMIN role
  if (!payload.roles || !payload.roles.includes(UserRole.ADMIN)) {
    const errorUrl = new URL('/login', req.url);
    errorUrl.searchParams.set('error', 'unauthorized_role');
    return NextResponse.redirect(errorUrl);
  }

  return NextResponse.next();
}

export const config = {
  // Everything except API (proxied), Next static assets and the favicon
  matcher: ['/((?!api/|_next/static|_next/image|favicon.ico).*)'],
};
