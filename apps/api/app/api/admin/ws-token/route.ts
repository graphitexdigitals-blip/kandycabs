import { NextRequest, NextResponse } from 'next/server';
import { SignJWT } from 'jose';
import { getAdminSession } from '@/lib/auth';
import { handleOptions, setCorsHeaders } from '@/lib/cors';

export const dynamic = 'force-dynamic';

const DEFAULT_JWT_SECRET = 'super-secret-jwt-key-change-in-production';

export async function OPTIONS(req: NextRequest) {
  return handleOptions(req);
}

/**
 * Issues a short-lived (5-minute) signed WebSocket handshake token for Admin browsers
 * so they can connect directly to wss://<api-host>/ws without keeping persistent sockets
 * on the Frontend EC2 proxy.
 */
export async function GET(req: NextRequest) {
  const session = await getAdminSession(req);
  if (!session) {
    return setCorsHeaders(
      NextResponse.json({ success: false, message: 'Admin privileges required' }, { status: 401 }),
      req
    );
  }

  const secret = process.env.JWT_SECRET || DEFAULT_JWT_SECRET;
  const key = new TextEncoder().encode(secret);

  const token = await new SignJWT({
    userId: session.userId,
    phone: session.phone,
    roles: session.roles,
    wsScope: 'ADMIN',
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(key);

  const publicApiBase =
    process.env.WS_PUBLIC_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    process.env.API_PUBLIC_URL ||
    '';

  let wsUrl = '';
  if (publicApiBase) {
    wsUrl = publicApiBase
      .replace(/\/+$/, '')
      .replace(/^https:\/\//i, 'wss://')
      .replace(/^http:\/\//i, 'ws://');
    if (!wsUrl.endsWith('/ws')) wsUrl += '/ws';
  } else {
    // Derive from incoming request host (works on localhost:3001 and behind Nginx Host header)
    const proto = req.headers.get('x-forwarded-proto') || req.nextUrl.protocol.replace(':', '') || 'http';
    const host = req.headers.get('x-forwarded-host') || req.headers.get('host') || '127.0.0.1:3001';
    const wsProto = proto === 'https' ? 'wss' : 'ws';
    wsUrl = `${wsProto}://${host}/ws`;
  }

  return setCorsHeaders(
    NextResponse.json(
      { success: true, token, wsUrl },
      { headers: { 'Cache-Control': 'no-store' } }
    ),
    req
  );
}
