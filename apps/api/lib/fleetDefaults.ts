import { prisma, VehicleCategory } from '@kandy-cabs/db';
import { VEHICLE_RATES } from '@kandy-cabs/shared';

export interface FleetCategoryDefaultSpec {
  category: VehicleCategory;
  name: string;
  cngEnabled: boolean;
  petrolEnabled: boolean;
  dieselEnabled: boolean;
  hasCarrier: boolean;
  carrierCapacityText: string | null;
  carrierExcludedCars: string | null;
  carrierExcludedReason: string | null;
  isContactOnly?: boolean;
}

export const CUSTOMER_FLEET_ORDER: VehicleCategory[] = [
  VehicleCategory.HATCHBACK,
  VehicleCategory.SWIFT_DZIRE,
  VehicleCategory.TOYOTA_ETIOS,
  VehicleCategory.SUV_ERTIGA,
  VehicleCategory.SUV_CARENS,
  VehicleCategory.SUV_INNOVA,
  VehicleCategory.SUV_CRYSTA,
  VehicleCategory.TEMPO_TRAVELER,
  VehicleCategory.URBANIA,
];

export const DEFAULT_FLEET_SPECS: FleetCategoryDefaultSpec[] = [
  {
    category: VehicleCategory.HATCHBACK,
    name: 'Sedan – Compact',
    cngEnabled: true,
    petrolEnabled: true,
    dieselEnabled: false,
    hasCarrier: false,
    carrierCapacityText: null,
    carrierExcludedCars: 'Compact Hatchback / Sedan Class (Boot Space Only)',
    carrierExcludedReason: 'No Roof Carrier Allowed (Boot Space Only)',
  },
  {
    category: VehicleCategory.SWIFT_DZIRE,
    name: 'Sedan – Swift Dzire',
    cngEnabled: false,
    petrolEnabled: false,
    dieselEnabled: true,
    hasCarrier: false,
    carrierCapacityText: null,
    carrierExcludedCars: 'Sedan Class (Large Dedicated Boot Trunk - No Roof Carrier)',
    carrierExcludedReason: 'Sedan trunks provide large boot space (No roof carrier needed)',
  },
  {
    category: VehicleCategory.TOYOTA_ETIOS,
    name: 'Sedan – Toyota Etios',
    cngEnabled: false,
    petrolEnabled: false,
    dieselEnabled: true,
    hasCarrier: false,
    carrierCapacityText: null,
    carrierExcludedCars: 'Sedan Class (Large Dedicated Boot Trunk - No Roof Carrier)',
    carrierExcludedReason: 'Sedan trunks provide large boot space (No roof carrier needed)',
  },
  {
    category: VehicleCategory.SUV_ERTIGA,
    name: 'SUV – Ertiga',
    cngEnabled: true,
    petrolEnabled: true,
    dieselEnabled: false,
    hasCarrier: true,
    carrierCapacityText: 'Roof Carrier Available (Up to 60 kg space)',
    carrierExcludedCars: null,
    carrierExcludedReason: null,
  },
  {
    category: VehicleCategory.SUV_CARENS,
    name: 'SUV – Kia Carens',
    cngEnabled: false,
    petrolEnabled: false,
    dieselEnabled: true,
    hasCarrier: true,
    carrierCapacityText: 'Roof Carrier Available (Up to 60 kg space)',
    carrierExcludedCars: null,
    carrierExcludedReason: null,
  },
  {
    category: VehicleCategory.SUV_INNOVA,
    name: 'SUV – Toyota Innova',
    cngEnabled: false,
    petrolEnabled: false,
    dieselEnabled: true,
    hasCarrier: true,
    carrierCapacityText: 'Roof Carrier Available (Up to 60 kg space)',
    carrierExcludedCars: null,
    carrierExcludedReason: null,
  },
  {
    category: VehicleCategory.SUV_CRYSTA,
    name: 'SUV – Innova Crysta',
    cngEnabled: false,
    petrolEnabled: false,
    dieselEnabled: true,
    hasCarrier: true,
    carrierCapacityText: 'Roof Carrier Available (Up to 60 kg space)',
    carrierExcludedCars: null,
    carrierExcludedReason: null,
  },
  {
    category: VehicleCategory.TEMPO_TRAVELER,
    name: 'Tempo Traveller',
    cngEnabled: false,
    petrolEnabled: false,
    dieselEnabled: true,
    hasCarrier: true,
    carrierCapacityText: 'Heavy Roof Carrier Available (Up to 150 kg space)',
    carrierExcludedCars: null,
    carrierExcludedReason: null,
    isContactOnly: true,
  },
  {
    category: VehicleCategory.URBANIA,
    name: 'Force Urbania',
    cngEnabled: false,
    petrolEnabled: false,
    dieselEnabled: true,
    hasCarrier: true,
    carrierCapacityText: 'Spacious Boot & Roof Luggage Space',
    carrierExcludedCars: null,
    carrierExcludedReason: null,
    isContactOnly: true,
  },
];

/**
 * Ensures all 9 customer-facing fleet categories exist in FleetCategory
 * without overwriting any existing rows customized in the Admin Panel.
 */
export async function ensureFleetCategoriesSeeded(): Promise<void> {
  const existing = await prisma.fleetCategory.findMany({
    select: { category: true },
  });
  const existingSet = new Set(existing.map((r: { category: VehicleCategory }) => r.category));

  const missing = DEFAULT_FLEET_SPECS.filter((spec) => !existingSet.has(spec.category)).map((spec) => {
    const conf = VEHICLE_RATES[spec.category as keyof typeof VEHICLE_RATES];
    return {
      category: spec.category,
      name: spec.name || conf?.name || spec.category,
      description: conf?.description || '',
      seatCount: conf?.seats ?? 4,
      luggageCount: conf?.luggage ?? 2,
      cngEnabled: spec.cngEnabled,
      petrolEnabled: spec.petrolEnabled,
      dieselEnabled: spec.dieselEnabled,
      hasCarrier: spec.hasCarrier,
      carrierCapacityText: spec.carrierCapacityText,
      carrierExcludedCars: spec.carrierExcludedCars,
      carrierExcludedReason: spec.carrierExcludedReason,
      isContactOnly: Boolean(spec.isContactOnly),
      isActive: true,
    };
  });

  if (missing.length > 0) {
    await prisma.fleetCategory.createMany({
      data: missing,
      skipDuplicates: true,
    });
  }
}

export function getDefaultFuelFlags(cat: VehicleCategory | string) {
  const spec = DEFAULT_FLEET_SPECS.find((s) => s.category === cat);
  if (spec) {
    return {
      cngEnabled: spec.cngEnabled,
      petrolEnabled: spec.petrolEnabled,
      dieselEnabled: spec.dieselEnabled,
    };
  }
  return {
    cngEnabled: cat === VehicleCategory.HATCHBACK || cat === VehicleCategory.SEDAN || cat === VehicleCategory.SUV,
    petrolEnabled: cat === VehicleCategory.HATCHBACK || cat === VehicleCategory.SUV_ERTIGA,
    dieselEnabled: cat !== VehicleCategory.HATCHBACK && cat !== VehicleCategory.SUV_ERTIGA,
  };
}
