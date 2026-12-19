import { prisma } from '@kandy-cabs/db';
import {
  DEFAULT_CHAUFFEUR_ALLOWANCE_CONFIG,
  DEFAULT_NIGHT_CHARGE_SETTINGS,
  FuelType,
  TripType,
  VEHICLE_RATES,
  VehicleCategory,
  calculateTripChauffeurAllowance,
  isNightTimeWindow,
} from '@kandy-cabs/shared';

export interface DriverPayoutOverrides {
  driverBaseRatePerKm?: number;
  driverExtraKmRate?: number;
  driverAllowanceDaily?: number;
  driverNightCharge?: number;
  driverLocalPackage4hrBase?: number;
  driverLocalPackage4hrExtraKmRate?: number;
  driverLocalPackage8hrBase?: number;
  driverLocalPackage8hrExtraKmRate?: number;
  driverLocalPackage12hrBase?: number;
  driverLocalPackage12hrExtraKmRate?: number;
  driverExtraHourRate?: number;
}

export interface ResolvedBookingDriverTariff {
  category: VehicleCategory;
  tripType: TripType;
  fuelType: FuelType;
  ruleKey: string;
  isLocal: boolean;
  packageHours: number;
  includedKm: number;
  bookedDistanceKm: number;
  actualDistanceKm: number;
  billableKm: number;
  extraKm: number;
  extraHours: number;
  driverBaseRatePerKm: number;
  driverPackageBasePrice: number;
  driverExtraKmRate: number;
  driverExtraHourRate: number;
  driverAllowanceDaily: number;
  driverAllowancePolicyTotal: number;
  driverAllowanceSummary: string;
  isDayAllowanceIncluded: boolean;
  configuredNightCharge: number;
  appliedNightCharge: number;
  isNightTrip: boolean;
  computedBasePay: number;
  computedExtraKmPay: number;
  computedExtraHourPay: number;
  /** Vendor Cost = base/package + extraKmPay + extraHourPay + appliedNightCharge (excludes Driver Bata). */
  computedVendorCost: number;
  /** Driver Bata = driverAllowancePolicyTotal */
  computedDriverAllowance: number;
  /** Total Driver Earning = computedVendorCost + computedDriverAllowance */
  computedTotalDriverEarning: number;
}

const optionalNum = (val: unknown): number | undefined => {
  if (val === undefined || val === null || val === '') return undefined;
  const n = Number(val);
  return Number.isFinite(n) ? n : undefined;
};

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

function getEventPayload(booking: any, type: string): Record<string, any> {
  const evt = Array.isArray(booking?.tripEvents)
    ? booking.tripEvents.find((e: any) => e?.type === type)
    : null;
  if (!evt?.payloadJson) return {};
  if (typeof evt.payloadJson === 'string') {
    try {
      return JSON.parse(evt.payloadJson);
    } catch {
      return {};
    }
  }
  return evt.payloadJson as Record<string, any>;
}

function resolvePackageHoursFromBooking(booking: any, createdPayload: Record<string, any>, metaPayload: Record<string, any>): number {
  const explicit = Number(
    createdPayload.packageHours ||
      createdPayload.localRentalHours ||
      metaPayload.packageHours ||
      0
  );
  if (explicit === 4 || explicit === 8 || explicit === 12) return explicit;

  const text = `${booking?.dropAddress || ''} ${createdPayload.notes || ''} ${createdPayload.localPackage || ''} ${metaPayload.notes || ''} ${metaPayload.localPackage || ''}`;
  const hrMatch = text.match(/\b(4|8|12)\s*(?:hr|hrs|hour|hours|_)/i);
  if (hrMatch) return parseInt(hrMatch[1], 10);

  const bookedDistanceKm = Number(booking?.distanceKm || 0);
  if (bookedDistanceKm > 0 && bookedDistanceKm <= 45) return 4;
  if (bookedDistanceKm > 0 && bookedDistanceKm <= 90) return 8;
  return 12;
}

/**
 * Extracts driver payout overrides from a `driver_pricing_rules` map entry.
 */
