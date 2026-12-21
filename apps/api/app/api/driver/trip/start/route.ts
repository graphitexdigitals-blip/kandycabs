import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@kandy-cabs/db';
import { getDriverSession } from '@/lib/driver-auth';
import { BookingStatus, verifyOtp, DriverVerificationStatus } from '@kandy-cabs/shared';
import { setCorsHeaders, handleOptions } from '@/lib/cors';
import { RealtimeEvents } from '@/lib/realtime-events';
import { uploadTripPhoto, uploadInspectionPhotos } from '@/lib/supabase-storage';
import { triggerExotelVoiceReminder } from '@/lib/exotel-voice';
import { notifyCustomer } from '@/lib/push-notifications';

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
          message: 'Your account is pending admin verification. You cannot start trips until approved by Admin.',
        },
        { status: 403 }
      );
      return setCorsHeaders(res);
    }

    if (!session.driver.onlineStatus) {
      const res = NextResponse.json(
        {
          success: false,
          message: 'Driver is currently offline. Please switch to Online mode to start the trip.',
        },
        { status: 400 }
      );
      return setCorsHeaders(res);
    }

    const body = await req.json();
    const {
      bookingId,
      pickupOtp,
      startingOdometer,
      startingOdometerImagePath,
      driverSelfie,
      vehicleInspectionPhotos = [],
      actualPickupLat,
      actualPickupLng,
      actualPickupAddress,
    } = body;

    if (!bookingId || !pickupOtp) {
      const res = NextResponse.json(
        { success: false, message: 'Booking ID and Pickup OTP are required' },
        { status: 400 }
      );
      return setCorsHeaders(res);
    }

    const booking = await prisma.booking.findFirst({
      where: {
        id: bookingId,
        assignedDriverId: session.driverId,
      },
    });

    if (!booking) {
      const res = NextResponse.json(
        { success: false, message: 'Booking not found or not assigned to you' },
        { status: 404 }
      );
      return setCorsHeaders(res);
    }

    // Resolve starting odometer: support 0/000000 and fallback to database if already captured on odometer screen
    const parsedReqOdo = startingOdometer !== undefined && startingOdometer !== null && String(startingOdometer).trim() !== ''
      ? parseFloat(String(startingOdometer))
      : NaN;
    const resolvedStartingOdo = !isNaN(parsedReqOdo) && parsedReqOdo >= 0
      ? parsedReqOdo
      : (booking.startingOdometer !== null && booking.startingOdometer !== undefined ? Number(booking.startingOdometer) : NaN);

    const effectiveOdometerImagePath = startingOdometerImagePath || booking.startingOdometerImagePath;

    if (isNaN(resolvedStartingOdo) || resolvedStartingOdo < 0 || !effectiveOdometerImagePath) {
      const res = NextResponse.json(
        { success: false, message: 'Starting odometer reading and photo evidence are mandatory to start trip' },
        { status: 400 }
      );
      return setCorsHeaders(res);
    }

    const now = new Date();
    const resolvedPickupLat = typeof actualPickupLat === 'number' ? actualPickupLat : null;
    const resolvedPickupLng = typeof actualPickupLng === 'number' ? actualPickupLng : null;
    const resolvedPickupAddress = actualPickupAddress ? String(actualPickupAddress).trim() : null;

    // Upload starting odometer photo & inspection photos to Supabase Storage (offloads Base64 from PostgreSQL)
    let storedOdometerPath: string | null = null;
    if (startingOdometerImagePath) {
      storedOdometerPath = await uploadTripPhoto({
        bookingId,
        category: 'start',
        imageBase64OrUri: startingOdometerImagePath,
        customName: 'starting_odometer',
      });
    }

    let storedDriverSelfie: string | null = null;
    if (driverSelfie && typeof driverSelfie === 'string' && !driverSelfie.startsWith('demo_')) {
      storedDriverSelfie = await uploadTripPhoto({
        bookingId,
        category: 'start',
        imageBase64OrUri: driverSelfie,
        customName: 'driver_selfie',
      });
    }

    let storedInspectionPhotos: string[] = [];
    if (Array.isArray(vehicleInspectionPhotos) && vehicleInspectionPhotos.length > 0) {
      const cleanedInputs = vehicleInspectionPhotos.filter(
        (p: any) => typeof p === 'string' && p.trim().length > 0 && !p.startsWith('demo_')
      );
      if (cleanedInputs.length > 0) {
        storedInspectionPhotos = await uploadInspectionPhotos(bookingId, cleanedInputs);
      }
    }
    // Preserve already-uploaded real DB inspection photos if client didn't send real ones
    if (storedInspectionPhotos.length === 0 && Array.isArray(booking.vehicleInspectionPhotos) && booking.vehicleInspectionPhotos.length > 0) {
      storedInspectionPhotos = booking.vehicleInspectionPhotos.filter(
        (p: any) => typeof p === 'string' && p.trim().length > 0 && !p.startsWith('demo_')
      );
    }
    // Only prepend storedDriverSelfie when the array has 3 vehicle angles (missing selfie at index 0)
    if (storedDriverSelfie && storedInspectionPhotos.length === 3 && !storedInspectionPhotos.includes(storedDriverSelfie)) {
      storedInspectionPhotos.unshift(storedDriverSelfie);
    }
    // Cap at 4 verification photos: [Selfie, Front, Front Door, Back Door]
    if (storedInspectionPhotos.length > 4) {
      storedInspectionPhotos = storedInspectionPhotos.slice(0, 4);
    }

    // If trip was already authorized/started by Admin override
    if (booking.status === BookingStatus.TRIP_STARTED) {
      const updateData: any = {};
      if (startingOdometer) {
        updateData.startingOdometer = parseFloat(String(startingOdometer));
        updateData.startingOdometerImagePath = storedOdometerPath || null;
      }
      if (storedInspectionPhotos.length > 0) {
        updateData.vehicleInspectionPhotos = storedInspectionPhotos;
      }
      if (resolvedPickupLat != null) {
        updateData.actualPickupLat = resolvedPickupLat;
      }
      if (resolvedPickupLng != null) {
        updateData.actualPickupLng = resolvedPickupLng;
      }
      if (resolvedPickupAddress) {
        updateData.actualPickupAddress = resolvedPickupAddress;
      }
      if (!booking.actualStartedAt) {
        updateData.actualStartedAt = now;
      }
      if (Object.keys(updateData).length > 0) {
        await prisma.booking.update({
          where: { id: bookingId },
          data: updateData,
        });
      }
      if (!booking.actualStartedAt) {
        triggerExotelVoiceReminder({
          eventType: 'TRIP_STARTED',
          bookingId,
        }).catch(() => {});
      }
      const res = NextResponse.json(
        {
          success: true,
          message: 'Trip authorized by admin. Proceeding to active trip.',
          booking,
        },
        { status: 200 }
      );
      return setCorsHeaders(res);
    }

    // Verify OTP (or check if already verified earlier)
    const hasOtpVerifiedEvent = await prisma.tripEvent.findFirst({
      where: {
        bookingId,
        type: 'OTP_VERIFIED',
      },
    });
    const isOtpValid = Boolean(hasOtpVerifiedEvent) || verifyOtp(pickupOtp.trim(), booking.pickupOtp || '');
    if (!isOtpValid) {
      const res = NextResponse.json(
        { success: false, message: 'Incorrect 4-digit pickup OTP. Please verify with customer or request admin override.' },
        { status: 400 }
      );
      return setCorsHeaders(res);
    }

    // Atomic Transaction: update status, record odometer, record verified driver pickup point, clear Flow B customer location
    const updated = await prisma.$transaction(
      async (tx) => {
        const updatedBooking = await tx.booking.update({
          where: { id: bookingId },
          data: {
            status: BookingStatus.TRIP_STARTED,
            startingOdometer: !isNaN(resolvedStartingOdo) ? resolvedStartingOdo : (booking.startingOdometer ?? null),
            startingOdometerImagePath: storedOdometerPath || effectiveOdometerImagePath || null,
            vehicleInspectionPhotos: storedInspectionPhotos,
            actualPickupAddress: resolvedPickupAddress || booking.pickupAddress,
            actualPickupLat: resolvedPickupLat ?? booking.pickupLat,
            actualPickupLng: resolvedPickupLng ?? booking.pickupLng,
            actualStartedAt: now,
            // Clear Flow B customer pickup coordinates on trip start
            customerCurrentLat: null,
            customerCurrentLng: null,
            customerLocationSharingEnabled: false,
          },
        });

        await tx.tripEvent.create({
          data: {
            bookingId,
            type: 'TRIP_STARTED',
            payloadJson: {
              driverId: session.driverId,
              startingOdometer,
              hasImage: !!storedOdometerPath,
              vehicleInspectionPhotosCount: storedInspectionPhotos.length,
              actualPickupAddress: resolvedPickupAddress || booking.pickupAddress,
              actualPickupLat: resolvedPickupLat ?? booking.pickupLat,
              actualPickupLng: resolvedPickupLng ?? booking.pickupLng,
              timestamp: now.toISOString(),
            },
          },
        });

        await tx.auditLog.create({
          data: {
            actorUserId: session.userId,
            action: 'DRIVER_START_TRIP',
            entityType: 'Booking',
            entityId: bookingId,
            reason: `Driver started trip with verified OTP at [${resolvedPickupAddress || 'driver GPS location'}], starting odometer ${startingOdometer || 'N/A'}, and ${storedInspectionPhotos.length} inspection photos stored`,
          },
        });

        return updatedBooking;
      },
      {
        maxWait: 5000,
        timeout: 15000,
      }
    );

    // Realtime SSE: Notify customer, admin and driver
    RealtimeEvents.emitToBooking(bookingId, 'BOOKING_STATUS', {
      bookingId,
      status: BookingStatus.TRIP_STARTED,
      startingOdometer,
      actualPickupAddress: updated.actualPickupAddress,
      actualPickupLat: updated.actualPickupLat,
      actualPickupLng: updated.actualPickupLng,
      actualStartedAt: updated.actualStartedAt,
    });

    triggerExotelVoiceReminder({
      eventType: 'TRIP_STARTED',
      bookingId,
    }).catch(() => {});

    notifyCustomer({
      customerId: booking.customerId,
      title: 'Your Ride Has Started',
      body: `Trip ${booking.humanReadableRef || ''} is now underway. Have a safe journey with Kandy Cabs!`,
      category: 'TRIP_STARTED',
      data: { bookingId, bookingRef: booking.humanReadableRef || '' },
    }).catch(() => {});

    const res = NextResponse.json(
      {
        success: true,
        message: 'Trip started successfully!',
        booking: updated,
      },
      { status: 200 }
    );
    return setCorsHeaders(res);
  } catch (error: any) {
    console.error('Error in POST /api/driver/trip/start:', error);
    const res = NextResponse.json(
      { success: false, message: error.message || 'Failed to start trip' },
      { status: 500 }
    );
    return setCorsHeaders(res);
  }
}
