import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@kandy-cabs/db';
import { getDriverSession, isDriverSessionTerminated } from '@/lib/driver-auth';
import { BookingStatus } from '@kandy-cabs/shared';
import { setCorsHeaders, handleOptions } from '@/lib/cors';
import { getExpiringDocuments } from '@/lib/documentExpiry';
import { parseSafeScheduledDate, isBookingPhoneReleased } from '@/lib/phoneRelease';
import { resolveStoredAssetUrl } from '@/lib/supabase-storage';
import { resolveLocalPackageHours, resolveLocalPricingRates } from '@/lib/local-rental';

export const dynamic = 'force-dynamic';

export async function OPTIONS() {
  return handleOptions();
}

export async function GET(req: NextRequest) {
  try {
    const session = await getDriverSession(req);
    if (!session) {
      const terminated = isDriverSessionTerminated(req);
      const res = NextResponse.json(
        terminated
          ? {
              error: 'SESSION_TERMINATED',
              code: 'SESSION_TERMINATED',
              message:
                'You have been logged out because this driver account was logged into another device. Please log in again with OTP.',
            }
          : { error: 'Unauthorized', message: 'Driver authentication required' },
        { status: 401 }
      );
      return setCorsHeaders(res);
    }

    const [freshDriver, assignedBookings] = await Promise.all([
      prisma.driver.findUnique({
        where: { id: session.driverId },
        include: {
          user: true,
          vehicles: { where: { deletedAt: null } },
        },
      }),
      // Fetch all active and upcoming assigned rides for this driver
      prisma.booking.findMany({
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
      }),
    ]);
    const driverRecord = freshDriver || session.driver;
    const userRecord = freshDriver?.user || session.user;

    // Keep all assigned bookings (including trips whose scheduled pickup time has already passed)
    const activeAssignedBookings = assignedBookings;

    const parsedAssignedBookings = await Promise.all(activeAssignedBookings.map(async (b) => {
      const bAny = b as any;
      const createdPayload = (b?.tripEvents?.find((e: any) => e.type === 'BOOKING_CREATED')?.payloadJson as any) || {};
      const vehicleAny = (b?.vehicle || (driverRecord.vehicles && driverRecord.vehicles.length > 0 ? driverRecord.vehicles[0] : null)) as any;
      const vehicleModel = vehicleAny?.model || vehicleAny?.category || null;
      const category = createdPayload.category || createdPayload.fleetId || bAny.category || bAny.fleetId || b?.vehicle?.category || null;
      const fleetName = createdPayload.fleetName || createdPayload.selectedVehicleName || bAny.fleetName || bAny.selectedVehicleName || vehicleModel || null;
      const selectedVehicleName = createdPayload.selectedVehicleName || createdPayload.fleetName || bAny.selectedVehicleName || null;
      const fleetId = createdPayload.fleetId || bAny.fleetId || category || null;

      let extraHourRate: number | undefined;
      let packageHours: number | undefined;
      if (String(b?.tripType || '').toUpperCase() === 'LOCAL') {
        packageHours = resolveLocalPackageHours(b);
        const rates = await resolveLocalPricingRates(b, packageHours, 15);
        extraHourRate = rates.extraHourRate;
      }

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
        ...(packageHours ? { packageHours } : {}),
        ...(extraHourRate ? { extraHourRate } : {}),
      };
    }));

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
      const events = Array.isArray(activeBooking.tripEvents) ? activeBooking.tripEvents : [];

      const otpEvent = events.find((e: any) => e.type === 'OTP_VERIFIED');
      if (otpEvent) {
        const payload: any = otpEvent.payloadJson || {};
        activeBookingWithOtp = {
          ...activeBookingWithOtp,
          isOtpVerified: true,
          verifiedPickupOtp: payload.otp || activeBooking.pickupOtp || '',
        };
      }

      const destEvent = events.find(
        (e: any) => e.type === 'DRIVER_ARRIVED_AT_DESTINATION' || e.type === 'DESTINATION_REACHED'
      );
      if (destEvent) {
        activeBookingWithOtp = {
          ...activeBookingWithOtp,
          isDestinationReached: true,
        };
      }

      const waitingEvent = events.find((e: any) => e.type === 'WAITING_RECORDED');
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

    // Mask customer phone number if phone is not released yet by admin or auto-released within 5 hours on pickup day
    const maskBookingForDriver = (b: any) => {
      if (!b) return null;
      const isPhoneReleased = isBookingPhoneReleased(b);
      const isPayLater =
        b.tripEvents?.some((e: any) => e.type === 'CUSTOMER_PAY_LATER') ||
        Boolean(b.customerPaysLater) ||
        false;

      const createdEv = b.tripEvents?.find((e: any) => e.type === 'BOOKING_CREATED');
      const createdPayload =
        createdEv?.payloadJson && typeof createdEv.payloadJson === 'string'
          ? (() => { try { return JSON.parse(createdEv.payloadJson); } catch { return {}; } })()
          : (createdEv?.payloadJson as any) || {};
      const effectivePassengerPhone =
        (createdPayload.passengerPhone ? String(createdPayload.passengerPhone).trim() : '') ||
        b.customer?.user?.phone ||
        null;
      const effectivePassengerName =
        (createdPayload.passengerName ? String(createdPayload.passengerName).trim() : '') ||
        b.customer?.user?.fullName ||
        null;

      return {
        ...b,
        isPayLater,
        customerPaysLater: isPayLater,
        customerPhoneReleased: isPhoneReleased,
        customer: b.customer
          ? {
              ...b.customer,
              user: b.customer.user
                ? {
                    ...b.customer.user,
                    fullName: effectivePassengerName || b.customer.user.fullName,
                    phone: isPhoneReleased ? effectivePassengerPhone : null,
                  }
                : null,
            }
          : null,
      };
    };

    const [signedProfilePhotoUrl, signedLicenseDocUrl, signedRcDocUrl, signedInsuranceDocUrl] = await Promise.all([
      resolveStoredAssetUrl(driverRecord.profilePhotoUrl),
      resolveStoredAssetUrl(driverRecord.licenseDocUrl),
      resolveStoredAssetUrl(driverRecord.rcDocUrl),
      resolveStoredAssetUrl(driverRecord.insuranceDocUrl),
    ]);

    const response = NextResponse.json(
      {
        success: true,
        driver: {
          id: driverRecord.id,
          fullName: userRecord.fullName,
          phone: userRecord.phone,
          licenseNumber: driverRecord.licenseNumber,
          profilePhotoUrl: signedProfilePhotoUrl,
          licenseDocUrl: signedLicenseDocUrl,
          rcDocUrl: signedRcDocUrl,
          insuranceDocUrl: signedInsuranceDocUrl,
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