export function extractDriverPayoutOverrides(
  driverRulesMap: Record<string, any> | null | undefined,
  ruleKey: string
): DriverPayoutOverrides {
  const dRule = (driverRulesMap && driverRulesMap[ruleKey]) || {};
  return {
    driverBaseRatePerKm: optionalNum(dRule.driverBaseRatePerKm),
    driverExtraKmRate: optionalNum(dRule.driverExtraKmRate),
    driverAllowanceDaily: optionalNum(dRule.driverAllowanceDaily),
    driverNightCharge: optionalNum(dRule.driverNightCharge),
    driverLocalPackage4hrBase: optionalNum(dRule.driverLocalPackage4hrBase),
    driverLocalPackage4hrExtraKmRate: optionalNum(dRule.driverLocalPackage4hrExtraKmRate),
    driverLocalPackage8hrBase: optionalNum(dRule.driverLocalPackage8hrBase),
    driverLocalPackage8hrExtraKmRate: optionalNum(dRule.driverLocalPackage8hrExtraKmRate),
    driverLocalPackage12hrBase: optionalNum(dRule.driverLocalPackage12hrBase),
    driverLocalPackage12hrExtraKmRate: optionalNum(dRule.driverLocalPackage12hrExtraKmRate),
    driverExtraHourRate: optionalNum(dRule.driverExtraHourRate),
  };
}

/**
 * Resolves live Pricing & Tariffs driver payout rates and computed amounts for a booking.
 */
