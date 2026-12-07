import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@kandy-cabs/db';
import { UserRole } from '@kandy-cabs/shared';
import { setCorsHeaders, handleOptions } from '@/lib/cors';
import { getAdminSession, resolveCustomerSession } from '@/lib/auth';
import { getDriverSession } from '@/lib/driver-auth';
import {
  createPresignedGetUrl,
  isS3Configured,
  isS3ObjectKey,
  verifyS3ObjectExists,
} from '@/lib/s3';

export const dynamic = 'force-dynamic';

export async function OPTIONS(req: NextRequest) {
  return handleOptions(req);
}

/**
 * Generates a short-lived presigned GET URL for private S3 objects (KYC docs, trip photos, invoices).
 * Strictly enforces ADMIN or resource-owner authorization.
 */
export async function GET(req: NextRequest) {
  try {
    if (!isS3Configured()) {
      const res = NextResponse.json(
        { success: false, message: 'Amazon S3 is not configured on this server' },
        { status: 503 }
      );
      return setCorsHeaders(res, req);
    }

    const { searchParams } = new URL(req.url);
    const objectKey = searchParams.get('key') || '';
    if (!isS3ObjectKey(objectKey)) {
      const res = NextResponse.json(
        { success: false, message: 'Invalid S3 object key' },
        { status: 400 }
      );
      return setCorsHeaders(res, req);
    }

    let token = req.cookies.get('kandy_session')?.value;
    const authHeader = req.headers.get('authorization');
    if (authHeader && authHeader.startsWith('Bearer ')) {
      token = authHeader.substring(7).trim();
    }

    const adminSession = await getAdminSession(req);
    const driverSession = adminSession ? null : await getDriverSession(req);
    const customerSession = adminSession || driverSession ? null : await resolveCustomerSession(token);

    if (!adminSession && !driverSession && !customerSession) {
      const res = NextResponse.json(
        { success: false, message: 'Authentication required' },
        { status: 401 }
      );
      return setCorsHeaders(res, req);
    }

    const isAdmin = Boolean(adminSession && adminSession.roles?.includes(UserRole.ADMIN));
    if (!isAdmin) {
      const parts = objectKey.split('/');
      const ownerSegment = parts[2] || '';
      let authorized = false;

      if (driverSession) {
        if (ownerSegment === driverSession.driverId || ownerSegment === driverSession.userId) {
          authorized = true;
        } else if (
          objectKey.startsWith('temporary/trip-images/') ||
          objectKey.startsWith('temporary/odometer-photos/')
        ) {
          const booking = await prisma.booking.findFirst({
            where: { id: ownerSegment, assignedDriverId: driverSession.driverId },
            select: { id: true },
          });
          authorized = Boolean(booking);
        }
      } else if (customerSession) {
        if (
          objectKey.startsWith('permanent/customer-profiles/') &&
          ownerSegment === customerSession.userId
        ) {
          authorized = true;
        } else if (objectKey.startsWith('invoices/')) {
          const booking = await prisma.booking.findFirst({
            where: { id: ownerSegment, customer: { userId: customerSession.userId } },
            select: { id: true },
          });
          authorized = Boolean(booking);
        }
      }

      if (!authorized) {
        const res = NextResponse.json(
          { success: false, message: 'Forbidden: you do not have access to this file' },
          { status: 403 }
        );
        return setCorsHeaders(res, req);
      }
    }

    const signedUrl = await createPresignedGetUrl({ objectKey, expiresInSeconds: 300 });
    const res = NextResponse.json({
      success: true,
      url: signedUrl,
      objectKey,
      expiresIn: 300,
    });
    return setCorsHeaders(res, req);
  } catch (err: any) {
    const res = NextResponse.json(
      { success: false, message: err?.message || 'Failed to generate signed URL' },
      { status: 500 }
    );
    return setCorsHeaders(res, req);
  }
}

/**
 * Verifies that a presigned PUT upload succeeded in S3.
 */
export async function POST(req: NextRequest) {
  try {
    if (!isS3Configured()) {
      const res = NextResponse.json(
        { success: false, message: 'Amazon S3 is not configured on this server' },
        { status: 503 }
      );
      return setCorsHeaders(res, req);
    }

    let token = req.cookies.get('kandy_session')?.value;
    const authHeader = req.headers.get('authorization');
    if (authHeader && authHeader.startsWith('Bearer ')) {
      token = authHeader.substring(7).trim();
    }

    const adminSession = await getAdminSession(req);
    const driverSession = adminSession ? null : await getDriverSession(req);
    const customerSession = adminSession || driverSession ? null : await resolveCustomerSession(token);
    if (!adminSession && !driverSession && !customerSession) {
      const res = NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
      return setCorsHeaders(res, req);
    }

    const body = await req.json();
    const objectKey = String(body.objectKey || '');
    const status = await verifyS3ObjectExists(objectKey);

    const res = NextResponse.json({
      success: status.exists,
      objectKey,
      ...status,
    });
    return setCorsHeaders(res, req);
  } catch (err: any) {
    const res = NextResponse.json(
      { success: false, message: err?.message || 'Verification failed' },
      { status: 500 }
    );
    return setCorsHeaders(res, req);
  }
}
