import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@kandy-cabs/db';
import { PaymentStatus, PaymentType, TripType, parseSafeIsoDate } from '@kandy-cabs/shared';
import { getAdminSession } from '@/lib/auth';
import { resolveImageUrlAsync } from '@/lib/resolveImageUrl';
import { isBookingPhoneReleased } from '@/lib/phoneRelease';
import { geocodeAddressServer, resolveStopsCoordinates } from '@/lib/geocode';
import { triggerExotelVoiceReminder } from '@/lib/exotel-voice';
import { notifyDriver } from '@/lib/push-notifications';
import { resolveBookingDriverTariff } from '@/lib/driver-pricing';
import { computeDriverWalletState, freezeDriverPriorSettledPayout } from '@/lib/driver-wallet';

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

    const booking = await prisma.booking.findUnique({
      where: { id },
      include: {
        customer: {
          include: {
            user: { select: { id: true, fullName: true, phone: true } },
          },
        },
        assignedDriver: {
          include: {
            user: { select: { id: true, fullName: true, phone: true } },
            vehicles: true,
          },
        },
        vehicle: true,
        payments: {
          orderBy: { verifiedAt: 'desc' },
        },
        dispatches: {
          orderBy: { broadcastAt: 'desc' },
          include: {
            driver: {
              include: {
                user: { select: { fullName: true, phone: true } },
                vehicles: true,
              },
            },
          },
        },
        tripEvents: {
          orderBy: { createdAt: 'desc' },
        },
        tripTrackings: {
          orderBy: { recordedAt: 'desc' },
          take: 30,
        },
      },
    });

    if (!booking) {
      return NextResponse.json(
        { success: false, message: 'Booking not found' },
        { status: 404 }
      );
    }

    // Fetch related audit logs
    const auditLogs = await prisma.auditLog.findMany({
      where: {
        entityType: 'Booking',
        entityId: id,
      },
      orderBy: { createdAt: 'desc' },
      include: {
        actorUser: {
          select: { id: true, fullName: true, roles: true },
        },
      },
    });

    const payLaterEvent = booking.tripEvents?.find(
      (e: any) => e.type === 'CUSTOMER_PAY_LATER' || e.type === 'CUSTOMER_PAY_LATER_REVERTED'
    );
    const isPayLater = payLaterEvent ? payLaterEvent.type === 'CUSTOMER_PAY_LATER' : false;

    const [startOdo, finalOdo, inspPhotos, driverTariff, driverWalletState] = await Promise.all([
      resolveImageUrlAsync(booking.startingOdometerImagePath),
      resolveImageUrlAsync(booking.finalOdometerImagePath),
      Array.isArray(booking.vehicleInspectionPhotos)
        ? Promise.all(booking.vehicleInspectionPhotos.map((p) => resolveImageUrlAsync(p)))
        : Promise.resolve([] as string[]),
      resolveBookingDriverTariff(booking).catch(() => null),
      booking.assignedDriverId
        ? computeDriverWalletState(booking.assignedDriverId).catch(() => null)
        : Promise.resolve(null),
    ]);

    const formattedBooking = {
      ...booking,
      customerPhoneReleased: isBookingPhoneReleased(booking),
      isPayLater,
      customerPaysLater: isPayLater,
      startingOdometerImagePath: startOdo || null,
      finalOdometerImagePath: finalOdo || null,
      vehicleInspectionPhotos: inspPhotos.filter(Boolean),
    };

    return NextResponse.json(
      {
        success: true,
        booking: formattedBooking,
        driverTariff,
        driverWalletState,
        auditLogs,
      },
      {
        status: 200,
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
        },
      }
    );
  } catch (error: any) {
    console.error('Error in GET /api/admin/bookings/[id]:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Failed to fetch booking details' },
      { status: 500 }
    );
  }
}

