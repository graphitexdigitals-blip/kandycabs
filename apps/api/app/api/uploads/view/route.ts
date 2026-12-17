import { NextRequest, NextResponse } from 'next/server';
import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { prisma } from '@kandy-cabs/db';
import { UserRole } from '@kandy-cabs/shared';
import { setCorsHeaders, handleOptions } from '@/lib/cors';
import { getAdminSession, resolveCustomerSession } from '@/lib/auth';
import { getDriverSession } from '@/lib/driver-auth';
import { isS3Configured, isS3ObjectKey } from '@/lib/s3';

export const dynamic = 'force-dynamic';

let cachedViewClient: S3Client | null = null;

function createViewS3Client(): S3Client {
  const region = (process.env.AWS_REGION || 'ap-southeast-2').trim();
  return new S3Client({ region });
}

function getViewS3Client(forceRefresh = false): S3Client {
  if (!cachedViewClient || forceRefresh) {
    cachedViewClient = createViewS3Client();
  }
  return cachedViewClient;
}

function inferContentTypeFromKey(objectKey: string): string {
  const lower = objectKey.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  return 'application/octet-stream';
}

function extractOwnerSegment(objectKey: string): string | null {
  const parts = objectKey.split('/');
  // S3 keys follow "<tier>/<folder>/<ownerId>/<filename>" (4 segments)
  if (parts.length >= 4 && parts[2]) {
    return parts[2];
  }
  return null;
}

async function authorizeObjectAccess(
  req: NextRequest,
  objectKey: string
): Promise<{ ok: true } | { ok: false; status: number; message: string }> {
  let token = req.cookies.get('kandy_session')?.value;
  const authHeader = req.headers.get('authorization');
  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.substring(7).trim();
  }

  const adminSession = await getAdminSession(req);
  if (adminSession && adminSession.roles?.includes(UserRole.ADMIN)) {
    return { ok: true };
  }

  const driverSession = await getDriverSession(req);
  if (driverSession) {
    if (objectKey.includes(driverSession.driverId)) {
      return { ok: true };
    }
    const ownerId = extractOwnerSegment(objectKey);
    if (
      ownerId &&
      (objectKey.startsWith('temporary/trip-images/') ||
        objectKey.startsWith('temporary/odometer-photos/') ||
        objectKey.startsWith('temporary/verification/'))
    ) {
      const booking = await prisma.booking.findUnique({
        where: { id: ownerId },
        select: { assignedDriverId: true },
      });
      if (booking?.assignedDriverId === driverSession.driverId) {
        return { ok: true };
      }
    }
    return { ok: false, status: 403, message: 'Forbidden object key' };
  }

  const customerSession = await resolveCustomerSession(token);
  if (customerSession) {
    if (
      objectKey.startsWith(`permanent/customer-profiles/${customerSession.userId}`) ||
      objectKey.startsWith('permanent/blog/')
    ) {
      return { ok: true };
    }
    const ownerId = extractOwnerSegment(objectKey);
    if (
      ownerId &&
      (objectKey.startsWith('temporary/trip-images/') ||
        objectKey.startsWith('temporary/odometer-photos/') ||
        objectKey.startsWith('invoices/'))
    ) {
      const booking = await prisma.booking.findUnique({
        where: { id: ownerId },
        select: { customerId: true },
      });
      if (booking?.customerId === customerSession.userId) {
        return { ok: true };
      }
    }
    return { ok: false, status: 403, message: 'Forbidden object key' };
  }

  return { ok: false, status: 401, message: 'Authentication required' };
}

export async function OPTIONS(req: NextRequest) {
  return handleOptions(req);
}

/**
 * Authenticated same-origin media proxy for Admin / client views.
 * Streams S3 objects directly from Backend EC2 IAM credentials so browsers
 * are unaffected by STS presigned URL rotation or S3 CORS restrictions,
 * and falls back to legacy Supabase Storage when needed.
 */
export async function GET(req: NextRequest) {
  try {
    const rawKey = String(req.nextUrl.searchParams.get('key') || '').trim();
    const objectKey = rawKey.replace(/^\/+/, '');

    if (
      !objectKey ||
      objectKey.includes('..') ||
      objectKey.includes('\\') ||
      !isS3ObjectKey(objectKey)
    ) {
      const res = NextResponse.json(
        { success: false, message: 'Invalid object key' },
        { status: 400 }
      );
      return setCorsHeaders(res, req);
    }

    const authResult = await authorizeObjectAccess(req, objectKey);
    if (!authResult.ok) {
      const res = NextResponse.json(
        { success: false, message: authResult.message },
        { status: authResult.status }
      );
      return setCorsHeaders(res, req);
    }

    const bucket = (process.env.AWS_S3_BUCKET || '').trim();
    if (isS3Configured() && bucket) {
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          const client = getViewS3Client(attempt > 0);
          const s3Res = await client.send(
            new GetObjectCommand({
              Bucket: bucket,
              Key: objectKey,
            })
          );

          if (s3Res.Body) {
            const bytes = await s3Res.Body.transformToByteArray();
            const contentType = s3Res.ContentType || inferContentTypeFromKey(objectKey);
            const res = new NextResponse(Buffer.from(bytes), {
              status: 200,
              headers: {
                'Content-Type': contentType,
                'Cache-Control': 'private, max-age=300',
                'X-Content-Type-Options': 'nosniff',
              },
            });
            return setCorsHeaders(res, req);
          }
        } catch (err: any) {
          const code = String(err?.name || err?.Code || '');
          const isAuthRetryable =
            attempt === 0 &&
            (code.includes('ExpiredToken') ||
              code.includes('InvalidToken') ||
              code.includes('CredentialsProviderError'));
          if (isAuthRetryable) {
            continue;
          }
          if (code !== 'NoSuchKey' && err?.$metadata?.httpStatusCode !== 404) {
            console.warn('S3 view proxy error for', objectKey, code || err?.message);
          }
          break;
        }
      }
    }

    // Fallback for legacy objects still residing in Supabase Storage
    const supabaseUrl = (
      process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://kkerjotsahmkwbldjdhf.supabase.co'
    ).replace(/\/+$/, '');
    const legacyUrl = `${supabaseUrl}/storage/v1/object/public/kandy-trip-photos/${objectKey}`;
    const legacyRes = await fetch(legacyUrl).catch(() => null);
    if (legacyRes && legacyRes.ok) {
      const buf = Buffer.from(await legacyRes.arrayBuffer());
      const res = new NextResponse(buf, {
        status: 200,
        headers: {
          'Content-Type':
            legacyRes.headers.get('content-type') || inferContentTypeFromKey(objectKey),
          'Cache-Control': 'private, max-age=300',
          'X-Content-Type-Options': 'nosniff',
        },
      });
      return setCorsHeaders(res, req);
    }

    const notFoundRes = NextResponse.json(
      { success: false, message: 'Media object not found' },
      { status: 404 }
    );
    return setCorsHeaders(notFoundRes, req);
  } catch (error: any) {
    console.error('Upload view route error:', error);
    const res = NextResponse.json(
      { success: false, message: error?.message || 'Failed to load media' },
      { status: 500 }
    );
    return setCorsHeaders(res, req);
  }
}
