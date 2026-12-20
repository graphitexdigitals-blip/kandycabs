import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@kandy-cabs/db';
import { verifyAuthToken, BookingStatus } from '@kandy-cabs/shared';
import { setCorsHeaders, handleOptions } from '@/lib/cors';
import { RealtimeEvents } from '@/lib/realtime-events';

export const dynamic = 'force-dynamic';

export async function OPTIONS() {
  return handleOptions();
}

export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const { id } = params;
    if (!id) {
      const res = NextResponse.json({ success: false, message: 'Booking ID required' }, { status: 400 });
      return setCorsHeaders(res);
    }

    const booking = await prisma.booking.findFirst({
      where: {
        OR: [{ id }, { humanReadableRef: id }],
      },
      include: {
        payments: true,
        customer: true,
        assignedDriver: true,
      },
    });

    if (!booking) {
      const res = NextResponse.json({ success: false, message: 'Booking not found' }, { status: 404 });
      return setCorsHeaders(res);
    }

    const res = NextResponse.json({ success: true, booking }, { status: 200 });
    return setCorsHeaders(res);
  } catch (error: any) {
    console.error('Error in GET /api/customer/bookings/[id]:', error);
    const res = NextResponse.json(
      { success: false, message: error.message || 'Failed to fetch booking' },
      { status: 500 }
    );
    return setCorsHeaders(res);
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const { id } = params;
    if (!id) {
      const res = NextResponse.json({ success: false, message: 'Booking ID required' }, { status: 400 });
      return setCorsHeaders(res);
    }

    const booking = await prisma.booking.findFirst({
      where: {
        OR: [{ id }, { humanReadableRef: id }],
      },
      include: {
        customer: {
          include: { user: true },
        },
      },
    });

    if (!booking) {
      const res = NextResponse.json({ success: false, message: 'Booking not found' }, { status: 404 });
      return setCorsHeaders(res);
    }

    // Disallow editing ongoing or completed trips
    const nonEditableStatuses: BookingStatus[] = [
      BookingStatus.TRIP_STARTED,
      BookingStatus.TRIP_COMPLETED,
      BookingStatus.CANCELLED,
    ];
    if (nonEditableStatuses.includes(booking.status as BookingStatus)) {
      const res = NextResponse.json(
        {
          success: false,
          message: `Trip cannot be modified in ${booking.status} status. Please contact support.`,
        },
        { status: 400 }
      );
      return setCorsHeaders(res);
    }

    // Try to resolve customer user for audit log
    let actorUserId = booking.customer?.user?.id || null;
    let actorName = booking.customer?.user?.fullName || 'Customer';

    let token = req.cookies.get('kandy_session')?.value;
    if (!token) {
      const authHeader = req.headers.get('authorization');
      if (authHeader && authHeader.startsWith('Bearer ')) {
        token = authHeader.substring(7).trim();
      }
    }

    if (token) {
      try {
        const payload = await verifyAuthToken(token);
        if (payload?.userId) {
          actorUserId = payload.userId;
          const u = await prisma.user.findUnique({ where: { id: payload.userId }, select: { fullName: true } });
          if (u?.fullName) actorName = u.fullName;
        }
      } catch (_) {}
    }

    const body = await req.json().catch(() => ({}));
    const {
      pickupAddress,
      dropAddress,
      scheduledAt,
      notes,
      category,
      fleetId,
      fleetName,
      selectedVehicleName,
      fuelType,
      estimatedFare,
      customerName,
      customerPhone,
      customerEmail,
      alternatePhone,
      companyName,
      gstin,
      passengers,
      luggage,
      luggageDetails,
      hasCarrier,
      hasPet,
      petType,
      isSeniorCitizen,
      isBabyOnBoard,
      isPregnancyFriendly,
      isAccessibilityAssistance,
      needReturnJourney,
      needAirportDrop,
      needAirportPickup,
      flightNumber,
      alternateEmail,
    } = body;

    const changes: string[] = [];
    const dataToUpdate: any = {};

    if (pickupAddress && typeof pickupAddress === 'string' && pickupAddress.trim()) {
      const cleanPickup = pickupAddress.trim();
      if (cleanPickup !== booking.pickupAddress) {
        changes.push(`Pickup changed from "${booking.pickupAddress}" to "${cleanPickup}"`);
        dataToUpdate.pickupAddress = cleanPickup;
      }
    }

    if (dropAddress && typeof dropAddress === 'string' && dropAddress.trim()) {
      const cleanDrop = dropAddress.trim();
      if (cleanDrop !== booking.dropAddress) {
        changes.push(`Drop destination changed from "${booking.dropAddress}" to "${cleanDrop}"`);
        dataToUpdate.dropAddress = cleanDrop;
      }
    }

    if (scheduledAt) {
      const newDate = new Date(scheduledAt);
      if (!isNaN(newDate.getTime())) {
        const oldTime = new Date(booking.scheduledAt).getTime();
        if (Math.abs(oldTime - newDate.getTime()) > 60000) {
          const oldFormatted = new Date(booking.scheduledAt).toLocaleString('en-IN', {
            dateStyle: 'medium',
            timeStyle: 'short',
          });
          const newFormatted = newDate.toLocaleString('en-IN', {
            dateStyle: 'medium',
            timeStyle: 'short',
          });
          changes.push(`Scheduled pickup changed from "${oldFormatted}" to "${newFormatted}"`);
          dataToUpdate.scheduledAt = newDate;
        }
      }
    }

    const createdEvent = await prisma.tripEvent.findFirst({
      where: { bookingId: booking.id, type: 'BOOKING_CREATED' },
      orderBy: { createdAt: 'desc' },
    });
    const prevPayload: any = (createdEvent?.payloadJson as any) || {};
    const nextPayload: any = { ...prevPayload };
    let payloadChanged = false;

    if (selectedVehicleName && String(selectedVehicleName).trim() && selectedVehicleName !== prevPayload.selectedVehicleName) {
      changes.push(`Cab changed from "${prevPayload.selectedVehicleName || prevPayload.fleetName || 'Cab'}" to "${selectedVehicleName}"`);
      nextPayload.selectedVehicleName = selectedVehicleName;
      nextPayload.fleetName = fleetName || selectedVehicleName;
      payloadChanged = true;
    }
    if (category && category !== prevPayload.category) {
      nextPayload.category = category;
      nextPayload.fleetId = fleetId || category;
      payloadChanged = true;
    }
    if (fuelType && fuelType !== prevPayload.fuelType) {
      nextPayload.fuelType = fuelType;
      payloadChanged = true;
    }
    if (typeof estimatedFare === 'number' && estimatedFare > 0 && Math.round(estimatedFare) !== Math.round(Number(booking.estimatedFare || 0))) {
      const newFare = Math.round(estimatedFare);
      changes.push(`Fare updated from ₹${Math.round(Number(booking.estimatedFare || 0))} to ₹${newFare}`);
      dataToUpdate.estimatedFare = newFare;
      dataToUpdate.balanceAmount = Math.max(0, newFare - Math.round(Number(booking.advanceAmount || 0)));
    }
    if (customerName && String(customerName).trim() && customerName.trim() !== prevPayload.customerName) {
      changes.push(`Passenger name updated to "${customerName.trim()}"`);
      nextPayload.customerName = customerName.trim();
      payloadChanged = true;
    }
    if (customerPhone && String(customerPhone).trim() && customerPhone.trim() !== prevPayload.customerPhone) {
      changes.push(`Passenger phone updated to "${customerPhone.trim()}"`);
      nextPayload.customerPhone = customerPhone.trim();
      payloadChanged = true;
    }
    if (customerEmail !== undefined && customerEmail !== prevPayload.customerEmail) {
      nextPayload.customerEmail = customerEmail || null;
      payloadChanged = true;
    }
    if (alternatePhone !== undefined && alternatePhone !== prevPayload.alternatePhone) {
      nextPayload.alternatePhone = alternatePhone || null;
      payloadChanged = true;
    }
    if (companyName !== undefined && companyName !== prevPayload.companyName) {
      nextPayload.companyName = companyName || null;
      payloadChanged = true;
    }
    if (gstin !== undefined && gstin !== prevPayload.gstin) {
      nextPayload.gstin = gstin || null;
      payloadChanged = true;
    }
    if (typeof passengers === 'number' && passengers > 0 && passengers !== prevPayload.passengers) {
      changes.push(`Passengers updated to ${passengers}`);
      nextPayload.passengers = passengers;
      payloadChanged = true;
    }
    if (luggage && luggage !== prevPayload.luggage) {
      nextPayload.luggage = luggage;
      payloadChanged = true;
    }
    if (typeof hasCarrier === 'boolean' && hasCarrier !== Boolean(prevPayload.hasCarrier)) {
      nextPayload.hasCarrier = hasCarrier;
      nextPayload.requestCarrier = hasCarrier;
      payloadChanged = true;
    }
    if (luggageDetails !== undefined && luggageDetails !== prevPayload.luggageDetails) {
      nextPayload.luggageDetails = luggageDetails || null;
      payloadChanged = true;
    }
    if (typeof hasPet === 'boolean' && hasPet !== Boolean(prevPayload.hasPet)) {
      nextPayload.hasPet = hasPet;
      nextPayload.isPetFriendly = hasPet;
      payloadChanged = true;
    }
    if (petType !== undefined && petType !== prevPayload.petType) {
      nextPayload.petType = petType || null;
      payloadChanged = true;
    }
    if (typeof isSeniorCitizen === 'boolean' && isSeniorCitizen !== Boolean(prevPayload.isSeniorCitizen)) {
      nextPayload.isSeniorCitizen = isSeniorCitizen;
      payloadChanged = true;
    }
    if (typeof isBabyOnBoard === 'boolean' && isBabyOnBoard !== Boolean(prevPayload.isBabyOnBoard)) {
      nextPayload.isBabyOnBoard = isBabyOnBoard;
      payloadChanged = true;
    }
    if (typeof isPregnancyFriendly === 'boolean' && isPregnancyFriendly !== Boolean(prevPayload.isPregnancyFriendly)) {
      nextPayload.isPregnancyFriendly = isPregnancyFriendly;
      payloadChanged = true;
    }
    if (
      typeof isAccessibilityAssistance === 'boolean' &&
      isAccessibilityAssistance !== Boolean(prevPayload.isAccessibilityAssistance)
    ) {
      nextPayload.isAccessibilityAssistance = isAccessibilityAssistance;
      payloadChanged = true;
    }
    if (typeof needReturnJourney === 'boolean' && needReturnJourney !== Boolean(prevPayload.needReturnJourney)) {
      nextPayload.needReturnJourney = needReturnJourney;
      payloadChanged = true;
    }
    if (typeof needAirportDrop === 'boolean' && needAirportDrop !== Boolean(prevPayload.needAirportDrop)) {
      nextPayload.needAirportDrop = needAirportDrop;
      payloadChanged = true;
    }
    if (typeof needAirportPickup === 'boolean' && needAirportPickup !== Boolean(prevPayload.needAirportPickup)) {
      nextPayload.needAirportPickup = needAirportPickup;
      payloadChanged = true;
    }
    if (flightNumber !== undefined && flightNumber !== prevPayload.flightNumber) {
      nextPayload.flightNumber = flightNumber || null;
      payloadChanged = true;
    }
    if (alternateEmail !== undefined && alternateEmail !== prevPayload.alternateEmail) {
      nextPayload.alternateEmail = alternateEmail || null;
      payloadChanged = true;
    }

    if (notes && typeof notes === 'string' && notes.trim()) {
      changes.push(`Trip notes: "${notes.trim()}"`);
      nextPayload.notes = notes.trim();
      payloadChanged = true;
    }

    if (changes.length === 0 && !payloadChanged) {
      const res = NextResponse.json({
        success: true,
        message: 'No changes detected',
        booking,
      });
      return setCorsHeaders(res);
    }

    // 1. Update Booking record
    const updatedBooking = Object.keys(dataToUpdate).length > 0
      ? await prisma.booking.update({
          where: { id: booking.id },
          data: dataToUpdate,
          include: {
            customer: true,
            assignedDriver: true,
            payments: true,
          },
        })
      : await prisma.booking.findUnique({
          where: { id: booking.id },
          include: {
            customer: true,
            assignedDriver: true,
            payments: true,
          },
        });

    if (payloadChanged && createdEvent) {
      await prisma.tripEvent.update({
        where: { id: createdEvent.id },
        data: { payloadJson: nextPayload },
      }).catch(() => {});
    }

    const changeSummary = changes.join(' | ') || 'Trip details updated by customer';

    // 2. Create AuditLog entry visible in Admin Audit Trail
    await prisma.auditLog.create({
      data: {
        actorUserId: actorUserId,
        action: 'CUSTOMER_UPDATE_TRIP',
        entityType: 'Booking',
        entityId: booking.id,
        reason: `${actorName} updated trip (${booking.humanReadableRef}): ${changeSummary}`,
      },
    });

    // 3. Create TripEvent record
    await prisma.tripEvent.create({
      data: {
        bookingId: booking.id,
        type: 'CUSTOMER_TRIP_UPDATED',
        payloadJson: {
          actorName,
          actorUserId,
          bookingRef: booking.humanReadableRef,
          changes,
          summary: changeSummary,
          acknowledgedByAdmin: false,
          timestamp: new Date().toISOString(),
        },
      },
    });

    // 4. Notify assigned / dispatched drivers in real-time if already dispatched
    try {
      const dispatches = await prisma.bookingDispatch.findMany({
        where: {
          bookingId: booking.id,
          status: { in: ['PENDING', 'ACCEPTED'] },
        },
        select: { driverId: true },
      });
      const notifyDriverIds = new Set<string>();
      if (booking.assignedDriverId) notifyDriverIds.add(booking.assignedDriverId);
      dispatches.forEach((d) => {
        if (d.driverId) notifyDriverIds.add(d.driverId);
      });
      notifyDriverIds.forEach((driverId) => {
        RealtimeEvents.emitToDriver(driverId, 'TRIP_STATUS', {
          bookingId: booking.id,
          humanReadableRef: booking.humanReadableRef,
          customerTripUpdated: true,
          summary: changeSummary,
          changes,
        });
      });
      RealtimeEvents.emitToAdmin('TRIP_UPDATE_ALERT', {
        bookingId: booking.id,
        humanReadableRef: booking.humanReadableRef,
        actorName,
        summary: changeSummary,
        changes,
      });
      RealtimeEvents.emitToBooking(booking.id, 'BOOKING_STATUS', {
        bookingId: booking.id,
        humanReadableRef: booking.humanReadableRef,
        customerTripUpdated: true,
        summary: changeSummary,
      });
    } catch (rtErr) {
      console.warn('Driver realtime update notify error:', rtErr);
    }

    const res = NextResponse.json(
      {
        success: true,
        message: 'Trip details updated successfully',
        booking: updatedBooking,
        changes,
      },
      { status: 200 }
    );
    return setCorsHeaders(res);
  } catch (error: any) {
    console.error('Error in PATCH /api/customer/bookings/[id]:', error);
    const res = NextResponse.json(
      { success: false, message: error.message || 'Failed to update trip details' },
      { status: 500 }
    );
    return setCorsHeaders(res);
  }
}
