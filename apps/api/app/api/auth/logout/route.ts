import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { prisma } from '@kandy-cabs/db';
import { setCorsHeaders, handleOptions } from '@/lib/cors';
import { resolveCustomerSession } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function OPTIONS() {
  return handleOptions();
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const reqDeviceId: string | undefined = body?.deviceId;
    const reqPhone: string | undefined = body?.phone;

    let token = req.cookies.get('kandy_session')?.value;
    if (!token) {
      const authHeader = req.headers.get('authorization');
      if (authHeader && authHeader.startsWith('Bearer ')) {
        token = authHeader.substring(7).trim();
      }
    }
    if (token || reqPhone) {
      const payload = await resolveCustomerSession(token, reqPhone);
      if (payload?.userId) {
        const userRecord = await prisma.user.findUnique({
          where: { id: payload.userId },
          include: { customer: true },
        });
        if (userRecord) {
          const deviceToRemove = reqDeviceId || payload.activeDeviceId;
          let nextActiveDeviceId: string | null = null;

          if (userRecord.customer) {
            const saved = (userRecord.customer.savedAddresses as any) || {};
            const prevDevices: string[] = Array.isArray(saved.activeDevices)
              ? saved.activeDevices
              : [];
            const nextDevices = deviceToRemove
              ? prevDevices.filter((d) => d !== deviceToRemove)
              : [];
            await prisma.customer.update({
              where: { id: userRecord.customer.id },
              data: {
                savedAddresses: {
                  ...saved,
                  activeDevices: nextDevices,
                },
              },
            });
            nextActiveDeviceId = nextDevices.length > 0 ? nextDevices[nextDevices.length - 1] : null;
          }

          await prisma.user.update({
            where: { id: payload.userId },
            data: { activeDeviceId: nextActiveDeviceId },
          });
        }
      }
    }
  } catch (err) {
    console.warn('Error in POST /api/auth/logout:', err);
  }

  try {
    const cookieStore = cookies();
    cookieStore.delete('kandy_session');
  } catch (_) {
    // ignore
  }

  const response = NextResponse.json(
    { success: true, message: 'Logged out successfully' },
    { status: 200 }
  );

  try {
    response.cookies.set('kandy_session', '', {
      path: '/',
      maxAge: 0,
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
    });
  } catch (_) {
    // ignore
  }

  return setCorsHeaders(response);
}
