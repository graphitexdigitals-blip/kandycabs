import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@kandy-cabs/db';
import { BookingStatus } from '@kandy-cabs/shared';
import { notifyDriver } from '@/lib/push-notifications';

export const dynamic = 'force-dynamic';

let isReminderCronRunning = false;

/**
 * Automated Start-Trip Reminder Cron.
 * Scans upcoming DRIVER_ACCEPTED / DISPATCHED bookings scheduled within the next 30 minutes
 * and sends a one-time push + in-app popup reminder to the assigned driver.
 */
export async function GET(req: NextRequest) {
  if (isReminderCronRunning) {
    return NextResponse.json({ success: false, message: 'Reminder cron already running' }, { status: 409 });
  }

  isReminderCronRunning = true;
  try {
    const authHeader = req.headers.get('authorization');
    const cronSecret = process.env.CRON_SECRET;
    if (
      (process.env.NODE_ENV === 'production' && !cronSecret) ||
      (cronSecret && authHeader !== `Bearer ${cronSecret}`)
    ) {
      return NextResponse.json({ success: false, error: 'Unauthorized cron caller' }, { status: 401 });
    }

    const now = new Date();
    const in35Min = new Date(now.getTime() + 35 * 60 * 1000);

    const upcomingBookings = await prisma.booking.findMany({
      where: {
        deletedAt: null,
        assignedDriverId: { not: null },
        status: { in: [BookingStatus.DRIVER_ACCEPTED, BookingStatus.DISPATCHED] },
        scheduledAt: { gte: now, lte: in35Min },
      },
      select: {
        id: true,
        humanReadableRef: true,
        assignedDriverId: true,
        pickupAddress: true,
        scheduledAt: true,
        tripEvents: {
          where: { type: 'START_TRIP_REMINDER_SENT' },
          take: 1,
          select: { id: true },
        },
      },
    });

    const sentBookingRefs: string[] = [];

    for (const b of upcomingBookings) {
      if (!b.assignedDriverId || b.tripEvents.length > 0) continue;

      const minsLeft = Math.max(1, Math.round((new Date(b.scheduledAt).getTime() - now.getTime()) / 60000));
      const pickupShort = (b.pickupAddress || 'Pickup').split(',')[0].trim();

      await notifyDriver({
        driverId: b.assignedDriverId,
        title: `Start Trip Reminder (${minsLeft} min)`,
        body: `Booking ${b.humanReadableRef} pickup at ${pickupShort} starts in ${minsLeft} min. Please head to pickup!`,
        category: 'TRIP_REMINDER',
        channelId: 'driver-trips',
        data: { bookingId: b.id, bookingRef: b.humanReadableRef },
      });

      await prisma.tripEvent.create({
        data: {
          bookingId: b.id,
          type: 'START_TRIP_REMINDER_SENT',
          payloadJson: {
            driverId: b.assignedDriverId,
            minsLeft,
            sentAt: now.toISOString(),
          },
        },
      });

      sentBookingRefs.push(b.humanReadableRef);
    }

    return NextResponse.json({
      success: true,
      checkedCount: upcomingBookings.length,
      remindersSent: sentBookingRefs.length,
      bookings: sentBookingRefs,
    });
  } catch (err: any) {
    console.error('[CronTripReminders] Error:', err);
    return NextResponse.json(
      { success: false, message: err?.message || 'Failed to run trip reminders' },
      { status: 500 }
    );
  } finally {
    isReminderCronRunning = false;
  }
}
