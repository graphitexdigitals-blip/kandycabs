import { prisma } from '@kandy-cabs/db';
import { TripType, VehicleCategory } from '@kandy-cabs/shared';
import { extractDriverPayoutOverrides } from '@/lib/driver-pricing';

export interface LocalOverageResult {
  isLocalTrip: boolean;
  packageHours: number;
  elapsedMinutes: number;
  extraHours: number;
  extraHourRate: number;
  extraHourCharge: number;
  extraKmRate: number;
  driverExtraHourRate: number | null;
  driverExtraKmRate: number | null;
}

const VALID_CATEGORIES = new Set<string>(Object.values(VehicleCategory));

function normalizeCategory(raw?: string | null): VehicleCategory | undefined {
  if (!raw) return undefined;
  const upper = String(raw).toUpperCase().trim();
  if (VALID_CATEGORIES.has(upper)) return upper as VehicleCategory;
  if (upper.includes('ETIOS')) return VehicleCategory.TOYOTA_ETIOS;
  if (upper.includes('DZIRE')) return VehicleCategory.SWIFT_DZIRE;
  if (upper.includes('ERTIGA')) return VehicleCategory.SUV_ERTIGA;
  if (upper.includes('CARENS')) return VehicleCategory.SUV_CARENS;
  if (upper.includes('CRYSTA')) return VehicleCategory.SUV_CRYSTA;
  if (upper.includes('INNOVA')) return VehicleCategory.SUV_INNOVA;
  if (upper.includes('URBANIA')) return VehicleCategory.URBANIA;
  if (upper.includes('TEMPO')) return VehicleCategory.TEMPO_TRAVELER;
  if (upper.includes('HATCH')) return VehicleCategory.HATCHBACK;
  if (upper.includes('SEDAN')) return VehicleCategory.SEDAN;
  if (upper.includes('SUV')) return VehicleCategory.SUV;
  return undefined;
}

function getTripPayload(booking: any, type: string): Record<string, any> {
  const evt = Array.isArray(booking?.tripEvents)
    ? booking.tripEvents.find((e: any) => e?.type === type)
    : null;
  return (evt?.payloadJson as Record<string, any>) || {};
}

export function resolveLocalPackageHours(booking: any): number {
  const createdPayload = getTripPayload(booking, 'BOOKING_CREATED');
  const metaPayload = getTripPayload(booking, 'BOOKING_METADATA');

  const explicit = Number(
    createdPayload.packageHours ||
      createdPayload.localRentalHours ||
      metaPayload.packageHours ||
      0
  );
  if (explicit === 4 || explicit === 8 || explicit === 12) {
    return explicit;
  }

  const text = `${booking?.dropAddress || ''} ${createdPayload.notes || ''} ${
    createdPayload.localPackage || ''
  } ${metaPayload.notes || ''} ${metaPayload.localPackage || ''}`;
  const hrMatch = text.match(/\b(4|8|12)\s*(?:hr|hrs|hour|hours|_)/i);
  if (hrMatch) {
    return parseInt(hrMatch[1], 10);
  }

  const bookedDistanceKm = Number(booking?.distanceKm || 0);
  if (bookedDistanceKm > 0 && bookedDistanceKm <= 45) return 4;
  if (bookedDistanceKm > 0 && bookedDistanceKm <= 90) return 8;
  return 12;
}

