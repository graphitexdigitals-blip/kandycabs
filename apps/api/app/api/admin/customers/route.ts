import { NextRequest, NextResponse } from 'next/server';
import { resolveImageUrlAsync } from '@/lib/resolveImageUrl';
import { prisma } from '@kandy-cabs/db';
import { getAdminSession } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const session = await getAdminSession(req);
    if (!session) {
      return NextResponse.json(
        { error: 'Unauthorized', message: 'Admin privileges required' },
        { status: 401 }
      );
    }

    const { searchParams } = new URL(req.url);
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10));
    const limit = Math.min(100, Math.max(1, parseInt(searchParams.get('limit') || '30', 10)));
    const search = searchParams.get('search')?.trim();
    const skip = (page - 1) * limit;

    const whereClause: any = {
      deletedAt: null,
      user: {
        deletedAt: null,
      },
    };

    if (search) {
      const digitsOnly = search.replace(/\D/g, '');
      whereClause.OR = [
        { email: { contains: search, mode: 'insensitive' } },
        { user: { fullName: { contains: search, mode: 'insensitive' } } },
        { user: { phone: { contains: search, mode: 'insensitive' } } },
        ...(digitsOnly.length >= 4
          ? [{ user: { phone: { contains: digitsOnly } } }]
          : []),
      ];
    }

    const [totalCount, customers, totalCustomersAll, withEmailCount, activeSessionCount, totalBookingsCount] =
      await Promise.all([
        prisma.customer.count({ where: whereClause }),
        prisma.customer.findMany({
          where: whereClause,
          skip,
          take: limit,
          orderBy: { user: { createdAt: 'desc' } },
          include: {
            user: {
              select: {
                id: true,
                phone: true,
                fullName: true,
                roles: true,
                activeDeviceId: true,
                sessionVersion: true,
                createdAt: true,
              },
            },
            bookings: {
              where: { deletedAt: null },
              orderBy: { createdAt: 'desc' },
              select: {
                id: true,
                humanReadableRef: true,
                status: true,
                estimatedFare: true,
                createdAt: true,
              },
            },
          },
        }),
        prisma.customer.count({
          where: { deletedAt: null, user: { deletedAt: null } },
        }),
        prisma.customer.count({
          where: {
            deletedAt: null,
            user: { deletedAt: null },
            email: { not: null },
            NOT: { email: '' },
          },
        }),
        prisma.customer.count({
          where: {
            deletedAt: null,
            user: {
              deletedAt: null,
              activeDeviceId: { not: null },
            },
          },
        }),
        prisma.booking.count({
          where: { deletedAt: null },
        }),
      ]);

    const formatted = await Promise.all(
      customers.map(async (c) => {
        const savedAddresses = (c.savedAddresses as any) || {};
        const rawName = (c.user?.fullName || '').trim();
        const isPlaceholder = ['kandy customer', 'customer'].includes(rawName.toLowerCase());
        const displayName = isPlaceholder ? '' : rawName;

        const totalBookings = c.bookings.length;
        const completedBookings = c.bookings.filter((b) => b.status === 'TRIP_COMPLETED').length;
        const cancelledBookings = c.bookings.filter((b) => b.status === 'CANCELLED').length;
        const totalSpent = c.bookings
          .filter((b) => b.status !== 'CANCELLED')
          .reduce((sum, b) => sum + Number(b.estimatedFare || 0), 0);
        const latestBooking = c.bookings[0] || null;

        const activeDevices: string[] = Array.isArray(savedAddresses?.activeDevices)
          ? savedAddresses.activeDevices
          : [];
        const hasActiveSession =
          activeDevices.length > 0 || Boolean(c.user?.activeDeviceId);
        const resolvedProfilePhoto = savedAddresses?.profilePhoto
          ? (await resolveImageUrlAsync(savedAddresses.profilePhoto)) || savedAddresses.profilePhoto
          : null;

        return {
          id: c.id,
          userId: c.user?.id || '',
          fullName: displayName,
          phone: c.user?.phone || '',
          email: c.email || '',
          preferredLanguage: savedAddresses?.preferredLanguage || 'en',
          profilePhoto: resolvedProfilePhoto,
          hasActiveSession,
          activeDeviceCount: activeDevices.length || (c.user?.activeDeviceId ? 1 : 0),
          sessionVersion: c.user?.sessionVersion || 1,
          roles: c.user?.roles || [],
          joinedAt: c.user?.createdAt ? c.user.createdAt.toISOString() : null,
          totalBookings,
          completedBookings,
          cancelledBookings,
          totalSpent,
          lastBookingRef: latestBooking?.humanReadableRef || null,
          lastBookingStatus: latestBooking?.status || null,
          lastBookingAt: latestBooking?.createdAt ? latestBooking.createdAt.toISOString() : null,
        };
      })
    );

    return NextResponse.json({
      success: true,
      customers: formatted,
      summary: {
        totalCustomers: totalCustomersAll,
        withEmailCount,
        activeSessionCount,
        totalBookingsCount,
      },
      pagination: {
        page,
        limit,
        totalCount,
        totalPages: Math.max(1, Math.ceil(totalCount / limit)),
      },
    });
  } catch (error: any) {
    console.error('Error in GET /api/admin/customers:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Failed to fetch customers' },
      { status: 500 }
    );
  }
}
