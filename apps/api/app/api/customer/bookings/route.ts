import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { prisma } from '@kandy-cabs/db';
import {
  verifyAuthToken,
  calculateFare,
  generateOtp,
  VehicleCategory,
  TripType,
  FuelType,
  PaymentType,
  PaymentStatus,
  BookingStatus,
  parseSafeIsoDate,
} from '@kandy-cabs/shared';
import { calculateRouteDistance } from '@/lib/distance';
import { geocodeAddressServer, resolveStopsCoordinates } from '@/lib/geocode';
import { resolveCustomerSession } from '@/lib/auth';
import { setCorsHeaders, handleOptions } from '@/lib/cors';
import { recordCouponUsage } from '@/lib/couponStore';
import {
  syncCustomerPreferredLanguage,
  triggerExotelVoiceReminder,
} from '@/lib/exotel-voice';
import { extractDriverPayoutOverrides } from '@/lib/driver-pricing';

export const dynamic = 'force-dynamic';

export async function OPTIONS() {
  return handleOptions();
}

function generateBookingReference(): string {
  const year = new Date().getFullYear();
  const random = Math.floor(100000 + Math.random() * 900000);
  return `KC-${year}-${random}`;
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));

    // 1. Authenticate user from cookie or Bearer header
    let token = req.cookies.get('kandy_session')?.value;
    if (!token) {
      const authHeader = req.headers.get('authorization');
      if (authHeader && authHeader.startsWith('Bearer ')) {
        token = authHeader.substring(7).trim();
      }
    }

    let payload = await resolveCustomerSession(token, body?.passengerPhone);

    if (!payload || !payload.userId) {
      const res = NextResponse.json(
        { error: 'Unauthorized', message: 'Authentication required to create booking' },
        { status: 401 }
      );
      return setCorsHeaders(res);
    }

    const user = await prisma.user.findUnique({
      where: { id: payload.userId },
      include: { customer: true },
    });
    if (!user) {
      const res = NextResponse.json(
        { error: 'Unauthorized', message: 'User not found' },
        { status: 401 }
      );
      return setCorsHeaders(res);
    }

    // NOTE: Single-device enforcement applies ONLY to Driver App, never Customer App.

    // Ensure customer record exists
    let customer = user.customer;
    if (!customer) {
      customer = await prisma.customer.create({
        data: { userId: payload.userId },
      });
    }
    const {
      pickupAddress,
      pickupLat,
      pickupLng,
      dropAddress,
      dropLat,
      dropLng,
      category = VehicleCategory.SEDAN,
      fuelType: passedFuelType,
      tripType = TripType.ONEWAY,
      scheduledAt = new Date().toISOString(),
      durationDays = 1,
      packageHours = 8,
      couponCode,
      razorpayOrderId,
      razorpayPaymentId,
      idempotencyKey,
      passengerName,
      passengerPhone,
      passengerEmail,
      alternateEmail,
      companyName,
      gstin,
      paymentMode,
      notes,
      preferredLanguage,
    } = body;

    // Persist customer's preferred call language if selected
    if (preferredLanguage) {
      await syncCustomerPreferredLanguage(customer.id, preferredLanguage);
    }

    // Only backfill user.fullName if the account has no real name yet AND is not a driver
    // AND the booking isn't for a different passenger phone. Never overwrite an existing driver/user name.
    if (passengerName) {
      try {
        const currentUser = await prisma.user.findUnique({
          where: { id: payload.userId },
          select: { fullName: true, phone: true, roles: true },
        });
        const existingName = (currentUser?.fullName || '').trim();
        const isPlaceholderName =
          !existingName ||
          ['kandy customer', 'valued customer', 'customer', 'guest', 'driver partner'].includes(
            existingName.toLowerCase()
          );
        const isDriverAccount = Array.isArray(currentUser?.roles) && currentUser.roles.includes('DRIVER' as any);
        const passengerDigits = passengerPhone ? String(passengerPhone).replace(/\D/g, '').slice(-10) : '';
        const userDigits = currentUser?.phone ? String(currentUser.phone).replace(/\D/g, '').slice(-10) : '';
        const isBookingForAnotherPerson = Boolean(passengerDigits && userDigits && passengerDigits !== userDigits);

        if (isPlaceholderName && !isDriverAccount && !isBookingForAnotherPerson) {
          await prisma.user.update({
            where: { id: payload.userId },
            data: {
              fullName: String(passengerName).trim(),
            },
          });
        }
      } catch (e) {}
    }
    if (passengerEmail) {
      try {
        await prisma.customer.update({
          where: { id: customer.id },
          data: {
            email: String(passengerEmail).trim(),
          },
        });
      } catch (e) {}
    }

    if (!pickupAddress || !dropAddress) {
      const res = NextResponse.json(
        { success: false, message: 'Pickup and drop location details are required' },
        { status: 400 }
      );
      return setCorsHeaders(res);
    }

    let resolvedPickupLat = typeof pickupLat === 'number' && pickupLat !== 0 ? pickupLat : NaN;
    let resolvedPickupLng = typeof pickupLng === 'number' && pickupLng !== 0 ? pickupLng : NaN;
    if (!Number.isFinite(resolvedPickupLat) || !Number.isFinite(resolvedPickupLng)) {
      const geo = await geocodeAddressServer(String(pickupAddress));
      if (geo) {
        resolvedPickupLat = geo.lat;
        resolvedPickupLng = geo.lng;
      }
    }

    let resolvedDropLat = typeof dropLat === 'number' && dropLat !== 0 ? dropLat : NaN;
    let resolvedDropLng = typeof dropLng === 'number' && dropLng !== 0 ? dropLng : NaN;
    if (!Number.isFinite(resolvedDropLat) || !Number.isFinite(resolvedDropLng)) {
      const geo = await geocodeAddressServer(String(dropAddress));
      if (geo) {
        resolvedDropLat = geo.lat;
        resolvedDropLng = geo.lng;
      }
    }

    if (!Number.isFinite(resolvedPickupLat) || !Number.isFinite(resolvedPickupLng) || !Number.isFinite(resolvedDropLat) || !Number.isFinite(resolvedDropLng)) {
      const res = NextResponse.json(
        { success: false, message: 'Unable to locate pickup or drop address. Please pick a location from suggestions.' },
        { status: 400 }
      );
      return setCorsHeaders(res);
    }

    const rawStopsInput =
      Array.isArray(body.viaStops) && body.viaStops.length > 0
        ? body.viaStops
        : body.stops;
    const resolvedStops = await resolveStopsCoordinates(rawStopsInput);

    // Must have advance payment / order id or idempotency key
    const headerIdemp = req.headers.get('idempotency-key') || req.headers.get('x-idempotency-key');
    const orderRef = razorpayOrderId || idempotencyKey || headerIdemp || `order_app_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

    // Idempotency check: if payment with this razorpayOrderId already exists, return existing booking
    const existingPayment = await prisma.payment.findFirst({
      where: { razorpayOrderId: orderRef },
      include: { booking: true },
    });

    if (existingPayment && existingPayment.booking) {
      const res = NextResponse.json(
        {
          success: true,
          isDuplicate: true,
          booking: existingPayment.booking,
          message: 'Booking already confirmed',
        },
        { status: 200 }
      );
      return setCorsHeaders(res);
    }

    // 2. Authoritative server distance calculation
    const route = await calculateRouteDistance(resolvedPickupLat, resolvedPickupLng, resolvedDropLat, resolvedDropLng);
    const distanceKm = route.distanceKm;

    // 3. Authoritative server fare calculation (with pet friendly convenience fee if requested)
    const rawFlightNumber = body.flightNumber || 
      (typeof notes === 'string' ? notes.match(/flight(?:\s*number|\s*no)?\s*[:#-]?\s*([A-Z0-9\s-]+)/i)?.[1] : undefined) ||
      (typeof body.specialRequirements === 'string' ? body.specialRequirements.match(/flight(?:\s*number|\s*no)?\s*[:#-]?\s*([A-Z0-9\s-]+)/i)?.[1] : undefined);
    const flightNumber = rawFlightNumber ? String(rawFlightNumber).trim().toUpperCase() : undefined;

    const hasPet = Boolean(
      body.hasPet ||
      body.isPetFriendly ||
      (typeof notes === 'string' && /pet\s*friendly/i.test(notes)) ||
      (typeof body.specialRequirements === 'string' && /pet\s*friendly/i.test(body.specialRequirements))
    );
    const petType = body.petType ? String(body.petType).toLowerCase() : 'dog';
    const petFee = hasPet ? (Number(body.petFee) || 500) : 0;
    const fuelType =
      ((passedFuelType ? String(passedFuelType).toUpperCase() : undefined) as FuelType) ||
      (category === VehicleCategory.HATCHBACK || category === VehicleCategory.SUV_ERTIGA
        ? FuelType.PETROL
        : FuelType.DIESEL);

    // Fetch dynamic pricing rule & system settings for night charge, airport rates, chauffeur allowance, and driver payout rates
    const [dbRule, nightSettingRow, airportRatesRow, chauffeurSettingRow, driverRulesSettingRow] = await Promise.all([
      prisma.pricingRule.findFirst({
        where: { category, tripType, fuelType, isActive: true },
      }).catch(() => null),
      prisma.systemSetting.findUnique({
        where: { key: 'night_charge_settings' },
      }).catch(() => null),
      prisma.systemSetting.findUnique({
        where: { key: 'airport_city_rates' },
      }).catch(() => null),
      prisma.systemSetting.findUnique({
        where: { key: 'chauffeur_allowance_settings' },
      }).catch(() => null),
      prisma.systemSetting.findUnique({
        where: { key: 'driver_pricing_rules' },
      }).catch(() => null),
    ]);

    const nightSettings = nightSettingRow?.value as any;
    const airportRates = airportRatesRow?.value as any;
    const chauffeurSettings = chauffeurSettingRow?.value as any;
    const driverRulesMap = (driverRulesSettingRow?.value as any) || {};
    const driverOverrides = extractDriverPayoutOverrides(
      driverRulesMap,
      `${category}_${tripType}_${fuelType}`
    );

    const overrides: any = dbRule
      ? {
          ratePerKm: Number(dbRule.baseRatePerKm),
          extraKmRate: Number(dbRule.extraKmRate),
          extraKmThreshold: dbRule.extraKmThreshold ? Number(dbRule.extraKmThreshold) : undefined,
          driverAllowance: Number(dbRule.driverAllowance),
          nightCharge: Number(dbRule.nightCharge),
          nightChargeEnabled: nightSettings ? Boolean(nightSettings.enabled) : true,
          applicableNightTripTypes: nightSettings?.applicableTripTypes,
          gstRatePercent: Number(dbRule.gstRatePercent),
          nightWindowStartHour: dbRule.nightWindowStartHour,
          nightWindowEndHour: dbRule.nightWindowEndHour,
          localPackage4hrBase: dbRule.localPackage4hrBase ? Number(dbRule.localPackage4hrBase) : undefined,
          localPackage4hrKm: dbRule.localPackage4hrKm ? Number(dbRule.localPackage4hrKm) : undefined,
          localPackage8hrBase: dbRule.localPackage8hrBase ? Number(dbRule.localPackage8hrBase) : undefined,
          localPackage8hrKm: dbRule.localPackage8hrKm ? Number(dbRule.localPackage8hrKm) : undefined,
          localPackage12hrBase: dbRule.localPackage12hrBase ? Number(dbRule.localPackage12hrBase) : undefined,
          localPackage12hrKm: dbRule.localPackage12hrKm ? Number(dbRule.localPackage12hrKm) : undefined,
          ...driverOverrides,
          chauffeurConfig: chauffeurSettings,
        }
      : {
          ...driverOverrides,
          chauffeurConfig: chauffeurSettings,
        };

    const pricing = calculateFare({
      category,
      fuelType,
      tripType,
      distanceKm,
      scheduledAt,
      durationDays,
      packageHours,
      couponCode,
      hasPet,
      petFee,
      overrides,
      pickupAddress,
      dropAddress,
      airportCityRates: airportRates,
      chauffeurConfig: chauffeurSettings,
    });

    const isPayOnDrop = paymentMode === 'PAY_ON_DROP' || paymentMode === 'CASH';
    const isPayOnApproval = Boolean(paymentMode === 'PAY_ON_APPROVAL' || body.isFleetApprovalRequired || category === VehicleCategory.TEMPO_TRAVELER || category === 'TEMPO_TRAVELER' || category === 'URBANIA');
    const isFullPayment = paymentMode === 'FULL';

    // Check if an already-verified Razorpay payment signature was passed directly
    let isPreVerifiedOnlinePayment = false;
    const rawRzpSignature = typeof body.razorpaySignature === 'string' ? body.razorpaySignature : typeof body.razorpay_signature === 'string' ? body.razorpay_signature : '';
    if (!isPayOnDrop && !isPayOnApproval && razorpayPaymentId && orderRef && rawRzpSignature) {
      const keySecret = process.env.RAZORPAY_KEY_SECRET || (process.env.NODE_ENV !== 'production' ? 'R4sQSwIabpMLcZhmJy7cMRPf' : '');
      if (keySecret) {
        try {
          const expectedSig = crypto
            .createHmac('sha256', keySecret)
            .update(`${orderRef}|${razorpayPaymentId}`)
            .digest('hex');
          const sigBuf = Buffer.from(rawRzpSignature, 'utf8');
          const expBuf = Buffer.from(expectedSig, 'utf8');
          if (sigBuf.length === expBuf.length) {
            isPreVerifiedOnlinePayment = crypto.timingSafeEqual(sigBuf, expBuf);
          }
        } catch {
          isPreVerifiedOnlinePayment = false;
        }
      }
    }

    // Online Razorpay checkouts created BEFORE payment completes remain hidden (deletedAt != null)
    // until /api/payments/verify or /api/payments/webhook confirms payment.
    const isPendingOnlineCheckout = !isPayOnDrop && !isPayOnApproval && !isPreVerifiedOnlinePayment;

    // Honor exact quoted total fare and advance amount from the Review screen if provided
    const effectiveTotalFare = (typeof body.exactTotalFare === 'number' && body.exactTotalFare > 0)
      ? Number(body.exactTotalFare)
      : pricing.totalFare;

    let advanceAmount = isPayOnDrop ? 0 : isFullPayment ? effectiveTotalFare : pricing.advanceAmount;
    if (!isPayOnDrop && !isFullPayment && typeof body.exactAdvanceAmount === 'number' && body.exactAdvanceAmount > 0) {
      advanceAmount = Number(body.exactAdvanceAmount);
    }
    const advancePaymentStatus = isPreVerifiedOnlinePayment ? PaymentStatus.PAID : PaymentStatus.PENDING;
    const balancePaymentStatus = isPreVerifiedOnlinePayment && isFullPayment ? PaymentStatus.PAID : PaymentStatus.PENDING;
    const balanceAmount = isPayOnDrop ? effectiveTotalFare : isFullPayment ? 0 : Math.max(0, effectiveTotalFare - advanceAmount);

    const humanReadableRef = generateBookingReference();
    const pickupOtp = generateOtp(4);

    // 4. Atomic Database Transaction
    const newBooking = await prisma.$transaction(async (tx) => {
      // 1. Create Booking (hidden via deletedAt until payment verified for online checkouts)
      const booking = await tx.booking.create({
        data: {
          humanReadableRef,
          customerId: customer.id,
          tripType,
          pickupAddress,
          pickupLat: resolvedPickupLat,
          pickupLng: resolvedPickupLng,
          dropAddress,
          dropLat: resolvedDropLat,
          dropLng: resolvedDropLng,
          scheduledAt: parseSafeIsoDate(scheduledAt),
          distanceKm: tripType === TripType.ROUND
            ? pricing.billableDistanceKm
            : (typeof body.exactDistanceKm === 'number' && body.exactDistanceKm > 0) ? body.exactDistanceKm : pricing.billableDistanceKm,
          estimatedFare: effectiveTotalFare,
          advanceAmount: advanceAmount,
          advancePaymentStatus,
          balanceAmount: balanceAmount,
          balancePaymentStatus,
          status: BookingStatus.PENDING_ADMIN,
          deletedAt: isPendingOnlineCheckout ? new Date() : null,
          pickupOtp,
          customerLocationSharingEnabled: true,
          driverAllowance: typeof pricing.driverAllowance === 'number' ? pricing.driverAllowance : 0.0,
          driverPayeeAmount: typeof pricing.driverPayeeAmount === 'number' && pricing.driverPayeeAmount > 0
            ? pricing.driverPayeeAmount
            : (typeof pricing.driverBaseFare === 'number' && pricing.driverBaseFare > 0 ? pricing.driverBaseFare : Math.round(effectiveTotalFare * 0.77)),
          driverPaymentStatus: PaymentStatus.PENDING,
        },
      });

      // 2. Create Advance Payment
      await tx.payment.create({
        data: {
          bookingId: booking.id,
          type: PaymentType.ADVANCE,
          amount: advanceAmount,
          razorpayOrderId: orderRef,
          razorpayPaymentId: razorpayPaymentId || (isPayOnDrop ? `pay_cash_${Date.now()}` : isPayOnApproval ? `pay_pending_approval_${Date.now()}` : null),
          status: advancePaymentStatus,
          verifiedAt: isPreVerifiedOnlinePayment ? new Date() : null,
        },
      });

      const passengerCount = Number(body.passengers) || Number(body.passengerCount) || 4;
      const luggageDetails = String(body.luggage || body.luggageDetails || 'Normal Luggage');
      const specialReqs = String(body.specialRequirements || body.notes || notes || '').trim();
      const requestCarrier = Boolean(body.requestCarrier || body.hasCarrier || body.roofCarrier);

      // 3. Create initial TripEvent
      await tx.tripEvent.create({
        data: {
          bookingId: booking.id,
          type: 'BOOKING_CREATED',
          payloadJson: {
            source: 'customer-app',
            category,
            fleetId: body.fleetId || undefined,
            fleetName: body.fleetName || body.selectedVehicleName || undefined,
            selectedVehicleName: body.selectedVehicleName || body.fleetName || undefined,
            tripType,
            packageHours: tripType === TripType.LOCAL ? packageHours : undefined,
            viaStops: resolvedStops,
            stops: resolvedStops,
            passengers: passengerCount,
            luggage: luggageDetails,
            requestCarrier,
            hasCarrier: requestCarrier,
            flightNumber,
            hasPet,
            isPetFriendly: hasPet,
            petType,
            petFee,
            requiresFleetApproval: isPayOnApproval,
            fleetApprovalStatus: isPayOnApproval ? 'PENDING_APPROVAL' : 'NOT_REQUIRED',
            specialRequirements: specialReqs,
            notes: specialReqs,
            advancePaid: isPayOnApproval ? 0 : pricing.advanceAmount,
            advanceDue: pricing.advanceAmount,
            balanceDue: pricing.balanceAmount,
            razorpayOrderId: orderRef,
            passengerName: passengerName ? String(passengerName).trim() : undefined,
            passengerPhone: passengerPhone ? String(passengerPhone).trim() : undefined,
            alternateEmail: alternateEmail ? String(alternateEmail).trim() : (body.alternateEmail ? String(body.alternateEmail).trim() : undefined),
            companyName: companyName ? String(companyName).trim() : (body.companyName ? String(body.companyName).trim() : undefined),
            gstin: gstin ? String(gstin).trim().toUpperCase() : (body.gstin ? String(body.gstin).trim().toUpperCase() : undefined),
            couponCode: couponCode ? String(couponCode).trim().toUpperCase() : undefined,
            couponDiscount: pricing.discount || Number(body.couponDiscount) || 0,
            driverRates: {
              driverBaseRatePerKm: pricing.driverBaseRatePerKm,
              driverExtraKmRate: pricing.driverExtraKmRate,
              driverBaseFare: pricing.driverBaseFare,
              driverExtraKmCharge: pricing.driverExtraKmCharge,
              driverAllowancePayout: pricing.driverAllowancePayout,
              driverNightChargePayout: pricing.driverNightChargePayout,
              driverPayeeAmount: pricing.driverPayeeAmount,
              companyProfit: pricing.companyProfit,
            },
          },
        },
      });

      if (couponCode) {
        recordCouponUsage(String(couponCode)).catch(() => {});
      }

      if (isPayOnApproval) {
        await tx.tripEvent.create({
          data: {
            bookingId: booking.id,
            type: 'FLEET_APPROVAL_REQUESTED',
            payloadJson: {
              category,
              requiresFleetApproval: true,
              advanceAmount: pricing.advanceAmount,
              message: 'Large fleet availability check requested for Tempo Traveller / Force Urbania. Payment deferred until Admin approval.',
            },
          },
        });
      }

      // 4. Create AuditLog
      await tx.auditLog.create({
        data: {
          actorUserId: payload.userId,
          action: 'CREATE_BOOKING',
          entityType: 'Booking',
          entityId: booking.id,
          reason: isPayOnApproval
            ? `Customer requested booking for ${category} (${tripType}${flightNumber ? `, Flight ${flightNumber}` : ''}) for ${passengerCount} travellers. Fleet availability verification required; ₹${pricing.advanceAmount} advance payment deferred until Admin approval.`
            : isPendingOnlineCheckout
            ? `Initiated Razorpay checkout (${category}, ${tripType}) for ₹${advanceAmount} advance (awaiting payment verification).`
            : `Customer booked ${category} (${tripType}${flightNumber ? `, Flight ${flightNumber}` : ''}) for ${passengerCount} passengers (${luggageDetails}) with ₹${advanceAmount} advance paid.`,
        },
      });

      return booking;
    }, {
      maxWait: 10000,
      timeout: 25000,
    });

    const response = NextResponse.json(
      {
        success: true,
        booking: newBooking,
        message: isPendingOnlineCheckout
          ? 'Checkout initiated. Complete payment to confirm booking.'
          : 'Booking created successfully and pending admin dispatch',
      },
      { status: 201 }
    );
    if (isPreVerifiedOnlinePayment) {
      triggerExotelVoiceReminder({
        eventType: 'BOOKING_CONFIRMED',
        bookingId: newBooking.id,
        preferredLanguageOverride: preferredLanguage,
      }).catch(() => {});
    }
    return setCorsHeaders(response);
  } catch (error: any) {
    console.error('Error in POST /api/customer/bookings:', error);
    const res = NextResponse.json(
      { success: false, message: error.message || 'Failed to create booking' },
      { status: 500 }
    );
    return setCorsHeaders(res);
  }
}