export async function PATCH(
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
    const body = await req.json();
    const {
      driverAllowance,
      driverPayeeAmount,
      driverPaymentStatus,
      allowPostWithdrawalAdjustment,
      advancePaymentStatus,
      advanceAmount,
      pickupAddress,
      pickupLat,
      pickupLng,
      dropAddress,
      dropLat,
      dropLng,
      viaStops,
      stops,
      scheduledAt,
      tripType,
      bookingMode,
      packageHours,
      returnDate,
      returnTime,
      corporateMode,
      corporateFromDate,
      corporateToDate,
      corporateIncludedDates,
      corporateExcludedDates,
      corporatePickupTimes,
      corporateTotalRides,
      distanceKm,
      estimatedFare,
      notes,
    } = body;

    const currentBooking = await prisma.booking.findUnique({
      where: { id },
      include: { payments: true, tripEvents: { orderBy: { createdAt: 'desc' } } },
    });

    if (!currentBooking) {
      return NextResponse.json(
        { success: false, message: 'Booking not found' },
        { status: 404 }
      );
    }

    const oldPayee = Number(currentBooking.driverPayeeAmount ?? 0);
    const oldAllowance = Number(currentBooking.driverAllowance ?? 0);
    const nextPayee =
      driverPayeeAmount !== undefined
        ? Math.max(0, parseFloat(String(driverPayeeAmount)) || 0)
        : oldPayee;
    const nextAllowance =
      driverAllowance !== undefined
        ? Math.max(0, parseFloat(String(driverAllowance)) || 0)
        : oldAllowance;
    const payoutDelta = Number(((nextPayee + nextAllowance) - (oldPayee + oldAllowance)).toFixed(2));
    const isPayoutAmountChanged =
      (driverPayeeAmount !== undefined && Math.abs(nextPayee - oldPayee) > 0.01) ||
      (driverAllowance !== undefined && Math.abs(nextAllowance - oldAllowance) > 0.01);

    let walletBefore: Awaited<ReturnType<typeof computeDriverWalletState>> = null;
    if (isPayoutAmountChanged && currentBooking.assignedDriverId) {
      walletBefore = await computeDriverWalletState(currentBooking.assignedDriverId).catch(() => null);
      if (walletBefore?.isFullAmountWithdrawn && !allowPostWithdrawalAdjustment) {
        return NextResponse.json(
          {
            success: false,
            code: 'FULL_AMOUNT_WITHDRAWN',
            message:
              'Full amount already withdrawn by driver — unable to update driver payout.',
            walletState: walletBefore,
            proposedDelta: payoutDelta,
            projectedRawWithdrawableBalance: Number(
              (walletBefore.rawWithdrawableBalance + payoutDelta).toFixed(2)
            ),
            projectedRawNetBalance: Number(
              (walletBefore.rawNetBalance + payoutDelta).toFixed(2)
            ),
          },
          { status: 400 }
        );
      }
      if (
        allowPostWithdrawalAdjustment &&
        walletBefore &&
        !walletBefore.hasExplicitWithdrawalRecords &&
        walletBefore.tripsSettledSum > 0
      ) {
        await freezeDriverPriorSettledPayout(
          currentBooking.assignedDriverId,
          walletBefore.tripsSettledSum,
          currentBooking.humanReadableRef
        );
      }
    }

    const dataToUpdate: any = {};
    if (driverAllowance !== undefined) {
      dataToUpdate.driverAllowance = nextAllowance;
    }
    if (driverPayeeAmount !== undefined) {
      dataToUpdate.driverPayeeAmount = nextPayee;
    }
    if (driverPaymentStatus !== undefined) {
      dataToUpdate.driverPaymentStatus = driverPaymentStatus;
    }

    let isAdvanceStatusChanged = false;
    if (advancePaymentStatus !== undefined && advancePaymentStatus !== currentBooking.advancePaymentStatus) {
      isAdvanceStatusChanged = true;
      dataToUpdate.advancePaymentStatus = advancePaymentStatus as PaymentStatus;

      const advAmt = advanceAmount !== undefined ? parseFloat(String(advanceAmount)) : Number(currentBooking.advanceAmount || 0);
      if (advanceAmount !== undefined) {
        dataToUpdate.advanceAmount = advAmt;
      }

      if (advancePaymentStatus === PaymentStatus.PAID) {
        dataToUpdate.balanceAmount = Math.max(0, Number(currentBooking.estimatedFare || 0) - advAmt);
      } else {
        dataToUpdate.balanceAmount = Number(currentBooking.estimatedFare || 0);
      }
    } else if (advanceAmount !== undefined) {
      dataToUpdate.advanceAmount = parseFloat(String(advanceAmount)) || 0;
    }

    let isTripDetailsEdited = false;
    if (pickupAddress !== undefined && String(pickupAddress).trim()) {
      isTripDetailsEdited = true;
      dataToUpdate.pickupAddress = String(pickupAddress).trim();
      let pLat = typeof pickupLat === 'number' && pickupLat !== 0 ? pickupLat : NaN;
      let pLng = typeof pickupLng === 'number' && pickupLng !== 0 ? pickupLng : NaN;
      if (!Number.isFinite(pLat) || !Number.isFinite(pLng)) {
        const geo = await geocodeAddressServer(dataToUpdate.pickupAddress);
        if (geo) {
          pLat = geo.lat;
          pLng = geo.lng;
        }
      }
      if (Number.isFinite(pLat) && Number.isFinite(pLng)) {
        dataToUpdate.pickupLat = pLat;
        dataToUpdate.pickupLng = pLng;
      }
    }

    if (dropAddress !== undefined && String(dropAddress).trim()) {
      isTripDetailsEdited = true;
      dataToUpdate.dropAddress = String(dropAddress).trim();
      let dLat = typeof dropLat === 'number' && dropLat !== 0 ? dropLat : NaN;
      let dLng = typeof dropLng === 'number' && dropLng !== 0 ? dropLng : NaN;
      if (!Number.isFinite(dLat) || !Number.isFinite(dLng)) {
        const geo = await geocodeAddressServer(dataToUpdate.dropAddress);
        if (geo) {
          dLat = geo.lat;
          dLng = geo.lng;
        }
      }
      if (Number.isFinite(dLat) && Number.isFinite(dLng)) {
        dataToUpdate.dropLat = dLat;
        dataToUpdate.dropLng = dLng;
      }
    }

    if (scheduledAt !== undefined && String(scheduledAt).trim()) {
      isTripDetailsEdited = true;
      dataToUpdate.scheduledAt = parseSafeIsoDate(String(scheduledAt));
    }

    if (tripType !== undefined && Object.values(TripType).includes(tripType)) {
      isTripDetailsEdited = true;
      dataToUpdate.tripType = tripType;
    }

    if (distanceKm !== undefined) {
      const dist = parseFloat(String(distanceKm));
      if (Number.isFinite(dist) && dist > 0) {
        isTripDetailsEdited = true;
        dataToUpdate.distanceKm = dist;
      }
    }

    if (estimatedFare !== undefined) {
      const fare = parseFloat(String(estimatedFare));
      if (Number.isFinite(fare) && fare >= 0) {
        isTripDetailsEdited = true;
        dataToUpdate.estimatedFare = fare;
        const paidAdv =
          (dataToUpdate.advancePaymentStatus || currentBooking.advancePaymentStatus) === PaymentStatus.PAID
            ? Number(dataToUpdate.advanceAmount ?? currentBooking.advanceAmount ?? 0)
            : 0;
        dataToUpdate.balanceAmount = Math.max(0, fare - paidAdv);
      }
    }

    const rawStopsInput = viaStops !== undefined ? viaStops : stops;
    const hasStopsUpdate = rawStopsInput !== undefined;
    const resolvedStops = hasStopsUpdate
      ? await resolveStopsCoordinates(rawStopsInput)
      : undefined;
    if (hasStopsUpdate || notes !== undefined) {
      isTripDetailsEdited = true;
    }

    const updatedBooking = await prisma.$transaction(async (tx) => {
      const b = await tx.booking.update({
        where: { id },
        data: dataToUpdate,
        include: {
          customer: {
            include: {
              user: { select: { id: true, fullName: true, phone: true } },
            },
          },
          assignedDriver: {
            include: {
              user: { select: { id: true, fullName: true, phone: true } },
            },
          },
          payments: true,
        },
      });

      if (isAdvanceStatusChanged) {
        const advAmt = Number(b.advanceAmount || 0);
        const existingAdvPayment = currentBooking.payments.find((p) => p.type === PaymentType.ADVANCE);

        if (advancePaymentStatus === PaymentStatus.PAID) {
          if (existingAdvPayment) {
            await tx.payment.update({
              where: { id: existingAdvPayment.id },
              data: {
                status: PaymentStatus.PAID,
                verifiedAt: new Date(),
                razorpayPaymentId: existingAdvPayment.razorpayPaymentId || `admin_adv_paid_${Date.now()}`,
              },
            });
          } else {
            await tx.payment.create({
              data: {
                bookingId: id,
                type: PaymentType.ADVANCE,
                amount: advAmt,
                razorpayOrderId: `admin_order_${Date.now()}`,
                razorpayPaymentId: `admin_adv_paid_${Date.now()}`,
                status: PaymentStatus.PAID,
                verifiedAt: new Date(),
              },
            });
          }

          // Record TripEvent
          await tx.tripEvent.create({
            data: {
              bookingId: id,
              type: 'ADVANCE_PAID',
              payloadJson: {
                amount: advAmt,
                collectedBy: 'ADMIN',
                adminId: session.userId,
                adminPhone: session.phone,
                paidAt: new Date().toISOString(),
                source: 'admin-panel',
                note: 'Marked as Paid by Admin in Operations Panel',
              },
            },
          });
        } else if (advancePaymentStatus === PaymentStatus.PENDING) {
          if (existingAdvPayment) {
            await tx.payment.update({
              where: { id: existingAdvPayment.id },
              data: {
                status: PaymentStatus.PENDING,
                verifiedAt: null,
              },
            });
          }
          await tx.tripEvent.create({
            data: {
              bookingId: id,
              type: 'ADVANCE_PAYMENT_PENDING',
              payloadJson: {
                amount: advAmt,
                updatedBy: 'ADMIN',
                adminId: session.userId,
                updatedAt: new Date().toISOString(),
                source: 'admin-panel',
              },
            },
          });
        }
      }

      // Sync BOOKING_CREATED payloadJson when stops/notes/tripType/bookingMode/schedule metadata are edited
      if (
        isTripDetailsEdited &&
        (hasStopsUpdate ||
          notes !== undefined ||
          tripType !== undefined ||
          bookingMode !== undefined ||
          packageHours !== undefined ||
          returnDate !== undefined ||
          corporateMode !== undefined)
      ) {
        const createdEvent = currentBooking.tripEvents?.find((e: any) => e.type === 'BOOKING_CREATED');
        if (createdEvent) {
          const existingPayload =
            createdEvent.payloadJson && typeof createdEvent.payloadJson === 'object'
              ? (createdEvent.payloadJson as Record<string, any>)
              : {};
          await tx.tripEvent.update({
            where: { id: createdEvent.id },
            data: {
              payloadJson: {
                ...existingPayload,
                ...(tripType !== undefined ? { tripType } : {}),
                ...(bookingMode !== undefined ? { bookingMode } : {}),
                ...(packageHours !== undefined ? { packageHours: Number(packageHours) || undefined } : {}),
                ...(returnDate !== undefined ? { returnDate } : {}),
                ...(returnTime !== undefined ? { returnTime } : {}),
                ...(corporateMode !== undefined ? { corporateMode } : {}),
                ...(corporateFromDate !== undefined ? { corporateFromDate } : {}),
                ...(corporateToDate !== undefined ? { corporateToDate } : {}),
                ...(corporateIncludedDates !== undefined ? { corporateIncludedDates } : {}),
                ...(corporateExcludedDates !== undefined ? { corporateExcludedDates } : {}),
                ...(corporatePickupTimes !== undefined ? { corporatePickupTimes } : {}),
                ...(corporateTotalRides !== undefined ? { corporateTotalRides } : {}),
                ...(hasStopsUpdate ? { viaStops: resolvedStops, stops: resolvedStops } : {}),
                ...(notes !== undefined ? { notes: String(notes).trim() || undefined } : {}),
              },
            },
          });
        }
      }

      // Check if actor user exists to satisfy foreign key constraint safely
      const actorUser = session.userId
        ? await tx.user.findUnique({ where: { id: session.userId }, select: { id: true } })
        : null;

      // Record AuditLog
      await tx.auditLog.create({
        data: {
          actorUserId: actorUser?.id || null,
          action: isTripDetailsEdited
            ? 'ADMIN_BOOKING_EDITED'
            : isAdvanceStatusChanged
            ? 'ADMIN_UPDATE_ADVANCE_PAYMENT'
            : allowPostWithdrawalAdjustment && isPayoutAmountChanged
            ? 'ADMIN_POST_WITHDRAWAL_ADJUSTMENT'
            : 'ADMIN_UPDATE_DRIVER_PAYMENT',
          entityType: 'Booking',
          entityId: id,
          reason: isTripDetailsEdited
            ? `Admin edited trip details for ${b.humanReadableRef}`
            : isAdvanceStatusChanged
            ? `Admin changed advance payment status to ${advancePaymentStatus} (₹${b.advanceAmount})`
            : allowPostWithdrawalAdjustment && isPayoutAmountChanged
            ? `Post-withdrawal driver payout adjustment: Vendor=₹${nextPayee}, Bata=₹${nextAllowance} (Delta ${payoutDelta >= 0 ? '+' : ''}₹${payoutDelta})`
            : `Admin updated driver payment: Allowance=₹${driverAllowance ?? 'unchanged'}, Payee=₹${driverPayeeAmount ?? 'unchanged'}, Status=${driverPaymentStatus ?? 'unchanged'}`,
        },
      });

      return b;
    });

    if (isAdvanceStatusChanged && advancePaymentStatus === PaymentStatus.PAID) {
      triggerExotelVoiceReminder({
        eventType: 'BOOKING_CONFIRMED',
        bookingId: id,
      }).catch(() => {});
    }

    if (currentBooking.assignedDriverId && (isTripDetailsEdited || isPayoutAmountChanged)) {
      const updateDesc = isTripDetailsEdited
        ? `Admin updated trip details for ${currentBooking.humanReadableRef || 'your booking'}. Please review the latest pickup/route.`
        : `Admin updated driver payout details for ${currentBooking.humanReadableRef || 'your booking'}.`;
      notifyDriver({
        driverId: currentBooking.assignedDriverId,
        title: 'Trip Updated by Admin',
        body: updateDesc,
        category: 'ADMIN_UPDATE',
        data: { bookingId: id, bookingRef: currentBooking.humanReadableRef || '' },
      }).catch(() => {});
    }

    const walletAfter =
      isPayoutAmountChanged && currentBooking.assignedDriverId
        ? await computeDriverWalletState(currentBooking.assignedDriverId).catch(() => null)
        : null;

    return NextResponse.json(
      {
        success: true,
        message: 'Booking details updated successfully',
        booking: updatedBooking,
        walletState: walletAfter,
        payoutDelta: isPayoutAmountChanged ? payoutDelta : 0,
      },
      { status: 200 }
    );
  } catch (error: any) {
    console.error('Error in PATCH /api/admin/bookings/[id]:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Failed to update driver payment details' },
      { status: 500 }
    );
  }
}
