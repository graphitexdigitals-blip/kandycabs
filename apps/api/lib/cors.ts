import { NextRequest, NextResponse } from 'next/server';

const STATIC_ALLOWED_ORIGINS = [
  'https://kandycabs.com',
  'https://www.kandycabs.com',
  'https://admin.kandycabs.com',
  'https://dev.kandycabs.com',
  'https://admin-dev.kandycabs.com',
  'https://kandycabs.in',
  'https://www.kandycabs.in',
  'https://admin.kandycabs.in',
  process.env.NEXT_PUBLIC_WEB_URL,
  process.env.NEXT_PUBLIC_ADMIN_URL,
]
  .filter((v): v is string => Boolean(v && v.trim()))
  .map((v) => v.replace(/\/+$/, ''));

const DEV_ALLOWED_ORIGINS = [
  'http://localhost:3000',
  'http://localhost:3001',
  'http://localhost:3002',
  'http://127.0.0.1:3000',
  'http://127.0.0.1:3001',
  'http://127.0.0.1:3002',
];

export function resolveAllowedOrigin(origin?: string | null): string | null {
  if (!origin) return null;
  const normalized = origin.replace(/\/+$/, '');
  if (STATIC_ALLOWED_ORIGINS.includes(normalized)) {
    return normalized;
  }
  if (process.env.NODE_ENV !== 'production') {
    if (
      DEV_ALLOWED_ORIGINS.includes(normalized) ||
      /^http:\/\/(localhost|127\.0\.0\.1|10\.0\.2\.2|192\.168\.\d+\.\d+)(:\d+)?$/.test(normalized)
    ) {
      return normalized;
    }
  }
  return null;
}

export function setCorsHeaders(res: NextResponse, req?: NextRequest): NextResponse {
  const origin = req?.headers.get('origin');
  const allowedOrigin = resolveAllowedOrigin(origin);

  if (allowedOrigin) {
    res.headers.set('Access-Control-Allow-Origin', allowedOrigin);
    res.headers.set('Access-Control-Allow-Credentials', 'true');
    res.headers.set('Vary', 'Origin');
  } else if (!origin && process.env.NODE_ENV !== 'production') {
    res.headers.set('Access-Control-Allow-Origin', 'http://localhost:3000');
  }

  res.headers.set('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  res.headers.set(
    'Access-Control-Allow-Headers',
    'Content-Type, Authorization, X-Requested-With, Accept'
  );
  return res;
}

export function handleOptions(req?: NextRequest) {
  const response = new NextResponse(null, { status: 204 });
  return setCorsHeaders(response, req);
}
