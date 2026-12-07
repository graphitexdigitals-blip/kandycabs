import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@kandy-cabs/db';
import { DriverVerificationStatus, BookingStatus } from '@kandy-cabs/shared';
import { getAdminSession } from '@/lib/auth';
import { resolveStoredAssetUrl } from '@/lib/supabase-storage';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const session = await getAdminSession(req);
    if (!session) {
      return NextResponse.json(
        { error: 'Unauthorized', message: 'Admin privileges required' },
        { status: 401 }
      );
    }

    const { searchParams } = new URL(req.url);
    const onlineOnly = searchParams.get('onlineOnly') === 'true';

    const whereClause: any = {
      deletedAt: null,
    };

    if (onlineOnly) {
      whereClause.onlineStatus = true;
    }

    const drivers = await prisma.driver.findMany({
      where: whereClause,
      include: {
        user: {
          select: { id: true, fullName: true, phone: true },
        },
        vehicles: {
          where: { deletedAt: null },
        },
        assignedBookings: {
          where: {
            deletedAt: null,
            status: {
              in: [
                BookingStatus.DRIVER_ACCEPTED,
                BookingStatus.DRIVER_EN_ROUTE,
                BookingStatus.TRIP_STARTED,
              ],
            },
          },
          select: {
            id: true,
            humanReadableRef: true,
            status: true,
            tripType: true,
            pickupAddress: true,
            dropAddress: true,
            scheduledAt: true,
          },
        },
      },
      orderBy: [
        { onlineStatus: 'desc' },
        { user: { createdAt: 'desc' } },
      ],
    });

    const sanitizedDrivers = await Promise.all(drivers.map(async (d) => {
      let lat = d.currentLat;
      let lng = d.currentLng;
      if (typeof lat === 'number' && typeof lng === 'number') {
        if ((Math.abs(lat - 37.42) < 1.0 && Math.abs(lng - (-122.08)) < 1.0) || lng < 0) {
          lat = 12.9716;
          lng = 77.5946;
        }
      }

      let languages: string[] = [];
      if (d.adminNotes) {
        const langMatch = d.adminNotes.match(/\[Languages:\s*(\[[\s\S]*?\])\]/);
        if (langMatch && langMatch[1]) {
          try {
            const parsed = JSON.parse(langMatch[1]);
            if (Array.isArray(parsed)) languages = parsed;
          } catch {}
        }
      }

      const [profilePhotoUrl, licenseDocUrl, rcDocUrl, insuranceDocUrl] = await Promise.all([
        resolveStoredAssetUrl(d.profilePhotoUrl),
        resolveStoredAssetUrl(d.licenseDocUrl),
        resolveStoredAssetUrl(d.rcDocUrl),
        resolveStoredAssetUrl(d.insuranceDocUrl),
      ]);

      return {
        ...d,
        profilePhotoUrl,
        licenseDocUrl,
        rcDocUrl,
        insuranceDocUrl,
        currentLat: lat,
        currentLng: lng,
        languages,
      };
    }));

    return NextResponse.json(
      {
        success: true,
        drivers: sanitizedDrivers,
      },
      { status: 200 }
    );
  } catch (error: any) {
    console.error('Error in GET /api/admin/drivers/online:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Failed to fetch online drivers', drivers: [] },
      { status: 500 }
    );
  }
}
