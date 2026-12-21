import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@kandy-cabs/db';
import { verifyAuthToken } from '@kandy-cabs/shared';
import { setCorsHeaders, handleOptions } from '@/lib/cors';

export const dynamic = 'force-dynamic';

export async function OPTIONS() {
  return handleOptions();
}

export async function POST(req: NextRequest) {
  try {
    let token = req.cookies.get('kandy_session')?.value;
    if (!token) {
      const authHeader = req.headers.get('authorization');
      if (authHeader?.startsWith('Bearer ')) {
        token = authHeader.substring(7);
      }
    }

    if (!token) {
      const res = NextResponse.json(
        { error: 'Unauthorized', message: 'Customer authentication required' },
        { status: 401 }
      );
      return setCorsHeaders(res);
    }

    const payload = await verifyAuthToken(token);
    if (!payload?.userId) {
      const res = NextResponse.json(
        { error: 'Unauthorized', message: 'Invalid session token' },
        { status: 401 }
      );
      return setCorsHeaders(res);
    }

    const body = await req.json().catch(() => ({}));
    const pushToken = typeof body.token === 'string' ? body.token.trim() : null;

    if (!pushToken) {
      const res = NextResponse.json(
        { success: false, message: 'Valid push token required' },
        { status: 400 }
      );
      return setCorsHeaders(res);
    }

    await prisma.customer.upsert({
      where: { userId: payload.userId },
      update: { pushToken },
      create: { userId: payload.userId, pushToken },
    });

    const res = NextResponse.json({
      success: true,
      message: 'Customer push token registered successfully',
    });
    return setCorsHeaders(res);
  } catch (err: any) {
    console.error('[CustomerPushToken] Registration failed:', err);
    const res = NextResponse.json(
      { success: false, message: err?.message || 'Failed to register push token' },
      { status: 500 }
    );
    return setCorsHeaders(res);
  }
}
