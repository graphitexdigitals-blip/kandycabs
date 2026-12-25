import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@kandy-cabs/db';
import { getDriverSession } from '@/lib/driver-auth';
import { BookingStatus, DriverVerificationStatus, getDistanceInMeters } from '@kandy-cabs/shared';
import { setCorsHeaders, handleOptions } from '@/lib/cors';
import { RealtimeEvents } from '@/lib/realtime-events';
import { triggerExotelVoiceReminder } from '@/lib/exotel-voice';

export const dynamic = 'force-dynamic';

export async function OPTIONS() {
  return handleOptions();
}

export async function POST(req: NextRequest) {
  try {
    const session = await getDriverSession(req);
    if (!session) {
      const res = NextResponse.json(
        { error: 'Unauthorized', message: 'Driver authentication required' },
        { status: 401 }
      );
      return setCorsHeaders(res);
    }

    if (session.driver.verificationStatus !== DriverVerificationStatus.APPROVED) {
      const res = NextResponse.json(
        {
          success: false,
          message: 'Your account is pending admin verification. You cannot run trips until approved by Admin.',
        },
        { status: 403 }
      );
      return setCorsHeaders(res);
    }

    const body = await req.json();
    const { bookingId, action, status: requestedStatus, driverLat, driverLng } = body;

    const booking = await prisma.booking.findFirst({
      where: {
        id: bookingId,
        assignedDriverId: session.driverId,
      },
    });

    if (!booking) {
      const res = NextResponse.json(
        { success: false, message: 'Active booking not found for this driver' },
        { status: 404 }
      );
      return setCorsHeaders(res);
    }

    const isRevert = action === 'NOT_REACHED' || action === 'REVERT' || requestedStatus === BookingStatus.DRIVER_ACCEPTED;
    const isReached = action === 'REACHED';
    const isStartSlide = action === 'START_SLIDE';
    const targetStatus = isRevert ? BookingStatus.DRIVER_ACCEPTED : BookingStatus.DRIVER_EN_ROUTE;

    // Enforce pickup radius when driver marks "Arrived at Pickup": 5 km (5000 m) for Airport trips, 1 km (1000 m) for all others
    if (
      isReached &&
      typeof booking.pickupLat === 'number' &&
      typeof booking.pickupLng === 'number' &&
      !(booking.pickupLat === 0 && booking.pickupLng === 0)
    ) {
      const isAirportTrip = String(booking.tripType || '').toUpperCase().includes('AIRPORT');
      const allowedRadiusMeters = isAirportTrip ? 5000 : 1000;
      const radiusLabel = isAirportTrip ? '5 km' : '1 km';

      const resolvedLat =
        typeof driverLat === 'number' && !isNaN(driverLat)
          ? driverLat
          : session.driver.currentLat;
      const resolvedLng =
        typeof driverLng === 'number' && !isNaN(driverLng)
          ? driverLng
          : session.driver.currentLng;

      if (typeof resolvedLat === 'number' && typeof resolvedLng === 'number') {
        const distMeters = Math.round(
          getDistanceInMeters(resolvedLat, resolvedLng, booking.pickupLat, booking.pickupLng)
        );
        if (distMeters > allowedRadiusMeters) {
          const res = NextResponse.json(
            {
              success: false,
              code: 'OUTSIDE_PICKUP_RADIUS',
              distanceMeters: distMeters,
              allowedRadiusMeters,
              message: `You must be within ${radiusLabel} of the customer pickup location to mark Arrived at Pickup (currently ${(distMeters / 1000).toFixed(2)} km away).`,
            },
            { status: 400 }
          );
          return setCorsHeaders(res);
        }
      }
    }

    // Do not downgrade if already TRIP_STARTED or TRIP_COMPLETED
    if (
      booking.status === BookingStatus.TRIP_STARTED ||
      booking.status === BookingStatus.TRIP_COMPLETED ||
      booking.status === BookingStatus.CANCELLED
    ) {
      const res = NextResponse.json(
        { success: true, message: `Booking is already ${booking.status}`, status: booking.status },
        { status: 200 }
      );
      return setCorsHeaders(res);
    }

    // Sliding "START TRIP" before vehicle inspection fires the AI voicebot immediately
    // without advancing status to DRIVER_EN_ROUTE yet (so inspection photos are not skipped).
    if (isStartSlide) {
      triggerExotelVoiceReminder({
        eventType: 'TRIP_STARTED',
        bookingId,
      }).catch(() => {});
      const res = NextResponse.json(
        { success: true, message: 'Driver start-trip call notification triggered', status: booking.status },
        { status: 200 }
      );
      return setCorsHeaders(res);
    }

    const nowIso = new Date().toISOString();

    await prisma.$transaction(async (tx) => {
      await tx.booking.update({
        where: { id: bookingId },
        data: { status: targetStatus },
      });

      const eventType = isRevert
        ? 'DRIVER_ACCEPTED'
        : isReached
        ? 'DRIVER_ARRIVED_AT_PICKUP'
        : 'DRIVER_EN_ROUTE';

      await tx.tripEvent.create({
        data: {
          bookingId,
          type: eventType,
          payloadJson: {
            driverId: session.driverId,
            timestamp: nowIso,
            action: isRevert ? 'NOT_REACHED' : isReached ? 'ARRIVED_AT_PICKUP' : 'START_TRIP_CLICKED',
            arrivedAt: isReached ? nowIso : undefined,
          },
        },
      });
    });

    // Realtime SSE: Notify customer tracking stream & admin
    RealtimeEvents.emitToBooking(bookingId, 'BOOKING_STATUS', {
      bookingId,
      status: targetStatus,
    });

    // Notify customer by AI callbot when driver starts the trip (going en-route to pickup)
    if (!isRevert && !isReached && booking.status !== BookingStatus.DRIVER_EN_ROUTE) {
      triggerExotelVoiceReminder({
        eventType: 'TRIP_STARTED',
        bookingId,
      }).catch(() => {});
    }

    const res = NextResponse.json(
      { success: true, message: `Status updated to ${targetStatus}`, status: targetStatus },
      { status: 200 }
    );
    return setCorsHeaders(res);
  } catch (error: any) {
    console.error('Error in POST /api/driver/trip/en-route:', error);
    const res = NextResponse.json(
      { success: false, message: error.message || 'Failed to update status' },
      { status: 500 }
    );
    return setCorsHeaders(res);
  }
}
