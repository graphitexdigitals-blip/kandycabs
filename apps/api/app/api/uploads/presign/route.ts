import { NextRequest, NextResponse } from 'next/server';
import { UserRole } from '@kandy-cabs/shared';
import { setCorsHeaders, handleOptions } from '@/lib/cors';
import { getAdminSession, resolveCustomerSession } from '@/lib/auth';
import { getDriverSession } from '@/lib/driver-auth';
import {
  ALLOWED_S3_FOLDERS,
  S3UploadFolder,
  createPresignedPutUrl,
  isS3Configured,
} from '@/lib/s3';

export const dynamic = 'force-dynamic';

export async function OPTIONS(req: NextRequest) {
  return handleOptions(req);
}

export async function POST(req: NextRequest) {
  try {
    if (!isS3Configured()) {
      const res = NextResponse.json(
        { success: false, message: 'Amazon S3 is not configured on this server' },
        { status: 503 }
      );
      return setCorsHeaders(res, req);
    }

    // Authenticate caller (Admin, Driver, or Customer)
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

    const body = await req.json();
    const folder = String(body.folder || '') as S3UploadFolder;
    const contentType = String(body.contentType || '');
    const fileSizeBytes = Number(body.fileSizeBytes || 0);
    const customName = body.customName ? String(body.customName) : undefined;
    const bookingId = body.bookingId ? String(body.bookingId) : undefined;

    if (!ALLOWED_S3_FOLDERS.has(folder)) {
      const res = NextResponse.json(
        { success: false, message: 'Invalid S3 folder' },
        { status: 400 }
      );
      return setCorsHeaders(res, req);
    }

    // Role-based folder restrictions
    const isAdmin = Boolean(adminSession && adminSession.roles?.includes(UserRole.ADMIN));
    if (!isAdmin) {
      if (folder === 'permanent/blog' || folder === 'invoices') {
        const res = NextResponse.json(
          { success: false, message: 'Forbidden folder for this role' },
          { status: 403 }
        );
        return setCorsHeaders(res, req);
      }
      if (customerSession && folder !== 'permanent/customer-profiles') {
        const res = NextResponse.json(
          { success: false, message: 'Customers may only upload profile photos' },
          { status: 403 }
        );
        return setCorsHeaders(res, req);
      }
    }

    const ownerId =
      bookingId ||
      driverSession?.driverId ||
      customerSession?.userId ||
      adminSession?.userId ||
      'admin';

    const presigned = await createPresignedPutUrl({
      folder,
      ownerId,
      contentType,
      fileSizeBytes,
      customName,
    });

    const res = NextResponse.json({
      success: true,
      uploadUrl: presigned.uploadUrl,
      objectKey: presigned.objectKey,
      expiresIn: presigned.expiresIn,
    });
    return setCorsHeaders(res, req);
  } catch (err: any) {
    const res = NextResponse.json(
      { success: false, message: err?.message || 'Failed to generate presigned upload URL' },
      { status: 400 }
    );
    return setCorsHeaders(res, req);
  }
}
