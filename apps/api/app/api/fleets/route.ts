import { NextResponse } from 'next/server';
import { prisma } from '@kandy-cabs/db';
import { ensureFleetCategoriesSeeded } from '@/lib/fleetDefaults';

export const dynamic = 'force-dynamic';

export async function OPTIONS() {
  const res = new NextResponse(null, { status: 200 });
  res.headers.set('Access-Control-Allow-Origin', '*');
  res.headers.set('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.headers.set('Access-Control-Allow-Headers', '*');
  return res;
}

export async function GET() {
  try {
    await ensureFleetCategoriesSeeded();

    const fleetCategories = await prisma.fleetCategory.findMany({
      where: { isActive: true },
      orderBy: [{ seatCount: 'asc' }, { createdAt: 'asc' }],
    });

    const formatted = fleetCategories.map((f: any) => {
      const fuels: string[] = [];
      if (f.cngEnabled) fuels.push('CNG');
      if (f.petrolEnabled) fuels.push('PETROL');
      if (f.dieselEnabled) fuels.push('DIESEL');

      const isContactOnly = Boolean(
        f.isContactOnly ||
        f.category === 'TEMPO_TRAVELER' ||
        f.category === 'URBANIA'
      );

      return {
        id: f.category,
        category: f.category,
        name: f.name,
        description: f.description,
        seatCount: f.seatCount,
        luggageCount: f.luggageCount,
        fuelTypes: fuels,
        cngEnabled: Boolean(f.cngEnabled),
        petrolEnabled: Boolean(f.petrolEnabled),
        dieselEnabled: Boolean(f.dieselEnabled),
        hasCarrier: Boolean(f.hasCarrier),
        carrierCapacityText: f.carrierCapacityText || '',
        carrierExcludedCars: f.carrierExcludedCars || '',
        carrierExcludedReason: f.carrierExcludedReason || '',
        isContactOnly,
        imageUrl: f.imageUrl,
        isActive: f.isActive,
      };
    });

    const res = NextResponse.json({ success: true, fleets: formatted });
    res.headers.set('Access-Control-Allow-Origin', '*');
    return res;
  } catch (error: any) {
    console.error('Error fetching public fleet categories from admin api:', error);
    const res = NextResponse.json(
      { success: false, error: error.message || 'Failed to fetch fleets' },
      { status: 500 }
    );
    res.headers.set('Access-Control-Allow-Origin', '*');
    return res;
  }
}

