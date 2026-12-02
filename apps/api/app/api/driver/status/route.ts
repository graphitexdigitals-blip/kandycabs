import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@kandy-cabs/db';
import { getDriverSession } from '@/lib/driver-auth';
import { BookingStatus } from '@kandy-cabs/shared';
import { setCorsHeaders, handleOptions } from '@/lib/cors';
import { getExpiringDocuments } from '@/lib/documentExpiry';

export const dynamic = 'force-dynamic';

export async function OPTIONS() {
  return handleOptions();
}

export async function GET(req: NextRequest) {
  try {
    const session = await getDriverSession(req);
    if (!session) {
      const res = NextResponse.json(
        { error: 'Unauthorized', message: 'Driver authentication required' },
        { status: 401 }
      );
      return setCorsHeaders(res);
    }

    const freshDriver = await prisma.driver.findUnique({
      where: { id: session.driverId },
      include: {
        user: true,
        vehicles: { where: { deletedAt: null } },
      },
    });
    const driverRecord = freshDriver || session.driver;
    const userRecord = freshDriver?.user || session.user;

    // Fetch all active and upcoming assigned rides for this driver
    const assignedBookings = await prisma.booking.findMany({
      where: {
        assignedDriverId: session.driverId,
        deletedAt: null,
        status: {
          in: [
            BookingStatus.DRIVER_ACCEPTED,
            BookingStatus.DRIVER_EN_ROUTE,
            BookingStatus.TRIP_STARTED,
          ],
        },
      },
      include: {
        customer: {
          include: {
            user: { select: { fullName: true, phone: true } },
          },
        },
        vehicle: true,
        tripEvents: {
          select: { id: true, type: true, payloadJson: true, createdAt: true },
          orderBy: { createdAt: 'desc' },
        },
      },
      orderBy: { scheduledAt: 'asc' },
    });

    // Filter out unstarted bookings whose scheduled pickup date/time is in the past (Missed Trips - not active upcoming)
    const activeAssignedBookings = assignedBookings.filter((b) => {
      if (b.status === BookingStatus.TRIP_STARTED || b.status === BookingStatus.DRIVER_EN_ROUTE) {
        return true;
      }
      if (!b.scheduledAt) return true;
      const schedTime = new Date(b.scheduledAt).getTime();
      if (isNaN(schedTime)) return true;
      return schedTime >= Date.now();
    });

    const parsedAssignedBookings = activeAssignedBookings.map((b) => {
      const bAny = b as any;
      const createdPayload = (b?.tripEvents?.find((e: any) => e.type === 'BOOKING_CREATED')?.payloadJson as any) || {};
      const vehicleAny = (b?.vehicle || (driverRecord.vehicles && driverRecord.vehicles.length > 0 ? driverRecord.vehicles[0] : null)) as any;
      const vehicleModel = vehicleAny?.model || vehicleAny?.category || null;
      const category = createdPayload.category || createdPayload.fleetId || bAny.category || bAny.fleetId || b?.vehicle?.category || null;
      const fleetName = createdPayload.fleetName || createdPayload.selectedVehicleName || bAny.fleetName || bAny.selectedVehicleName || vehicleModel || null;
      const selectedVehicleName = createdPayload.selectedVehicleName || createdPayload.fleetName || bAny.selectedVehicleName || null;
      const fleetId = createdPayload.fleetId || bAny.fleetId || category || null;

      let assignedVehicle = b.vehicle;
      if (!assignedVehicle && driverRecord.vehicles?.length > 0) {
        if (category) {
          assignedVehicle = driverRecord.vehicles.find((v: any) => String(v.category).toUpperCase() === String(category).toUpperCase()) || driverRecord.vehicles[0];
        } else {
          assignedVehicle = driverRecord.vehicles[0];
        }
      }

      let viaStops: any[] = [];
      if (Array.isArray(createdPayload.viaStops) && createdPayload.viaStops.length > 0) {
        viaStops = createdPayload.viaStops;
      } else if (Array.isArray(createdPayload.stops) && createdPayload.stops.length > 0) {
        viaStops = createdPayload.stops;
      } else {
        const text = String(createdPayload.notes || createdPayload.specialRequirements || '');
        const match = text.match(/(?:Intermediate Stops|Via Stops(?:\s*\(\d+\))?|Via)\s*:\s*([^|;\n]+)/i);
        if (match && match[1]) {
          const rawSegment = match[1].trim();
          const parts = rawSegment.includes('➔')
            ? rawSegment.split('➔')
            : rawSegment.includes('->')
            ? rawSegment.split('->')
            : rawSegment.split(',');
          viaStops = parts.map((p) => ({ label: p.trim() })).filter((s) => s.label);
        }
      }

      const payLaterEvent = b?.tripEvents?.find(
        (e: any) => e.type === 'CUSTOMER_PAY_LATER' || e.type === 'CUSTOMER_PAY_LATER_REVERTED'
      );
      const isPayLater = payLaterEvent ? payLaterEvent.type === 'CUSTOMER_PAY_LATER' : false;

      return {
        ...b,
        vehicle: assignedVehicle,
        fleetName: fleetName || vehicleModel,
        selectedVehicleName: selectedVehicleName || fleetName || null,
        fleetId: fleetId || (assignedVehicle?.category ? assignedVehicle.category : null),
        category: category || (assignedVehicle?.category ? assignedVehicle.category : null),
        vehicleName: fleetName || selectedVehicleName || vehicleModel,
        isPayLater,
        customerPaysLater: isPayLater,
        viaStops,
        stops: viaStops,
        notes: createdPayload.notes || bAny.notes || null,
        specialRequirements: createdPayload.specialRequirements || bAny.specialRequirements || null,
        passengers: createdPayload.passengers ?? bAny.passengers ?? null,
        passengerCount: createdPayload.passengers ?? bAny.passengers ?? null,
        luggage: createdPayload.luggage ?? bAny.luggage ?? null,
        luggageDetails: createdPayload.luggage ?? bAny.luggage ?? null,
        hasCarrier: Boolean(createdPayload.hasCarrier || createdPayload.requestCarrier || bAny.hasCarrier || bAny.requestCarrier),
        requestCarrier: Boolean(createdPayload.hasCarrier || createdPayload.requestCarrier || bAny.hasCarrier || bAny.requestCarrier),
        hasPet: Boolean(createdPayload.hasPet || createdPayload.isPetFriendly || bAny.hasPet || bAny.isPetFriendly),
        isPetFriendly: Boolean(createdPayload.hasPet || createdPayload.isPetFriendly || bAny.hasPet || bAny.isPetFriendly),
        petType: createdPayload.petType || bAny.petType || null,
        flightNumber: createdPayload.flightNumber || bAny.flightNumber || null,
        scheduledAt: b.scheduledAt || createdPayload.scheduledAt,
      };
    });

    // Safe scheduled date parser to handle 2-digit years or corrupt years gracefully
    const parseSafeScheduledDate = (rawDate: any): Date | null => {
      if (!rawDate) return null;
      const d = new Date(rawDate);
      if (isNaN(d.getTime())) return null;
      if (d.getFullYear() < 100) {
        d.setFullYear(2000 + d.getFullYear());
      }
      return d;
    };

    // Determine primary active booking:
    // 1. Prioritize live trip in progress (TRIP_STARTED / DRIVER_EN_ROUTE)
    const liveTrip = parsedAssignedBookings.find(
      (b) => b.status === BookingStatus.TRIP_STARTED || b.status === BookingStatus.DRIVER_EN_ROUTE
    );

    // 2. Prioritize trip with vehicle inspection completed or odometer entered
    const inPrepTrip = !liveTrip
      ? parsedAssignedBookings.find(
          (b) =>
            b.startingOdometer != null ||
            (Array.isArray(b.vehicleInspectionPhotos) &&
              b.vehicleInspectionPhotos.filter((p: string) => p && !p.includes('placehold.co') && p.trim().length > 0).length >= 4)
        )
      : null;

    // 3. Fallback to the first assigned booking
    const activeBooking = liveTrip || inPrepTrip || parsedAssignedBookings[0] || null;
    const upcomingBookings = activeBooking
      ? parsedAssignedBookings.filter((b) => b.id !== activeBooking.id)
      : [];

    let activeBookingWithOtp: any = activeBooking;
    if (activeBooking) {
      const otpEvent = await prisma.tripEvent.findFirst({
        where: {
          bookingId: activeBooking.id,
          type: 'OTP_VERIFIED',
        },
        orderBy: { createdAt: 'desc' },
      });
      if (otpEvent) {
        const payload: any = otpEvent.payloadJson || {};
        activeBookingWithOtp = {
          ...activeBooking,
          isOtpVerified: true,
          verifiedPickupOtp: payload.otp || activeBooking.pickupOtp || '',
        };
      }

      const destEvent = await prisma.tripEvent.findFirst({
        where: {
          bookingId: activeBooking.id,
          type: { in: ['DRIVER_ARRIVED_AT_DESTINATION', 'DESTINATION_REACHED'] },
        },
        orderBy: { createdAt: 'desc' },
      });
      if (destEvent) {
        activeBookingWithOtp = {
          ...activeBookingWithOtp,
          isDestinationReached: true,
        };
      }

      const waitingEvent = await prisma.tripEvent.findFirst({
        where: {
          bookingId: activeBooking.id,
          type: 'WAITING_RECORDED',
        },
        orderBy: { createdAt: 'desc' },
      });
      if (waitingEvent) {
        const payload: any = waitingEvent.payloadJson || {};
        activeBookingWithOtp = {
          ...activeBookingWithOtp,
          waitingState: {
            isWaitingActive: Boolean(payload.isWaitingActive),
            isWaitingPaused: Boolean(payload.isWaitingPaused),
            totalAccumulatedSeconds: Number(payload.totalAccumulatedSeconds || payload.durationSeconds || 0),
            sessions: Array.isArray(payload.sessions) ? payload.sessions : [],
            startedAt: payload.startedAt || null,
            stoppedAt: payload.stoppedAt || null,
            currentSessionStartTime: payload.currentSessionStartTime || payload.startedAt || null,
          },
        };
      }
    }

    let docDates: Record<string, any> = {};
    if (driverRecord.adminNotes) {
      const datesMatch = driverRecord.adminNotes.match(/\[DocDates:\s*(\{.*?\})\]/);
      if (datesMatch && datesMatch[1]) {
        try {
          docDates = JSON.parse(datesMatch[1]);
        } catch {}
      }
      if (!docDates || Object.keys(docDates).length === 0) {
        const extraMatch = driverRecord.adminNotes.match(/\[ExtraDocs:\s*(\{.*?\})\]/);
        if (extraMatch && extraMatch[1]) {
          try {
            const extra = JSON.parse(extraMatch[1]);
            if (extra.docDates) docDates = extra.docDates;
          } catch {}
        }
      }
    }
    const expiringDocuments = getExpiringDocuments(docDates, 5);

    let rejectionReason: string | null = null;
    if (driverRecord.adminNotes) {
      const rejMatch = driverRecord.adminNotes.match(/\[RejectionReason:\s*([^\]]+)\]/);
      if (rejMatch && rejMatch[1]) {
        rejectionReason = rejMatch[1].replace(/\[.*?\]/g, '').trim();
      } else if (driverRecord.verificationStatus === 'REJECTED') {
        const cleanNotes = driverRecord.adminNotes.replace(/\[.*?\]/g, '').trim();
        if (cleanNotes) rejectionReason = cleanNotes;
      }
    }

    let vehiclesList: any[] = [];
    if (driverRecord.adminNotes && driverRecord.adminNotes.includes('[MultiVehicles:')) {
      const match = driverRecord.adminNotes.match(/\[MultiVehicles:\s*([\s\S]*?)\]/);
      if (match && match[1]) {
        try {
          vehiclesList = JSON.parse(match[1]);
        } catch (_) {}
      }
    }
    if (!vehiclesList.length && driverRecord.vehicles?.length) {
      vehiclesList = driverRecord.vehicles.map((v: any) => ({
        id: v.id,
        plateNumber: v.plateNumber,
        category: v.category,
        carModel: v.model || v.category || 'Sedan',
        fuelType: v.fuelType || 'DIESEL',
        carriageCapacity: 'No',
        rcDocUrl: driverRecord.rcDocUrl || null,
        insuranceDocUrl: driverRecord.insuranceDocUrl || null,
      }));
    }

    // Helper: auto-release if pickup time is within 5 hours of pickup (or pickup time has arrived)
    const isBookingPhoneReleased = (b: any): boolean => {
      if (!b) return false;
      // 1. Explicit admin release
      if (Boolean(b.customerPhoneReleased)) return true;
      // 2. Driver is already en-route / at pickup / active on trip
      if (['DRIVER_EN_ROUTE', 'TRIP_STARTED', 'ON_TRIP', 'COMPLETED'].includes(b.status)) return true;
      // 3. Auto-release if pickup time is within 5 hours of pickup
      if (!b.scheduledAt) return false;
      const schedDate = parseSafeScheduledDate(b.scheduledAt);
      if (!schedDate || isNaN(schedDate.getTime())) return false;
      const now = new Date();
      const diffHours = (schedDate.getTime() - now.getTime()) / (1000 * 60 * 60);
      return diffHours <= 5 && diffHours >= -4;
    };

    // Mask customer phone number if phone is not released yet by admin or auto-released within 5 hours on pickup day
    const maskBookingForDriver = (b: any) => {
      if (!b) return null;
      const isPhoneReleased = isBookingPhoneReleased(b);
      const isPayLater =
        b.tripEvents?.some((e: any) => e.type === 'CUSTOMER_PAY_LATER') ||
        Boolean(b.customerPaysLater) ||
        false;

      if (isPhoneReleased) {
        return {
          ...b,
          isPayLater,
          customerPaysLater: isPayLater,
          customerPhoneReleased: true,
        };
      }

      return {
        ...b,
        isPayLater,
        customerPaysLater: isPayLater,
        customerPhoneReleased: false,
        customer: b.customer
          ? {
              ...b.customer,
              user: b.customer.user
                ? {
                    ...b.customer.user,
                    phone: null,
                  }
                : null,
            }
          : null,
      };
    };

    const response = NextResponse.json(
      {
        success: true,
        driver: {
          id: driverRecord.id,
          fullName: userRecord.fullName,
          phone: userRecord.phone,
          licenseNumber: driverRecord.licenseNumber,
          profilePhotoUrl: driverRecord.profilePhotoUrl,
          licenseDocUrl: driverRecord.licenseDocUrl,
          rcDocUrl: driverRecord.rcDocUrl,
          insuranceDocUrl: driverRecord.insuranceDocUrl,
          verificationStatus: driverRecord.verificationStatus || 'PENDING',
          rejectionReason,
          adminNotes: driverRecord.adminNotes || null,
          onlineStatus: driverRecord.onlineStatus,
          payoutMethod: driverRecord.payoutMethod,
          bankAccountHolderName: driverRecord.bankAccountHolderName,
          bankAccountNumber: driverRecord.bankAccountNumber,
          bankIfsc: driverRecord.bankIfsc,
          bankName: driverRecord.bankName,
          payoutUpiId: driverRecord.payoutUpiId,
          payoutPhone: driverRecord.payoutPhone,
          payoutEmail: driverRecord.payoutEmail,
          payoutStatus: driverRecord.payoutStatus,
          currentLat: driverRecord.currentLat,
          currentLng: driverRecord.currentLng,
          lastPingAt: driverRecord.lastPingAt,
          vehicle: driverRecord.vehicles[0] || null,
          vehicles: vehiclesList,
          docDates,
          expiringDocuments,
        },
        activeBooking: maskBookingForDriver(activeBookingWithOtp),
        upcomingBookings: (upcomingBookings || []).map(maskBookingForDriver),
      },
      { status: 200 }
    );
    return setCorsHeaders(response);
  } catch (error: any) {
    console.error('Error in GET /api/driver/status:', error);
    const res = NextResponse.json(
      { success: false, message: error.message || 'Failed to fetch driver status' },
      { status: 500 }
    );
    return setCorsHeaders(res);
  }
}
