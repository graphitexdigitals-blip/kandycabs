import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

// Public routes accessible without admin authentication
const PUBLIC_PATHS = ['/login', '/checkout', '/_next', '/favicon.ico', '/static', '/images'];

/**
 * Lightweight, Edge-Runtime-safe JWT payload parser.
 * Eliminates heavy Node.js stream dependencies in Next.js Edge middleware.
 */
function parseJwtPayload(token: string): any {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = atob(base64);
    const payload = JSON.parse(json);
    if (payload.exp && Date.now() >= payload.exp * 1000) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  if (PUBLIC_PATHS.some((path) => pathname.startsWith(path))) {
    return NextResponse.next();
  }

  // If a session cookie is present, check token validity & role
  const token = req.cookies.get('kandy_session')?.value;
  if (token) {
    const payload = parseJwtPayload(token);
    if (!payload || !payload.userId || !payload.roles?.includes('ADMIN')) {
      const loginUrl = new URL('/login', req.url);
      loginUrl.searchParams.set('redirect', pathname);
      return NextResponse.redirect(loginUrl);
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!api/|_next/static|_next/image|favicon.ico).*)'],
};
