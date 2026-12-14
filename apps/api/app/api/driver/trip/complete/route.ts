import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@kandy-cabs/db';
import { getDriverSession } from '@/lib/driver-auth';
import { BookingStatus, PaymentStatus, PaymentType } from '@kandy-cabs/shared';
import { setCorsHeaders, handleOptions } from '@/lib/cors';
import { RealtimeEvents } from '@/lib/realtime-events';
import { uploadTripPhoto } from '@/lib/supabase-storage';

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

    const body = await req.json();
    const {
      bookingId,
      finalOdometer,
      finalOdometerImagePath,
      tollAmount = 0,
      nhTollAmount = 0,
      expresswayTollAmount = 0,
      niceRoadTollAmount = 0,
      specialPermitAmount = 0,
      statePermitAmount = 0,
      airportFeeAmount = 0,
      parkingAmount = 0,
      chargingAmount = 0,
      foodAmount = 0,
      generalAmount = 0,
      addedExpenses = [],
      paymentMethod = 'CASH', // CASH or UPI_QR
      actualDropLat,
      actualDropLng,
      actualDropAddress,
      waitingMinutes,
      waitingDurationSeconds,
      waitingSessions,
    } = body;

    if (!bookingId || finalOdometer === undefined || !finalOdometerImagePath) {
      const res = NextResponse.json(
        { success: false, message: 'Final odometer reading and photo evidence are mandatory to complete trip' },
        { status: 400 }
      );
      return setCorsHeaders(res);
    }

    const booking = await prisma.booking.findFirst({
      where: {
        id: bookingId,
        assignedDriverId: session.driverId,
      },
      include: {
        vehicle: {
          select: { category: true },
        },
        tripEvents: {
          select: { id: true, type: true, payloadJson: true, createdAt: true },
        },
      },
    });

    if (!booking) {
      const res = NextResponse.json(
        { success: false, message: 'Booking not found or not assigned to you' },
        { status: 404 }
      );
      return setCorsHeaders(res);
    }

    const startOdo = Number(booking.startingOdometer || 0);
    const endOdo = parseFloat(String(finalOdometer));
    const now = new Date();

    const resolvedDropLat = typeof actualDropLat === 'number' ? actualDropLat : null;
    const resolvedDropLng = typeof actualDropLng === 'number' ? actualDropLng : null;
    const resolvedDropAddress = actualDropAddress ? String(actualDropAddress).trim() : null;

    // Upload final odometer photo to Supabase Storage (offloads Base64 from PostgreSQL)
    let storedFinalOdometerPath: string | null = null;
    if (finalOdometerImagePath) {
      storedFinalOdometerPath = await uploadTripPhoto({
        bookingId,
        category: 'complete',
        imageBase64OrUri: finalOdometerImagePath,
        customName: 'final_odometer',
      });
    }

    // Calculate actual distance from start/end odometer readings
    const actualDistanceKm = Math.max(0, Math.round((endOdo - startOdo) * 10) / 10);
    const bookedDistanceKm = Number(booking.distanceKm || 0);
    const baseBookedFare = Number(booking.estimatedFare || 0);

    // Determine extra KM rate & Local Rental extra hour rate from PricingRule when available
    const isLocalTrip = String(booking.tripType || '').toUpperCase() === 'LOCAL';
    let packageHours = 0;
    let elapsedMinutes = 0;
    let extraHours = 0;
    let extraHourRate = 0;
    let extraHourCharge = 0;

    // Proportional unit rate fallback (e.g. ₹2,565 / 171 km = ₹15/km) or fallback to 15
    const unitRate = bookedDistanceKm > 0 ? (baseBookedFare / bookedDistanceKm) : 15;
    let extraKmRate = Math.round(unitRate) || 15;

    if (isLocalTrip) {
      // Infer booked package hours from dropAddress/tripEvents or bookedDistanceKm
      const metaEvt = booking.tripEvents?.find((e: any) => e.type === 'BOOKING_METADATA');
      const metaPayload = (metaEvt?.payloadJson as any) || {};
      const addrNotes = `${booking.dropAddress || ''} ${metaPayload?.notes || metaPayload?.localPackage || ''}`;
      const hrMatch = addrNotes.match(/\b(4|8|12)\s*(?:hr|hrs|hour|hours|_)/i);
      packageHours = hrMatch
        ? parseInt(hrMatch[1], 10)
        : bookedDistanceKm > 0 && bookedDistanceKm <= 45
        ? 4
        : bookedDistanceKm > 0 && bookedDistanceKm <= 90
        ? 8
        : 12;

      const vehicleCategory = booking.vehicle?.category || metaPayload?.vehicleCategory || undefined;
      const localRule = vehicleCategory
        ? await prisma.pricingRule
            .findFirst({
              where: {
                category: vehicleCategory as any,
                tripType: booking.tripType,
              },
            })
            .catch(() => null)
        : null;

      extraHourRate =
        localRule?.extraHourRate !== null && localRule?.extraHourRate !== undefined
          ? Number(localRule.extraHourRate)
          : 200;

      const ruleExtraKm =
        packageHours <= 4
          ? localRule?.localPackage4hrExtraKmRate ?? localRule?.extraKmRate
          : packageHours <= 8
          ? localRule?.localPackage8hrExtraKmRate ?? localRule?.extraKmRate
          : localRule?.localPackage12hrExtraKmRate ?? localRule?.extraKmRate;
      if (ruleExtraKm !== null && ruleExtraKm !== undefined && Number(ruleExtraKm) > 0) {
        extraKmRate = Number(ruleExtraKm);
      }

      const startedEvt = booking.tripEvents?.find((e: any) => e.type === 'TRIP_STARTED');
      const startedAt = booking.actualStartedAt
        ? new Date(booking.actualStartedAt)
        : startedEvt?.createdAt
        ? new Date(startedEvt.createdAt)
        : booking.scheduledAt
        ? new Date(booking.scheduledAt)
        : now;
      elapsedMinutes = Math.max(0, Math.round((now.getTime() - startedAt.getTime()) / 60000));
      const extraMinutes = Math.max(0, elapsedMinutes - packageHours * 60);
      // 15-minute grace period before charging an extra hour
      extraHours = extraMinutes > 15 ? Math.ceil(extraMinutes / 60) : 0;
      extraHourCharge = Math.round(extraHours * extraHourRate);
    }

    let extraKm = 0;
    let extraKmCharge = 0;
    let finalTripFare = baseBookedFare;

    if (isLocalTrip && extraHours > 0) {
      // Local Rental rule: once package duration (+15 min grace) is exceeded,
      // bill Extra Hour Rate ONLY (do not stack Extra KM Rate).
      extraKm = 0;
      extraKmCharge = 0;
      finalTripFare = baseBookedFare + extraHourCharge;
    } else if (bookedDistanceKm > 0 && actualDistanceKm > bookedDistanceKm) {
      // Minimum guaranteed distance rule (or Local Rental within package time):
      // If actualDistanceKm > bookedDistanceKm, calculate extra km charge.
      extraKm = Math.round((actualDistanceKm - bookedDistanceKm) * 10) / 10;
      extraKmCharge = Math.round(extraKm * extraKmRate);
      finalTripFare = baseBookedFare + extraKmCharge;
    }

    const isAdvancePaid = booking.advancePaymentStatus === PaymentStatus.PAID;
    const advancePaid = isAdvancePaid ? Number(booking.advanceAmount || 0) : 0;
    const baseBalance = Math.max(0, Math.round(finalTripFare - advancePaid));

    const parsedNhToll = Math.max(0, parseFloat(String(nhTollAmount)) || 0);
    const parsedExpresswayToll = Math.max(0, parseFloat(String(expresswayTollAmount || niceRoadTollAmount)) || 0);
    const parsedSpecialPermit = Math.max(0, parseFloat(String(specialPermitAmount)) || 0);
    const parsedStatePermit = Math.max(0, parseFloat(String(statePermitAmount)) || 0);
    const parsedAirportFee = Math.max(0, parseFloat(String(airportFeeAmount)) || 0);
    const parsedParking = Math.max(0, parseFloat(String(parkingAmount)) || 0);
    const parsedCharging = Math.max(0, parseFloat(String(chargingAmount)) || 0);
    const parsedFood = Math.max(0, parseFloat(String(foodAmount)) || 0);
    const parsedGeneral = Math.max(0, parseFloat(String(generalAmount)) || 0);

    const calculatedToll =
      parsedNhToll +
      parsedExpresswayToll +
      parsedSpecialPermit +
      parsedStatePermit +
      parsedAirportFee;
    const parsedToll = calculatedToll > 0 ? calculatedToll : Math.max(0, parseFloat(String(tollAmount)) || 0);
    const totalExtraCharges = parsedToll + parsedParking + parsedCharging + parsedFood + parsedGeneral;

    const isPayLater =
      paymentMethod === 'PAY_LATER' ||
      booking.tripEvents?.some((e: any) => e.type === 'CUSTOMER_PAY_LATER') ||
      false;

    const totalBalanceCollected = baseBalance + totalExtraCharges;

    // Proportional driver payout update for extra km & extra hours
    const originalDriverPayee = Number(booking.driverPayeeAmount || Math.round(baseBookedFare * 0.77));
    const driverExtraShare = Math.round((extraKmCharge + extraHourCharge) * 0.77);
    const updatedDriverPayee = originalDriverPayee + driverExtraShare;

    // Atomic Transaction: complete trip, record odometer reconciliation, tolls/parking, actual drop location and balance Payment
    const updated = await prisma.$transaction(
      async (tx) => {
        // 1. Update Booking
        const completedBooking = await tx.booking.update({
          where: { id: bookingId },
          data: {
            status: BookingStatus.TRIP_COMPLETED,
            finalOdometer: endOdo,
            finalOdometerImagePath: storedFinalOdometerPath || null,
            actualDistanceKm,
            estimatedFare: finalTripFare,
            balanceAmount: baseBalance,
            driverPayeeAmount: updatedDriverPayee,
            tollAmount: parsedToll,
            parkingAmount: parsedParking,
            balancePaymentStatus: isPayLater ? PaymentStatus.PENDING : PaymentStatus.PAID,
            actualDropAddress: resolvedDropAddress || booking.dropAddress,
            actualDropLat: resolvedDropLat ?? booking.dropLat,
            actualDropLng: resolvedDropLng ?? booking.dropLng,
            actualCompletedAt: now,
          },
        });

        // 2. Insert Final Balance Payment row only if collected by driver.
        // If customer is paying later to Admin, balance remains pending for Admin collection.
        if (isPayLater) {
          await tx.tripEvent.create({
            data: {
              bookingId,
              type: 'CUSTOMER_PAY_LATER',
              payloadJson: {
                driverId: session.driverId,
                driverCollectedAmount: 0,
                pendingBalanceDue: totalBalanceCollected,
                baseBalance,
                tollAmount: parsedToll,
                nhTollAmount: parsedNhToll,
                expresswayTollAmount: parsedExpresswayToll,
                specialPermitAmount: parsedSpecialPermit,
                statePermitAmount: parsedStatePermit,
                airportFeeAmount: parsedAirportFee,
                parkingAmount: parsedParking,
                totalExtraCharges,
                reason: 'Customer will pay balance later to Admin/Office. Driver collected ₹0.',
                timestamp: now.toISOString(),
              },
            },
          });
        } else {
          await tx.payment.create({
            data: {
              bookingId,
              type: PaymentType.BALANCE,
              amount: totalBalanceCollected,
              paymentMethod,
              razorpayPaymentId: `${paymentMethod.toLowerCase()}_pay_${Date.now()}`,
              status: PaymentStatus.PAID,
              verifiedAt: now,
            },
          });
        }

        // 3. Insert TripEvent
        await tx.tripEvent.create({
          data: {
            bookingId,
            type: 'TRIP_COMPLETED',
            payloadJson: {
              driverId: session.driverId,
              startOdometer: startOdo,
              finalOdometer: endOdo,
              actualDistanceKm,
              bookedDistanceKm,
              extraKm,
              extraKmRate,
              extraKmCharge,
              ...(isLocalTrip
                ? {
                    packageHours,
                    elapsedMinutes,
                    extraHours,
                    extraHourRate,
                    extraHourCharge,
                  }
                : {}),
              baseBookedFare,
              finalTripFare,
              advancePaid,
              baseBalance,
              tollAmount: parsedToll,
              nhTollAmount: parsedNhToll,
              expresswayTollAmount: parsedExpresswayToll,
              specialPermitAmount: parsedSpecialPermit,
              statePermitAmount: parsedStatePermit,
              airportFeeAmount: parsedAirportFee,
              parkingAmount: parsedParking,
              chargingAmount: parsedCharging,
              foodAmount: parsedFood,
              generalAmount: parsedGeneral,
              addedExpenses: Array.isArray(addedExpenses) ? addedExpenses : [],
              totalExtraCharges,
              driverPayeeAmount: updatedDriverPayee,
              totalBalanceCollected: isPayLater ? 0 : totalBalanceCollected,
              pendingBalanceDue: isPayLater ? totalBalanceCollected : 0,
              isPayLater,
              paymentMethod: isPayLater ? 'PAY_LATER' : paymentMethod,
              hasFinalImage: !!storedFinalOdometerPath,
              actualDropAddress: resolvedDropAddress || booking.dropAddress,
              actualDropLat: resolvedDropLat ?? booking.dropLat,
              actualDropLng: resolvedDropLng ?? booking.dropLng,
              waitingMinutes: typeof waitingMinutes === 'number' ? waitingMinutes : undefined,
              waitingDurationSeconds: typeof waitingDurationSeconds === 'number' ? waitingDurationSeconds : undefined,
              waitingSessions: Array.isArray(waitingSessions) ? waitingSessions : undefined,
              timestamp: now.toISOString(),
            },
          },
        });

        // 3b. Insert WAITING_RECORDED event if waiting time was tracked
        if (waitingMinutes || waitingDurationSeconds) {
          await tx.tripEvent.create({
            data: {
              bookingId,
              type: 'WAITING_RECORDED',
              payloadJson: {
                driverId: session.driverId,
                waitingMinutes: waitingMinutes ?? Math.round((waitingDurationSeconds || 0) / 60),
                durationSeconds: waitingDurationSeconds ?? (waitingMinutes ? waitingMinutes * 60 : 0),
                sessions: waitingSessions || [],
                timestamp: now.toISOString(),
              },
            },
          });
        }

        // 4. Insert AuditLog
        await tx.auditLog.create({
          data: {
            actorUserId: session.userId,
            action: 'DRIVER_COMPLETE_TRIP',
            entityType: 'Booking',
            entityId: bookingId,
            reason: `Trip completed by driver at [${resolvedDropAddress || 'driver final reached GPS location'}]. Odometer: ${startOdo} -> ${endOdo} (${actualDistanceKm} km). Balance collected: ₹${totalBalanceCollected} via ${paymentMethod}`,
          },
        });

        return completedBooking;
      },
      {
        maxWait: 5000,
        timeout: 15000,
      }
    );

    // Fetch complete enriched booking (with driver and vehicle details) for real-time customer event
    const fullBooking = await prisma.booking.findUnique({
      where: { id: bookingId },
      include: {
        assignedDriver: {
          include: {
            user: { select: { fullName: true, phone: true } },
            vehicles: true,
          },
        },
        vehicle: true,
      },
    });

    const completionPayload = {
      ...(fullBooking || updated),
      id: bookingId,
      bookingId,
      status: BookingStatus.TRIP_COMPLETED,
      actualDistanceKm,
      totalBalanceCollected,
      actualDropAddress: updated.actualDropAddress,
      actualDropLat: updated.actualDropLat,
      actualDropLng: updated.actualDropLng,
      actualCompletedAt: updated.actualCompletedAt,
    };

    // Realtime SSE: Notify customer and driver
    RealtimeEvents.emitToBooking(bookingId, 'BOOKING_STATUS', completionPayload);
    RealtimeEvents.emitToBooking(bookingId, 'TRIP_COMPLETED', completionPayload);

    RealtimeEvents.emitToDriver(session.driverId, 'TRIP_STATUS', {
      bookingId,
      status: BookingStatus.TRIP_COMPLETED,
    });

    const res = NextResponse.json(
      {
        success: true,
        message: 'Trip completed and balance settlement recorded!',
        actualDistanceKm,
        totalBalanceCollected,
        booking: updated,
      },
      { status: 200 }
    );
    return setCorsHeaders(res);
  } catch (error: any) {
    console.error('Error in POST /api/driver/trip/complete:', error);
    const res = NextResponse.json(
      { success: false, message: error.message || 'Failed to complete trip' },
      { status: 500 }
    );
    return setCorsHeaders(res);
  }
}
