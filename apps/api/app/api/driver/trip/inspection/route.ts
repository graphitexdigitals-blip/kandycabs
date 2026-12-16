import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@kandy-cabs/db';
import { getDriverSession } from '@/lib/driver-auth';
import { setCorsHeaders, handleOptions } from '@/lib/cors';
import { uploadTripPhoto } from '@/lib/supabase-storage';
import { isCoordinateFallback, reverseGeocodeCoordinates } from '@/lib/web/geocoding';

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
    const { bookingId, vehicleInspectionPhotos, photoLocations } = body;

    if (!bookingId || !Array.isArray(vehicleInspectionPhotos)) {
      const res = NextResponse.json(
        { success: false, message: 'Booking ID and vehicleInspectionPhotos array are required' },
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

    const storedPhotos = await Promise.all(
      vehicleInspectionPhotos.map(async (item: any, idx: number) => {
        if (!item || typeof item !== 'string') return item;
        if (item.startsWith('data:')) {
          try {
            return await uploadTripPhoto({
              bookingId,
              category: 'inspection',
              customName: idx === 0 ? 'driver_selfie' : `inspection_${idx}`,
              imageBase64OrUri: item,
            });
          } catch (_) {
            return item;
          }
        }
        return item;
      })
    );

    const updatedBooking = await prisma.booking.update({
      where: { id: bookingId },
      data: {
        vehicleInspectionPhotos: storedPhotos,
      },
    });

    let resolvedPhotoLocations: any = Array.isArray(photoLocations) ? photoLocations : null;
    if (Array.isArray(photoLocations) && photoLocations.length > 0) {
      resolvedPhotoLocations = [];
      for (const item of photoLocations) {
        if (!item || typeof item !== 'object') {
          resolvedPhotoLocations.push(item);
          continue;
        }
        const nLat = typeof item.lat === 'number' ? item.lat : parseFloat(String(item.lat));
        const nLng = typeof item.lng === 'number' ? item.lng : parseFloat(String(item.lng));
        const existingAddr = typeof item.address === 'string' ? item.address.trim() : '';
        if (
          Number.isFinite(nLat) &&
          Number.isFinite(nLng) &&
          !(nLat === 0 && nLng === 0) &&
          (!existingAddr || isCoordinateFallback(existingAddr))
        ) {
          const { address } = await reverseGeocodeCoordinates(nLat, nLng).catch(() => ({
            address: '',
          }));
          resolvedPhotoLocations.push({
            ...item,
            address: address && !isCoordinateFallback(address) ? address : existingAddr || undefined,
          });
        } else {
          resolvedPhotoLocations.push(item);
        }
      }
    }

    await prisma.tripEvent.create({
      data: {
        bookingId,
        type: 'INSPECTION_SUBMITTED',
        payloadJson: {
          driverId: session.driverId,
          photosCount: vehicleInspectionPhotos.length,
          photoLocations: resolvedPhotoLocations,
          timestamp: new Date().toISOString(),
        },
      },
    });

    await prisma.auditLog.create({
      data: {
        actorUserId: session.userId,
        action: 'DRIVER_INSPECTION_UPLOADED',
        entityType: 'Booking',
        entityId: bookingId,
        reason: `Driver uploaded ${vehicleInspectionPhotos.length} vehicle inspection photos for trip start`,
      },
    });

    const res = NextResponse.json(
      {
        success: true,
        message: 'Vehicle inspection photos saved successfully',
        booking: updatedBooking,
      },
      { status: 200 }
    );
    return setCorsHeaders(res);
  } catch (error: any) {
    console.error('Error in POST /api/driver/trip/inspection:', error);
    const res = NextResponse.json(
      { success: false, message: error.message || 'Failed to save vehicle inspection photos' },
      { status: 500 }
    );
    return setCorsHeaders(res);
  }
}
