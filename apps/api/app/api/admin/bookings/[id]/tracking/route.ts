import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@kandy-cabs/db';
import { getAdminSession } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const session = await getAdminSession(req);
    if (!session) {
      return NextResponse.json(
        { error: 'Unauthorized', message: 'Admin privileges required' },
        { status: 401 }
      );
    }

    const { id } = params;

    const [points, booking] = await Promise.all([
      prisma.tripTracking.findMany({
        where: { bookingId: id },
        orderBy: { recordedAt: 'asc' },
        take: 500,
        select: {
          id: true,
          lat: true,
          lng: true,
          recordedAt: true,
        },
      }),
      prisma.booking.findUnique({
        where: { id },
        select: {
          id: true,
          humanReadableRef: true,
          status: true,
          tripType: true,
          pickupAddress: true,
          pickupLat: true,
          pickupLng: true,
          dropAddress: true,
          dropLat: true,
          dropLng: true,
          actualPickupAddress: true,
          actualPickupLat: true,
          actualPickupLng: true,
          actualStartedAt: true,
          actualDropAddress: true,
          actualDropLat: true,
          actualDropLng: true,
          actualCompletedAt: true,
          customerCurrentLat: true,
          customerCurrentLng: true,
          customerLocationUpdatedAt: true,
          customerLocationSharingEnabled: true,
          customer: {
            select: {
              user: { select: { fullName: true, phone: true } },
            },
          },
          tripEvents: {
            where: { type: 'BOOKING_CREATED' },
            take: 1,
            select: { payloadJson: true },
          },
        },
      }),
    ]);

    const createdEv = booking?.tripEvents?.[0];
    const createdMeta =
      createdEv?.payloadJson && typeof createdEv.payloadJson === 'string'
        ? (() => { try { return JSON.parse(createdEv.payloadJson); } catch { return {}; } })()
        : (createdEv?.payloadJson as any) || {};

    const tripMeta = booking
      ? {
          bookingId: booking.id,
          humanReadableRef: booking.humanReadableRef,
          status: booking.status,
          tripType: booking.tripType,
          customerName:
            (createdMeta.passengerName ? String(createdMeta.passengerName).trim() : '') ||
            booking.customer?.user?.fullName ||
            'Customer',
          pickupAddress: booking.pickupAddress,
          pickupLat: booking.pickupLat,
          pickupLng: booking.pickupLng,
          dropAddress: booking.dropAddress,
          dropLat: booking.dropLat,
          dropLng: booking.dropLng,
          actualPickupAddress: booking.actualPickupAddress,
          actualPickupLat: booking.actualPickupLat,
          actualPickupLng: booking.actualPickupLng,
          actualStartedAt: booking.actualStartedAt ? booking.actualStartedAt.toISOString() : null,
          actualDropAddress: booking.actualDropAddress,
          actualDropLat: booking.actualDropLat,
          actualDropLng: booking.actualDropLng,
          actualCompletedAt: booking.actualCompletedAt ? booking.actualCompletedAt.toISOString() : null,
          customerCurrentLat: booking.customerLocationSharingEnabled ? booking.customerCurrentLat : null,
          customerCurrentLng: booking.customerLocationSharingEnabled ? booking.customerCurrentLng : null,
          customerLocationUpdatedAt: booking.customerLocationUpdatedAt
            ? booking.customerLocationUpdatedAt.toISOString()
            : null,
        }
      : null;

    return NextResponse.json(
      {
        success: true,
        points,
        tripMeta,
      },
      { status: 200 }
    );
  } catch (error: any) {
    console.error('Error in GET /api/admin/bookings/[id]/tracking:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Failed to fetch tracking points', points: [] },
      { status: 500 }
    );
  }
}