export async function resolveBookingDriverTariff(booking: any): Promise<ResolvedBookingDriverTariff> {
  const createdPayload = getEventPayload(booking, 'BOOKING_CREATED');
  const metaPayload = getEventPayload(booking, 'BOOKING_METADATA');
  const completedPayload = getEventPayload(booking, 'TRIP_COMPLETED');

  const category =
    normalizeCategory(booking?.vehicle?.category) ||
    normalizeCategory(createdPayload.category) ||
    normalizeCategory(createdPayload.fleetId) ||
    normalizeCategory(metaPayload.vehicleCategory) ||
    VehicleCategory.SEDAN;

  const tripTypeRaw = String(booking?.tripType || createdPayload.tripType || TripType.ONEWAY).toUpperCase();
  const tripType = (Object.values(TripType).includes(tripTypeRaw as TripType)
    ? tripTypeRaw
    : TripType.ONEWAY) as TripType;

  const defaultFuel =
    category === VehicleCategory.HATCHBACK || category === VehicleCategory.SUV_ERTIGA
      ? FuelType.PETROL
      : FuelType.DIESEL;
  const rawFuel = String(
    booking?.vehicle?.fuelType || createdPayload.fuelType || metaPayload.fuelType || ''
  ).toUpperCase();
  const preferredFuel = (Object.values(FuelType).includes(rawFuel as FuelType)
    ? rawFuel
    : defaultFuel) as FuelType;

  const [exactRule, fallbackRule, fleetRow, driverRulesRow, nightSettingRow, chauffeurSettingRow] = await Promise.all([
    prisma.pricingRule
      .findFirst({ where: { category, tripType, fuelType: preferredFuel, isActive: true } })
      .catch(() => null),
    prisma.pricingRule
      .findFirst({ where: { category, tripType, isActive: true }, orderBy: { updatedAt: 'desc' } })
      .catch(() => null),
    prisma.fleetCategory.findUnique({ where: { category } }).catch(() => null),
    prisma.systemSetting.findUnique({ where: { key: 'driver_pricing_rules' } }).catch(() => null),
    prisma.systemSetting.findUnique({ where: { key: 'night_charge_settings' } }).catch(() => null),
    prisma.systemSetting.findUnique({ where: { key: 'chauffeur_allowance_settings' } }).catch(() => null),
  ]);

  const dbRule = exactRule || fallbackRule;
  const fuelType = (dbRule?.fuelType as FuelType) || preferredFuel;
  const ruleKey = `${category}_${tripType}_${fuelType}`;
  const driverRulesMap = (driverRulesRow?.value as Record<string, any>) || {};
  const overrides = extractDriverPayoutOverrides(driverRulesMap, ruleKey);

  const vehicleConf = VEHICLE_RATES[category] || VEHICLE_RATES[VehicleCategory.SEDAN];
  const custBaseRatePerKm =
    dbRule?.baseRatePerKm !== undefined
      ? Number(dbRule.baseRatePerKm)
      : vehicleConf.perKmRate[fuelType] || vehicleConf.perKmRate[FuelType.DIESEL] || 14;
  const custExtraKmRate =
    dbRule?.extraKmRate !== undefined ? Number(dbRule.extraKmRate) : vehicleConf.extraKmRate;
  const extraKmThreshold =
    dbRule?.extraKmThreshold !== undefined && dbRule.extraKmThreshold !== null && Number(dbRule.extraKmThreshold) > 0
      ? Number(dbRule.extraKmThreshold)
      : undefined;

  const chauffeurConfig = (chauffeurSettingRow?.value as any) || DEFAULT_CHAUFFEUR_ALLOWANCE_CONFIG;
  const nightSettings = (nightSettingRow?.value as any) || DEFAULT_NIGHT_CHARGE_SETTINGS;

  const durationDays = Math.max(1, Number(booking?.durationDays || createdPayload.durationDays || 1));
  const chauffeurCalc = calculateTripChauffeurAllowance({
    tripType,
    category,
    scheduledAt: booking?.scheduledAt || new Date(),
    durationDays,
    config: chauffeurConfig,
  });

  const driverAllowanceDaily =
    overrides.driverAllowanceDaily !== undefined
      ? Number(overrides.driverAllowanceDaily)
      : dbRule?.driverAllowance !== undefined
      ? Number(dbRule.driverAllowance)
      : chauffeurCalc.dayAllowance;

  const isDayAllowanceIncluded = chauffeurCalc.isDayIncluded;
  const driverAllowancePolicyTotal = isDayAllowanceIncluded
    ? overrides.driverAllowanceDaily !== undefined
      ? Math.round(Number(overrides.driverAllowanceDaily) * durationDays)
      : Math.round(chauffeurCalc.totalAllowance)
    : overrides.driverAllowanceDaily !== undefined
    ? Math.round(Number(overrides.driverAllowanceDaily) * (tripType === TripType.LOCAL ? 1 : durationDays))
    : 0;

  const nightStartHour = Number(nightSettings.startHour ?? dbRule?.nightWindowStartHour ?? 22);
  const nightEndHour = Number(nightSettings.endHour ?? dbRule?.nightWindowEndHour ?? 6);
  const tripRuleNightEnabled =
    chauffeurConfig?.rules?.[tripType]?.nightAllowanceEnabled !== false;
  const nightEnabled = nightSettings.enabled !== false && tripRuleNightEnabled;
  const applicableNightTypes: string[] = Array.isArray(nightSettings.applicableTripTypes)
    ? nightSettings.applicableTripTypes.map(String)
    : DEFAULT_NIGHT_CHARGE_SETTINGS.applicableTripTypes.map(String);
  const isNightEligible =
    nightEnabled && (applicableNightTypes.length === 0 || applicableNightTypes.includes(tripType));
  const isNightTrip = Boolean(
    isNightEligible && booking?.scheduledAt && isNightTimeWindow(booking.scheduledAt, nightStartHour, nightEndHour)
  );

  const custNightCharge =
    dbRule?.nightCharge !== undefined ? Number(dbRule.nightCharge) : vehicleConf.nightCharge;
  const configuredNightCharge =
    overrides.driverNightCharge !== undefined
      ? Number(overrides.driverNightCharge)
      : custNightCharge > 0
      ? Math.round(custNightCharge * 0.8)
      : 0;
  const appliedNightCharge = isNightTrip ? Math.round(configuredNightCharge) : 0;

  const driverBaseRatePerKm =
    overrides.driverBaseRatePerKm !== undefined && overrides.driverBaseRatePerKm > 0
      ? Number(overrides.driverBaseRatePerKm)
      : Math.max(8, Math.round(custBaseRatePerKm * 0.77 * 10) / 10);

  const fallbackDriverExtraKmRate =
    overrides.driverExtraKmRate !== undefined && overrides.driverExtraKmRate > 0
      ? Number(overrides.driverExtraKmRate)
      : Math.max(8, Math.round(custExtraKmRate * 0.77 * 10) / 10);

  const bookedDistanceKm = Number(booking?.distanceKm || 0);
  const startOdo = Number(booking?.startingOdometerKm ?? 0);
  const finalOdo = Number(booking?.finalOdometerKm ?? 0);
  const actualDistanceKm =
    startOdo > 0 && finalOdo > startOdo
      ? Math.round((finalOdo - startOdo) * 10) / 10
      : bookedDistanceKm;

  const isLocal = tripType === TripType.LOCAL;
  const packageHours = isLocal ? resolvePackageHoursFromBooking(booking, createdPayload, metaPayload) : 0;

  let includedKm = 0;
  let billableKm = bookedDistanceKm;
  let extraKm = 0;
  let extraHours = 0;
  let driverPackageBasePrice = 0;
  let driverExtraKmRate = fallbackDriverExtraKmRate;
  let driverExtraHourRate =
    overrides.driverExtraHourRate !== undefined && overrides.driverExtraHourRate > 0
      ? Number(overrides.driverExtraHourRate)
      : Number(fleetRow?.extraHourRate || dbRule?.extraHourRate || 150);
  let computedBasePay = 0;
  let computedExtraKmPay = 0;
  let computedExtraHourPay = 0;

  if (isLocal) {
    includedKm =
      packageHours <= 4
        ? Number(fleetRow?.localPackage4hrKm || extraKmThreshold || 40)
        : packageHours <= 8
        ? Number(fleetRow?.localPackage8hrKm || extraKmThreshold || 80)
        : Number(
            fleetRow?.localPackage12hrKm ||
              (fleetRow?.localPackage8hrKm ? Math.round(Number(fleetRow.localPackage8hrKm) * 1.5) : 120)
          );

    const explicitDriverPkgBase =
      packageHours <= 4
        ? overrides.driverLocalPackage4hrBase
        : packageHours <= 8
        ? overrides.driverLocalPackage8hrBase
        : overrides.driverLocalPackage12hrBase;

    const custPkgBase =
      packageHours <= 4
        ? Number(
            fleetRow?.localPackage4hrBase ||
              vehicleConf.localPackages?.find((p) => p.hours === 4)?.basePrice ||
              1400
          )
        : packageHours <= 8
        ? Number(
            fleetRow?.localPackage8hrBase ||
              vehicleConf.localPackages?.find((p) => p.hours === 8)?.basePrice ||
              2600
          )
        : Number(
            fleetRow?.localPackage12hrBase ||
              Math.round(
                Number(
                  fleetRow?.localPackage8hrBase ||
                    vehicleConf.localPackages?.find((p) => p.hours === 8)?.basePrice ||
                    2600
                ) * 1.45
              )
          );

    driverPackageBasePrice =
      explicitDriverPkgBase !== undefined && explicitDriverPkgBase > 0
        ? Math.round(Number(explicitDriverPkgBase))
        : Math.round(custPkgBase * 0.77);

    const explicitPkgExtraKm =
      packageHours <= 4
        ? overrides.driverLocalPackage4hrExtraKmRate
        : packageHours <= 8
        ? overrides.driverLocalPackage8hrExtraKmRate
        : overrides.driverLocalPackage12hrExtraKmRate;

    if (explicitPkgExtraKm !== undefined && explicitPkgExtraKm > 0) {
      driverExtraKmRate = Number(explicitPkgExtraKm);
    }

    const totalUsedKm = actualDistanceKm > 0 ? actualDistanceKm : bookedDistanceKm;
    billableKm = Math.max(includedKm, totalUsedKm);
    extraKm =
      completedPayload.extraKm !== undefined && completedPayload.extraKm !== null
        ? Math.max(0, Number(completedPayload.extraKm))
        : Math.max(0, Math.round((totalUsedKm - includedKm) * 10) / 10);
    extraHours =
      completedPayload.extraHours !== undefined && completedPayload.extraHours !== null
        ? Math.max(0, Number(completedPayload.extraHours))
        : 0;

    computedBasePay = driverPackageBasePrice;
    computedExtraKmPay = Math.round(extraKm * driverExtraKmRate);
    computedExtraHourPay = Math.round(extraHours * driverExtraHourRate);
  } else if (tripType === TripType.ROUND) {
    const dailyMin = extraKmThreshold || vehicleConf.minRoundTripKmPerDay || 250;
    includedKm = durationDays * dailyMin;
    const rawUsedKm = actualDistanceKm > 0 ? actualDistanceKm : bookedDistanceKm;
    billableKm = Math.max(rawUsedKm, includedKm);
    extraKm =
      completedPayload.extraKm !== undefined && completedPayload.extraKm !== null
        ? Math.max(0, Number(completedPayload.extraKm))
        : Math.max(0, Math.round((billableKm - includedKm) * 10) / 10);
    computedBasePay = Math.round(includedKm * driverBaseRatePerKm);
    computedExtraKmPay = Math.round(extraKm * driverExtraKmRate);
  } else {
    const defaultMin =
      tripType === TripType.AIRPORT
        ? 35
        : category === VehicleCategory.URBANIA || category === VehicleCategory.TEMPO_TRAVELER
        ? 150
        : 50;
    const threshold = extraKmThreshold || defaultMin;
    const rawUsedKm = actualDistanceKm > 0 ? actualDistanceKm : bookedDistanceKm;

    if (extraKmThreshold && rawUsedKm > extraKmThreshold) {
      includedKm = extraKmThreshold;
      billableKm = rawUsedKm;
      extraKm =
        completedPayload.extraKm !== undefined && completedPayload.extraKm !== null
          ? Math.max(0, Number(completedPayload.extraKm))
          : Math.round((rawUsedKm - extraKmThreshold) * 10) / 10;
      computedBasePay = Math.round(extraKmThreshold * driverBaseRatePerKm);
      computedExtraKmPay = Math.round(extraKm * driverExtraKmRate);
    } else {
      includedKm = threshold;
      billableKm = Math.max(rawUsedKm, threshold);
      extraKm =
        completedPayload.extraKm !== undefined && completedPayload.extraKm !== null
          ? Math.max(0, Number(completedPayload.extraKm))
          : 0;
      computedBasePay = Math.round(billableKm * driverBaseRatePerKm);
      computedExtraKmPay = Math.round(extraKm * driverExtraKmRate);
    }
  }

  const computedVendorCost = Math.round(
    computedBasePay + computedExtraKmPay + computedExtraHourPay + appliedNightCharge
  );
  const computedDriverAllowance = Math.round(driverAllowancePolicyTotal);
  const computedTotalDriverEarning = computedVendorCost + computedDriverAllowance;

  return {
    category,
    tripType,
    fuelType,
    ruleKey,
    isLocal,
    packageHours,
    includedKm,
    bookedDistanceKm,
    actualDistanceKm,
    billableKm,
    extraKm,
    extraHours,
    driverBaseRatePerKm,
    driverPackageBasePrice,
    driverExtraKmRate,
    driverExtraHourRate,
    driverAllowanceDaily,
    driverAllowancePolicyTotal,
    driverAllowanceSummary: chauffeurCalc.summaryText,
    isDayAllowanceIncluded,
    configuredNightCharge: Math.round(configuredNightCharge),
    appliedNightCharge,
    isNightTrip,
    computedBasePay,
    computedExtraKmPay,
    computedExtraHourPay,
    computedVendorCost,
    computedDriverAllowance,
    computedTotalDriverEarning,
  };
}
