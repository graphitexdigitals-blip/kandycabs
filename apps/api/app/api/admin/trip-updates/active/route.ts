import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@kandy-cabs/db';
import { getAdminSession } from '@/lib/auth';
import { setCorsHeaders, handleOptions } from '@/lib/cors';

export const dynamic = 'force-dynamic';

export async function OPTIONS() {
  return handleOptions();
}

export async function GET(req: NextRequest) {
  try {
    const admin = await getAdminSession(req);
    if (!admin) {
      return setCorsHeaders(NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 }));
    }

    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const events = await prisma.tripEvent.findMany({
      where: {
        type: 'CUSTOMER_TRIP_UPDATED',
        createdAt: { gte: since },
      },
      orderBy: { createdAt: 'desc' },
      take: 25,
      include: {
        booking: {
          select: {
            id: true,
            humanReadableRef: true,
            status: true,
            assignedDriverId: true,
            pickupAddress: true,
            dropAddress: true,
            scheduledAt: true,
            customer: {
              include: { user: { select: { fullName: true, phone: true } } },
            },
            assignedDriver: {
              include: { user: { select: { fullName: true, phone: true } } },
            },
          },
        },
      },
    });

    const updates = events
      .filter((ev) => {
        const p: any = ev.payloadJson || {};
        return p.acknowledgedByAdmin === false;
      })
      .map((ev) => {
        const p: any = ev.payloadJson || {};
        return {
          eventId: ev.id,
          bookingId: ev.bookingId,
          bookingRef: p.bookingRef || ev.booking?.humanReadableRef || ev.bookingId,
          bookingStatus: ev.booking?.status || 'PENDING',
          driverAssigned: Boolean(ev.booking?.assignedDriverId),
          driverName: ev.booking?.assignedDriver?.user?.fullName || null,
          customerName: p.actorName || ev.booking?.customer?.user?.fullName || 'Customer',
          customerPhone: ev.booking?.customer?.user?.phone || '',
          pickupAddress: ev.booking?.pickupAddress || '',
          dropAddress: ev.booking?.dropAddress || '',
          scheduledAt: ev.booking?.scheduledAt || null,
          summary: p.summary || 'Trip details updated by customer',
          changes: Array.isArray(p.changes) ? p.changes : [],
          updatedAt: ev.createdAt,
        };
      });

    return setCorsHeaders(NextResponse.json({ success: true, updates }, { status: 200 }));
  } catch (error: any) {
    console.error('Error in GET /api/admin/trip-updates/active:', error);
    return setCorsHeaders(
      NextResponse.json({ success: false, message: error.message || 'Failed to load trip updates' }, { status: 500 })
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const admin = await getAdminSession(req);
    if (!admin) {
      return setCorsHeaders(NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 }));
    }

    const body = await req.json().catch(() => ({}));
    const { eventId } = body;
    if (!eventId) {
      return setCorsHeaders(NextResponse.json({ success: false, message: 'eventId required' }, { status: 400 }));
    }

    const ev = await prisma.tripEvent.findUnique({ where: { id: String(eventId) } });
    if (!ev) {
      return setCorsHeaders(NextResponse.json({ success: false, message: 'Event not found' }, { status: 404 }));
    }

    const prev: any = ev.payloadJson || {};
    await prisma.tripEvent.update({
      where: { id: ev.id },
      data: {
        payloadJson: {
          ...prev,
          acknowledgedByAdmin: true,
          acknowledgedAt: new Date().toISOString(),
        },
      },
    });

    return setCorsHeaders(NextResponse.json({ success: true }, { status: 200 }));
  } catch (error: any) {
    console.error('Error in POST /api/admin/trip-updates/active:', error);
    return setCorsHeaders(
      NextResponse.json({ success: false, message: error.message || 'Failed to acknowledge update' }, { status: 500 })
    );
  }
}