export async function resolveLocalPricingRates(
  booking: any,
  packageHours: number,
  fallbackExtraKmRate: number
): Promise<{
  extraHourRate: number;
  extraKmRate: number;
  driverExtraHourRate: number | null;
  driverExtraKmRate: number | null;
}> {
  const createdPayload = getTripPayload(booking, 'BOOKING_CREATED');
  const metaPayload = getTripPayload(booking, 'BOOKING_METADATA');

  const vehicleCategory =
    normalizeCategory(booking?.vehicle?.category) ||
    normalizeCategory(createdPayload.category) ||
    normalizeCategory(createdPayload.fleetId) ||
    normalizeCategory(metaPayload.vehicleCategory);

  const [localRule, fleetRow, driverRulesRow] = await Promise.all([
    vehicleCategory
      ? prisma.pricingRule
          .findFirst({
            where: {
              category: vehicleCategory,
              tripType: booking?.tripType || TripType.LOCAL,
              isActive: true,
            },
            orderBy: { updatedAt: 'desc' },
          })
          .catch(() => null)
      : Promise.resolve(null),
    vehicleCategory
      ? prisma.fleetCategory
          .findUnique({
            where: { category: vehicleCategory },
          })
          .catch(() => null)
      : Promise.resolve(null),
    prisma.systemSetting
      .findUnique({ where: { key: 'driver_pricing_rules' } })
      .catch(() => null),
  ]);

  const ruleHourRate =
    localRule?.extraHourRate !== null && localRule?.extraHourRate !== undefined
      ? Number(localRule.extraHourRate)
      : null;
  const fleetHourRate =
    fleetRow?.extraHourRate !== null && fleetRow?.extraHourRate !== undefined
      ? Number(fleetRow.extraHourRate)
      : null;

  const extraHourRate =
    ruleHourRate && ruleHourRate > 0
      ? ruleHourRate
      : fleetHourRate && fleetHourRate > 0
      ? fleetHourRate
      : 150;

  const pkgKmRate =
    packageHours <= 4
      ? localRule?.localPackage4hrExtraKmRate ??
        fleetRow?.localPackage4hrExtraKmRate ??
        localRule?.extraKmRate
      : packageHours <= 8
      ? localRule?.localPackage8hrExtraKmRate ??
        fleetRow?.localPackage8hrExtraKmRate ??
        localRule?.extraKmRate
      : localRule?.localPackage12hrExtraKmRate ??
        fleetRow?.localPackage12hrExtraKmRate ??
        localRule?.extraKmRate;

  const extraKmRate =
    pkgKmRate !== null && pkgKmRate !== undefined && Number(pkgKmRate) > 0
      ? Number(pkgKmRate)
      : fallbackExtraKmRate;

  const driverRulesMap = (driverRulesRow?.value as Record<string, any>) || {};
  const fuelCandidate = String(
    booking?.vehicle?.fuelType || localRule?.fuelType || 'DIESEL'
  ).toUpperCase();
  const tripTypeStr = String(booking?.tripType || TripType.LOCAL).toUpperCase();
  const dOverride = vehicleCategory
    ? extractDriverPayoutOverrides(
        driverRulesMap,
        `${vehicleCategory}_${tripTypeStr}_${fuelCandidate}`
      )
    : {};

  const driverExtraHourRate =
    dOverride.driverExtraHourRate !== undefined && dOverride.driverExtraHourRate > 0
      ? dOverride.driverExtraHourRate
      : null;

  const pkgDriverKm =
    packageHours <= 4
      ? dOverride.driverLocalPackage4hrExtraKmRate ?? dOverride.driverExtraKmRate
      : packageHours <= 8
      ? dOverride.driverLocalPackage8hrExtraKmRate ?? dOverride.driverExtraKmRate
      : dOverride.driverLocalPackage12hrExtraKmRate ?? dOverride.driverExtraKmRate;

  const driverExtraKmRate =
    pkgDriverKm !== undefined && pkgDriverKm > 0 ? pkgDriverKm : null;

  return { extraHourRate, extraKmRate, driverExtraHourRate, driverExtraKmRate };
}

/**
 * Calculates Local Rental overtime charges using Admin PricingRule / FleetCategory rates,
 * applying a 15-minute grace period and rounding overtime up to full hours.
 */
export async function calculateLocalOverage(params: {
  booking: any;
  completedAt: Date;
  fallbackExtraKmRate: number;
}): Promise<LocalOverageResult> {
  const { booking, completedAt, fallbackExtraKmRate } = params;
  const isLocalTrip = String(booking?.tripType || '').toUpperCase() === 'LOCAL';

  if (!isLocalTrip) {
    return {
      isLocalTrip: false,
      packageHours: 0,
      elapsedMinutes: 0,
      extraHours: 0,
      extraHourRate: 0,
      extraHourCharge: 0,
      extraKmRate: fallbackExtraKmRate,
      driverExtraHourRate: null,
      driverExtraKmRate: null,
    };
  }

  const packageHours = resolveLocalPackageHours(booking);
  const { extraHourRate, extraKmRate, driverExtraHourRate, driverExtraKmRate } =
    await resolveLocalPricingRates(booking, packageHours, fallbackExtraKmRate);

  const startedEvt = Array.isArray(booking?.tripEvents)
    ? booking.tripEvents.find((e: any) => e?.type === 'TRIP_STARTED')
    : null;
  const startedAt = booking?.actualStartedAt
    ? new Date(booking.actualStartedAt)
    : startedEvt?.createdAt
    ? new Date(startedEvt.createdAt)
    : booking?.scheduledAt
    ? new Date(booking.scheduledAt)
    : completedAt;

  const elapsedMinutes = Math.max(
    0,
    Math.round((completedAt.getTime() - startedAt.getTime()) / 60000)
  );
  const extraMinutes = Math.max(0, elapsedMinutes - packageHours * 60);
  // 15-minute grace period: extra hours start counting after the 15-minute grace ends
  const extraHours = extraMinutes > 15 ? Math.ceil((extraMinutes - 15) / 60) : 0;
  const extraHourCharge = Math.round(extraHours * extraHourRate);

  return {
    isLocalTrip: true,
    packageHours,
    elapsedMinutes,
    extraHours,
    extraHourRate,
    extraHourCharge,
    extraKmRate,
    driverExtraHourRate,
    driverExtraKmRate,
  };
}
