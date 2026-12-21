import { VehicleCategory, FuelType, TripType } from '../types';
import {
  VehicleRateConfig,
  PricingCalculationInput,
  PricingBreakdown,
} from './types';
import {
  getAirportFareForVehicle,
  DEFAULT_NIGHT_CHARGE_SETTINGS,
} from './airportRoutes';
import {
  calculateTripChauffeurAllowance,
  DEFAULT_CHAUFFEUR_ALLOWANCE_CONFIG,
  isNightChauffeurWindow,
} from './chauffeurAllowance';

export const VEHICLE_RATES: Record<VehicleCategory, VehicleRateConfig> = {
  [VehicleCategory.HATCHBACK]: {
    category: VehicleCategory.HATCHBACK,
    name: 'Swift or equivalent',
    description: 'Swift, WagonR, Tiago or equivalent',
    seats: 4,
    luggage: 2,
    perKmRate: {
      [FuelType.CNG]: 11.0,
      [FuelType.PETROL]: 12.0,
      [FuelType.DIESEL]: 13.0,
    },
    extraKmRate: 13.0,
    driverAllowancePerDay: 300.0,
    nightCharge: 250.0,
    minRoundTripKmPerDay: 300,
    localPackages: [
      { hours: 4, km: 40, basePrice: 1000 },
      { hours: 8, km: 80, basePrice: 1800 },
    ],
  },
  [VehicleCategory.SEDAN]: {
    category: VehicleCategory.SEDAN,
    name: 'Dzire or equivalent',
    description: 'Dzire, Etios, Amaze or equivalent',
    seats: 4,
    luggage: 3,
    perKmRate: {
      [FuelType.CNG]: 13.0,
      [FuelType.PETROL]: 14.0,
      [FuelType.DIESEL]: 15.0,
    },
    extraKmRate: 15.0,
    driverAllowancePerDay: 350.0,
    nightCharge: 250.0,
    minRoundTripKmPerDay: 300,
    localPackages: [
      { hours: 4, km: 40, basePrice: 1200 },
      { hours: 8, km: 80, basePrice: 2200 },
    ],
  },
  [VehicleCategory.SUV]: {
    category: VehicleCategory.SUV,
    name: 'Ertiga or equivalent',
    description: 'Ertiga, Triber, Carens or equivalent',
    seats: 6,
    luggage: 4,
    perKmRate: {
      [FuelType.CNG]: 16.0,
      [FuelType.PETROL]: 17.0,
      [FuelType.DIESEL]: 18.0,
    },
    extraKmRate: 19.0,
    driverAllowancePerDay: 400.0,
    nightCharge: 300.0,
    minRoundTripKmPerDay: 300,
    localPackages: [
      { hours: 4, km: 40, basePrice: 1600 },
      { hours: 8, km: 80, basePrice: 2800 },
    ],
  },
  [VehicleCategory.SUV_PREMIUM]: {
    category: VehicleCategory.SUV_PREMIUM,
    name: 'Innova Crysta or equivalent',
    description: 'Innova Crysta, Safari or equivalent',
    seats: 7,
    luggage: 5,
    perKmRate: {
      [FuelType.CNG]: 22.0,
      [FuelType.PETROL]: 23.0,
      [FuelType.DIESEL]: 24.0,
    },
    extraKmRate: 25.0,
    driverAllowancePerDay: 500.0,
    nightCharge: 350.0,
    minRoundTripKmPerDay: 300,
    localPackages: [
      { hours: 4, km: 40, basePrice: 2200 },
      { hours: 8, km: 80, basePrice: 3800 },
    ],
  },
  [VehicleCategory.TEMPO_TRAVELER]: {
    category: VehicleCategory.TEMPO_TRAVELER,
    name: 'Tempo Traveller or equivalent',
    description: 'Force Traveller luxury group carrier',
    seats: 12,
    luggage: 10,
    perKmRate: {
      [FuelType.CNG]: 28.0,
      [FuelType.PETROL]: 29.0,
      [FuelType.DIESEL]: 30.0,
    },
    extraKmRate: 32.0,
    driverAllowancePerDay: 600.0,
    nightCharge: 500.0,
    minRoundTripKmPerDay: 300,
    localPackages: [
      { hours: 4, km: 40, basePrice: 3000 },
      { hours: 8, km: 80, basePrice: 5500 },
    ],
  },
  [VehicleCategory.SWIFT_DZIRE]: {
    category: VehicleCategory.SWIFT_DZIRE,
    name: 'Sedan – Swift Dzire',
    description: 'Maruti Suzuki Dzire or equivalent',
    seats: 4,
    luggage: 3,
    perKmRate: {
      [FuelType.CNG]: 12.0,
      [FuelType.PETROL]: 13.0,
      [FuelType.DIESEL]: 13.0,
    },
    extraKmRate: 15.0,
    driverAllowancePerDay: 300.0,
    nightCharge: 250.0,
    minRoundTripKmPerDay: 300,
    localPackages: [
      { hours: 4, km: 40, basePrice: 1200 },
      { hours: 8, km: 80, basePrice: 2200 },
    ],
  },
  [VehicleCategory.TOYOTA_ETIOS]: {
    category: VehicleCategory.TOYOTA_ETIOS,
    name: 'Sedan – Toyota Etios',
    description: 'Toyota Etios Diesel with Large Boot Space',
    seats: 4,
    luggage: 4,
    perKmRate: {
      [FuelType.CNG]: 13.0,
      [FuelType.PETROL]: 14.0,
      [FuelType.DIESEL]: 14.0,
    },
    extraKmRate: 15.0,
    driverAllowancePerDay: 350.0,
    nightCharge: 250.0,
    minRoundTripKmPerDay: 300,
    localPackages: [
      { hours: 4, km: 40, basePrice: 1200 },
      { hours: 8, km: 80, basePrice: 2200 },
    ],
  },
  [VehicleCategory.SUV_ERTIGA]: {
    category: VehicleCategory.SUV_ERTIGA,
    name: 'SUV – Ertiga',
    description: 'Maruti Suzuki Ertiga or equivalent',
    seats: 6,
    luggage: 4,
    perKmRate: {
      [FuelType.CNG]: 16.0,
      [FuelType.PETROL]: 17.0,
      [FuelType.DIESEL]: 18.0,
    },
    extraKmRate: 19.0,
    driverAllowancePerDay: 400.0,
    nightCharge: 300.0,
    minRoundTripKmPerDay: 300,
    localPackages: [
      { hours: 4, km: 40, basePrice: 1600 },
      { hours: 8, km: 80, basePrice: 2800 },
    ],
  },
  [VehicleCategory.SUV_CARENS]: {
    category: VehicleCategory.SUV_CARENS,
    name: 'SUV – Kia Carens',
    description: 'Kia Carens Diesel Luxury 6+1',
    seats: 6,
    luggage: 4,
    perKmRate: {
      [FuelType.CNG]: 17.0,
      [FuelType.PETROL]: 18.0,
      [FuelType.DIESEL]: 18.0,
    },
    extraKmRate: 20.0,
    driverAllowancePerDay: 450.0,
    nightCharge: 300.0,
    minRoundTripKmPerDay: 300,
    localPackages: [
      { hours: 4, km: 40, basePrice: 1800 },
      { hours: 8, km: 80, basePrice: 3200 },
    ],
  },
  [VehicleCategory.SUV_INNOVA]: {
    category: VehicleCategory.SUV_INNOVA,
    name: 'SUV – Toyota Innova',
    description: 'Toyota Innova Diesel 7+1 Touring',
    seats: 7,
    luggage: 5,
    perKmRate: {
      [FuelType.CNG]: 18.0,
      [FuelType.PETROL]: 19.0,
      [FuelType.DIESEL]: 19.0,
    },
    extraKmRate: 22.0,
    driverAllowancePerDay: 500.0,
    nightCharge: 350.0,
    minRoundTripKmPerDay: 300,
    localPackages: [
      { hours: 4, km: 40, basePrice: 2000 },
      { hours: 8, km: 80, basePrice: 3500 },
    ],
  },
  [VehicleCategory.SUV_CRYSTA]: {
    category: VehicleCategory.SUV_CRYSTA,
    name: 'SUV – Innova Crysta',
    description: 'Toyota Innova Crysta Diesel Luxury VIP',
    seats: 7,
    luggage: 5,
    perKmRate: {
      [FuelType.CNG]: 20.0,
      [FuelType.PETROL]: 21.0,
      [FuelType.DIESEL]: 20.0,
    },
    extraKmRate: 25.0,
    driverAllowancePerDay: 500.0,
    nightCharge: 350.0,
    minRoundTripKmPerDay: 300,
    localPackages: [
      { hours: 4, km: 40, basePrice: 2200 },
      { hours: 8, km: 80, basePrice: 3800 },
    ],
  },
  [VehicleCategory.URBANIA]: {
    category: VehicleCategory.URBANIA,
    name: 'Force Urbania',
    description: '10/13/17 Seater Force Urbania AC Luxury Van',
    seats: 17,
    luggage: 10,
    perKmRate: {
      [FuelType.CNG]: 28.0,
      [FuelType.PETROL]: 30.0,
      [FuelType.DIESEL]: 32.0,
    },
    extraKmRate: 32.0,
    driverAllowancePerDay: 650.0,
    nightCharge: 500.0,
    minRoundTripKmPerDay: 300,
    localPackages: [
      { hours: 4, km: 40, basePrice: 3500 },
      { hours: 8, km: 80, basePrice: 6500 },
    ],
  },
};

/**
 * Checks if a given timestamp falls in the night window (default 10:00 PM to 6:00 AM)
 */
export function isNightTimeWindow(
  date: Date | string,
  startHour: number = 22,
  endHour: number = 6
): boolean {
  const d = new Date(date);
  const hours = d.getHours();
  if (startHour > endHour) {
    return hours >= startHour || hours < endHour;
  }
  return hours >= startHour && hours < endHour;
}

/**
 * Server-authoritative pure pricing function.
 * Calculates exact fare, night charge, taxes, advance (25%), and balance (75%).
 */
export function calculateFare(input: PricingCalculationInput): PricingBreakdown {
  const {
    category,
    tripType,
    distanceKm,
    scheduledAt,
    durationDays = 1,
    couponCode,
    overrides,
  } = input;

  const config = VEHICLE_RATES[category] || VEHICLE_RATES[VehicleCategory.SEDAN];
  const fuelType = input.fuelType || (category === VehicleCategory.HATCHBACK ? FuelType.PETROL : FuelType.DIESEL);
  
  const ratePerKm = overrides?.ratePerKm !== undefined ? overrides.ratePerKm : (config.perKmRate[fuelType] || config.perKmRate[FuelType.DIESEL] || 14.0);
  const extraKmRate = overrides?.extraKmRate !== undefined ? overrides.extraKmRate : config.extraKmRate;
  const extraKmThreshold = overrides?.extraKmThreshold !== undefined && overrides.extraKmThreshold > 0 ? overrides.extraKmThreshold : undefined;
  const driverAllowancePerDay = overrides?.driverAllowance !== undefined ? overrides.driverAllowance : config.driverAllowancePerDay;
  const nightChargeAmount = overrides?.nightCharge !== undefined ? overrides.nightCharge : config.nightCharge;
  const minRoundTripKmPerDay = overrides?.minRoundTripKmPerDay !== undefined ? overrides.minRoundTripKmPerDay : config.minRoundTripKmPerDay;
  const gstRatePercent = overrides?.gstRatePercent !== undefined ? overrides.gstRatePercent : 5.0;

  const chauffeurConfig = input.chauffeurConfig || overrides?.chauffeurConfig || DEFAULT_CHAUFFEUR_ALLOWANCE_CONFIG;
  const days = Math.max(1, durationDays);

  const chauffeurCalc = calculateTripChauffeurAllowance({
    tripType: String(tripType),
    category: String(category),
    scheduledAt,
    durationDays: days,
    config: chauffeurConfig,
  });

  // Night charge options: check if transfer type is eligible
  const nightWindowStart = overrides?.nightWindowStartHour ?? chauffeurConfig.nightWindowStartHour ?? 20;
  const nightWindowEnd = overrides?.nightWindowEndHour ?? chauffeurConfig.nightWindowEndHour ?? 6;
  const isNight = isNightChauffeurWindow(scheduledAt, nightWindowStart, nightWindowEnd);

  const rawTripTypeKey = String(tripType).toUpperCase();
  const tripRule = chauffeurConfig.rules?.[rawTripTypeKey];
  const isNightExcludedByPolicy = tripRule ? !tripRule.nightAllowanceEnabled : false;

  const applicableNightTypes = (overrides?.applicableNightTripTypes || input.applicableNightTripTypes || DEFAULT_NIGHT_CHARGE_SETTINGS.applicableTripTypes) as (TripType | string)[];
  const isNightTripTypeEligible = !isNightExcludedByPolicy && (applicableNightTypes.length === 0 || applicableNightTypes.includes(tripType) || applicableNightTypes.includes(String(tripType)));
  const nightCharge = (isNight && isNightTripTypeEligible && overrides?.nightChargeEnabled !== false) ? nightChargeAmount : 0;

  let billableDistanceKm = distanceKm;
  let baseFare = 0;
  let extraKmCharge = 0;
  let driverAllowance = overrides?.driverAllowance !== undefined ? overrides.driverAllowance : chauffeurCalc.dayAllowance;

  switch (tripType) {
    case TripType.ROUND: {
      // Round trip: editable per-day KM limit (default 300 km/day)
      // Day 1 (pickup -> drop) & Last Day (drop -> pickup) compare one-way distance D against dailyLimit;
      // In-between days (days - 2) are billed at dailyLimit * ratePerKm (excess beyond total billed at extraKmRate on odometer close).
      const dailyLimit = extraKmThreshold || minRoundTripKmPerDay || 300;
      if (days <= 1) {
        const totalRouteKm = distanceKm * 2;
        const baseKm = dailyLimit;
        const extraKm = Math.max(0, totalRouteKm - dailyLimit);
        billableDistanceKm = baseKm + extraKm;
        baseFare = baseKm * ratePerKm;
        extraKmCharge = extraKm * extraKmRate;
      } else {
        const baseKm = days * dailyLimit;
        const extraKm = Math.max(0, distanceKm - dailyLimit) * 2;
        billableDistanceKm = baseKm + extraKm;
        baseFare = baseKm * ratePerKm;
        extraKmCharge = extraKm * extraKmRate;
      }
      driverAllowance =
        overrides?.driverAllowance !== undefined
          ? overrides.driverAllowance * days
          : chauffeurCalc.dayAllowance;
      break;
    }
    case TripType.ONEWAY: {
      // If admin configured a custom extraKmThreshold (e.g. 50 km, 100 km)
      if (extraKmThreshold) {
        if (distanceKm > extraKmThreshold) {
          billableDistanceKm = distanceKm;
          baseFare = extraKmThreshold * ratePerKm;
          extraKmCharge = (distanceKm - extraKmThreshold) * extraKmRate;
        } else {
          billableDistanceKm = extraKmThreshold;
          baseFare = billableDistanceKm * ratePerKm;
        }
      } else {
        // Standard minimum KM rule: enforce overrides/vehicle minimum (e.g. 150 km for Urbania / Tempo Traveler, 50 km for standard oneway)
        const categoryMin = (category === VehicleCategory.URBANIA || (category as string) === 'FORCE_URBANIA' || category === VehicleCategory.TEMPO_TRAVELER) ? 150 : 50;
        const minRequiredKm = overrides?.minKm || categoryMin;
        billableDistanceKm = Math.max(distanceKm, minRequiredKm);
        baseFare = billableDistanceKm * ratePerKm;
      }
      // Chauffeur allowance included for one way outstation trips
      driverAllowance = overrides?.driverAllowance !== undefined ? overrides.driverAllowance : chauffeurCalc.dayAllowance;
      break;
    }
    case TripType.AIRPORT: {
      // Airport Transfer: Billed strictly AS PER-KM CHARGE for ALL routes (No fixed prices)
      // Calculated from Base Rate / KM, Extra KM Rate, and Extra KM Threshold from Fleet Tariff
      if (extraKmThreshold && distanceKm > extraKmThreshold) {
        billableDistanceKm = distanceKm;
        baseFare = extraKmThreshold * ratePerKm;
        extraKmCharge = (distanceKm - extraKmThreshold) * extraKmRate;
      } else {
        const minAirportKm = extraKmThreshold || 35;
        billableDistanceKm = Math.max(distanceKm, minAirportKm);
        baseFare = billableDistanceKm * ratePerKm;
      }
      // Airport Transfers: No allowance
      driverAllowance = overrides?.driverAllowance !== undefined ? overrides.driverAllowance : 0;
      break;
    }
    case TripType.LOCAL: {
      const hours = input.packageHours || 8;
      let pkgKm = 80;
      let basePrice = 2200;
      let pkgExtraKmRate = extraKmRate;

      if (hours <= 4) {
        pkgKm = overrides?.localPackage4hrKm || extraKmThreshold || 40;
        const default4hr = config.localPackages?.find((p) => p.hours === 4)?.basePrice || 1200;
        basePrice = overrides?.localPackage4hrBase !== undefined ? overrides.localPackage4hrBase : default4hr;
        pkgExtraKmRate = overrides?.localPackage4hrExtraKmRate !== undefined ? overrides.localPackage4hrExtraKmRate : extraKmRate;
      } else if (hours <= 8) {
        pkgKm = overrides?.localPackage8hrKm || extraKmThreshold || 80;
        const default8hr = config.localPackages?.find((p) => p.hours === 8)?.basePrice || 2200;
        basePrice = overrides?.localPackage8hrBase !== undefined ? overrides.localPackage8hrBase : default8hr;
        pkgExtraKmRate = overrides?.localPackage8hrExtraKmRate !== undefined ? overrides.localPackage8hrExtraKmRate : extraKmRate;
      } else {
        // 12 Hours or custom extended local package
        pkgKm = overrides?.localPackage12hrKm || (overrides?.localPackage8hrKm ? Math.round(overrides.localPackage8hrKm * 1.5) : 120);
        const default12hr = overrides?.localPackage8hrBase ? Math.round(overrides.localPackage8hrBase * 1.45) : 3200;
        basePrice = overrides?.localPackage12hrBase !== undefined ? overrides.localPackage12hrBase : default12hr;
        pkgExtraKmRate = overrides?.localPackage12hrExtraKmRate !== undefined ? overrides.localPackage12hrExtraKmRate : extraKmRate;
      }

      baseFare = basePrice;
      billableDistanceKm = Math.max(distanceKm, pkgKm);
      if (distanceKm > pkgKm) {
        extraKmCharge = (distanceKm - pkgKm) * pkgExtraKmRate;
      }
      // Local Rental Package: Day allowance included; 8 PM to 6 AM excluded
      driverAllowance = overrides?.driverAllowance !== undefined ? overrides.driverAllowance : chauffeurCalc.dayAllowance;
      break;
    }
    case TripType.PACKAGE: {
      const hours = input.packageHours || 8;
      let pkgKm = 80;
      let basePrice = 2200;
      let pkgExtraKmRate = extraKmRate;

      if (hours <= 4) {
        pkgKm = overrides?.localPackage4hrKm || extraKmThreshold || 40;
        const default4hr = config.localPackages?.find((p) => p.hours === 4)?.basePrice || 1200;
        basePrice = overrides?.localPackage4hrBase !== undefined ? overrides.localPackage4hrBase : default4hr;
        pkgExtraKmRate = overrides?.localPackage4hrExtraKmRate !== undefined ? overrides.localPackage4hrExtraKmRate : extraKmRate;
      } else if (hours <= 8) {
        pkgKm = overrides?.localPackage8hrKm || extraKmThreshold || 80;
        const default8hr = config.localPackages?.find((p) => p.hours === 8)?.basePrice || 2200;
        basePrice = overrides?.localPackage8hrBase !== undefined ? overrides.localPackage8hrBase : default8hr;
        pkgExtraKmRate = overrides?.localPackage8hrExtraKmRate !== undefined ? overrides.localPackage8hrExtraKmRate : extraKmRate;
      } else {
        pkgKm = overrides?.localPackage12hrKm || (overrides?.localPackage8hrKm ? Math.round(overrides.localPackage8hrKm * 1.5) : 120);
        const default12hr = overrides?.localPackage8hrBase ? Math.round(overrides.localPackage8hrBase * 1.45) : 3200;
        basePrice = overrides?.localPackage12hrBase !== undefined ? overrides.localPackage12hrBase : default12hr;
        pkgExtraKmRate = overrides?.localPackage12hrExtraKmRate !== undefined ? overrides.localPackage12hrExtraKmRate : extraKmRate;
      }

      baseFare = basePrice;
      billableDistanceKm = Math.max(distanceKm, pkgKm);
      if (distanceKm > pkgKm) {
        extraKmCharge = (distanceKm - pkgKm) * pkgExtraKmRate;
      }
      // Pilgrimage / Tour Package: Same as round trip
      driverAllowance = overrides?.driverAllowance !== undefined ? overrides.driverAllowance : chauffeurCalc.dayAllowance;
      break;
    }
    default: {
      billableDistanceKm = Math.max(distanceKm, 50);
      baseFare = billableDistanceKm * ratePerKm;
    }
  }

  // Pet Friendly surcharge (flat ₹500 standard convenience/sanitization fee)
  const hasPet = Boolean(input.hasPet);
  const petCharge = hasPet ? (input.petFee !== undefined ? input.petFee : 500) : 0;

  // Pre-tax subtotal
  let subtotal = baseFare + extraKmCharge + driverAllowance + nightCharge + petCharge;

  // Coupon discount logic
  let discount = 0;
  if (couponCode) {
    const code = couponCode.trim().toUpperCase();
    if (code === 'WELCOME100') {
      discount = Math.min(100, subtotal);
    } else if (code === 'KANDY15' || code === 'SAVE15') {
      discount = Math.min(Math.round(subtotal * 0.15), 400); // 15% max ₹400
    } else if (code === 'FESTIVE500' || code === 'KCD500') {
      discount = Math.min(500, subtotal);
    } else if (code === 'AIRPORT10') {
      discount = Math.min(Math.round(subtotal * 0.1), 250); // 10% max ₹250
    } else if (code === 'KANDY10' || code === 'SAVE10') {
      discount = Math.min(Math.round(subtotal * 0.1), 300); // 10% max ₹300
    } else if (code === 'FIRST50' || code === 'WELCOME50') {
      discount = Math.min(50, subtotal);
    }
  }

  subtotal = Math.max(0, subtotal - discount);

  // Dynamic GST calculation
  const gstAmount = Math.round(subtotal * (gstRatePercent / 100) * 100) / 100;
  const totalFare = Math.round((subtotal + gstAmount) * 100) / 100;

  // 30% Advance, 70% Balance
  const advanceAmount = Math.round(totalFare * 0.30);
  const balanceAmount = Math.round((totalFare - advanceAmount) * 100) / 100;

  // Driver Payout Calculation
  const driverBaseKmRate = overrides?.driverBaseRatePerKm !== undefined && overrides.driverBaseRatePerKm !== null && Number(overrides.driverBaseRatePerKm) > 0
    ? Number(overrides.driverBaseRatePerKm)
    : Math.max(8, Math.round(ratePerKm * 0.77 * 10) / 10);

  const driverExtraKmRateVal = overrides?.driverExtraKmRate !== undefined && overrides.driverExtraKmRate !== null && Number(overrides.driverExtraKmRate) > 0
    ? Number(overrides.driverExtraKmRate)
    : Math.max(8, Math.round(extraKmRate * 0.77 * 10) / 10);

  const driverAllowanceDailyVal = overrides?.driverAllowanceDaily !== undefined && overrides.driverAllowanceDaily !== null
    ? Number(overrides.driverAllowanceDaily)
    : driverAllowance;

  const driverNightChargeVal = overrides?.driverNightCharge !== undefined && overrides.driverNightCharge !== null
    ? Number(overrides.driverNightCharge)
    : (nightCharge > 0 ? Math.round(nightCharge * 0.8) : 0);

  let driverBaseFare = 0;
  let driverExtraKmCharge = 0;

  switch (tripType) {
    case TripType.ROUND: {
      const dailyLimit = extraKmThreshold || minRoundTripKmPerDay || 300;
      if (days <= 1) {
        const totalRouteKm = distanceKm * 2;
        const baseKm = dailyLimit;
        const extraKm = Math.max(0, totalRouteKm - dailyLimit);
        driverBaseFare = baseKm * driverBaseKmRate;
        driverExtraKmCharge = extraKm * driverExtraKmRateVal;
      } else {
        const baseKm = days * dailyLimit;
        const extraKm = Math.max(0, distanceKm - dailyLimit) * 2;
        driverBaseFare = baseKm * driverBaseKmRate;
        driverExtraKmCharge = extraKm * driverExtraKmRateVal;
      }
      break;
    }
    case TripType.ONEWAY: {
      if (extraKmThreshold && distanceKm > extraKmThreshold) {
        driverBaseFare = extraKmThreshold * driverBaseKmRate;
        driverExtraKmCharge = (distanceKm - extraKmThreshold) * driverExtraKmRateVal;
      } else {
        driverBaseFare = billableDistanceKm * driverBaseKmRate;
      }
      break;
    }
    case TripType.AIRPORT: {
      if (extraKmThreshold && distanceKm > extraKmThreshold) {
        driverBaseFare = extraKmThreshold * driverBaseKmRate;
        driverExtraKmCharge = (distanceKm - extraKmThreshold) * driverExtraKmRateVal;
      } else {
        driverBaseFare = billableDistanceKm * driverBaseKmRate;
      }
      break;
    }
    case TripType.LOCAL: {
      const hours = input.packageHours || 8;
      const pkgKm =
        hours <= 4
          ? overrides?.localPackage4hrKm || extraKmThreshold || 40
          : hours <= 8
          ? overrides?.localPackage8hrKm || extraKmThreshold || 80
          : overrides?.localPackage12hrKm ||
            (overrides?.localPackage8hrKm ? Math.round(overrides.localPackage8hrKm * 1.5) : 120);

      const explicitDriverBase =
        hours <= 4
          ? overrides?.driverLocalPackage4hrBase
          : hours <= 8
          ? overrides?.driverLocalPackage8hrBase
          : overrides?.driverLocalPackage12hrBase;

      const explicitDriverExtraKmRate =
        hours <= 4
          ? overrides?.driverLocalPackage4hrExtraKmRate
          : hours <= 8
          ? overrides?.driverLocalPackage8hrExtraKmRate
          : overrides?.driverLocalPackage12hrExtraKmRate;

      driverBaseFare =
        explicitDriverBase !== undefined && explicitDriverBase !== null && Number(explicitDriverBase) > 0
          ? Math.round(Number(explicitDriverBase))
          : Math.round(baseFare * 0.77);

      const effectiveDriverExtraKmRate =
        explicitDriverExtraKmRate !== undefined &&
        explicitDriverExtraKmRate !== null &&
        Number(explicitDriverExtraKmRate) > 0
          ? Number(explicitDriverExtraKmRate)
          : driverExtraKmRateVal;

      if (distanceKm > pkgKm) {
        driverExtraKmCharge = Math.round((distanceKm - pkgKm) * effectiveDriverExtraKmRate);
      }
      break;
    }
    case TripType.PACKAGE: {
      driverBaseFare = Math.round(baseFare * (driverBaseKmRate / (ratePerKm || 1)));
      driverExtraKmCharge = extraKmCharge > 0 ? Math.round(extraKmCharge * (driverExtraKmRateVal / (extraKmRate || 1))) : 0;
      break;
    }
    default: {
      driverBaseFare = billableDistanceKm * driverBaseKmRate;
    }
  }

  const driverAllowancePayout =
    tripType === TripType.ROUND && overrides?.driverAllowanceDaily !== undefined && overrides.driverAllowanceDaily !== null
      ? driverAllowanceDailyVal * days
      : driverAllowanceDailyVal;
  const driverNightChargePayout = nightCharge > 0 ? driverNightChargeVal : 0;
  const driverPayeeAmount = Math.round((driverBaseFare + driverExtraKmCharge + driverAllowancePayout + driverNightChargePayout) * 100) / 100;
  const companyProfit = Math.round((subtotal - driverPayeeAmount) * 100) / 100;

  return {
    category,
    fuelType,
    tripType,
    billableDistanceKm: Math.round(billableDistanceKm * 10) / 10,
    actualDistanceKm: Math.round(distanceKm * 10) / 10,
    baseFare: Math.round(baseFare * 100) / 100,
    extraKmCharge: Math.round(extraKmCharge * 100) / 100,
    extraKmThreshold,
    driverAllowance: Math.round(driverAllowance * 100) / 100,
    nightCharge: Math.round(nightCharge * 100) / 100,
    subtotal: Math.round(subtotal * 100) / 100,
    gstAmount,
    discount,
    totalFare,
    advanceAmount,
    balanceAmount,
    isNightTime: isNight,
    ratePerKm,
    hasPet,
    petCharge,
    driverBaseRatePerKm: driverBaseKmRate,
    driverExtraKmRate: driverExtraKmRateVal,
    driverBaseFare: Math.round(driverBaseFare * 100) / 100,
    driverExtraKmCharge: Math.round(driverExtraKmCharge * 100) / 100,
    driverAllowancePayout: Math.round(driverAllowancePayout * 100) / 100,
    driverNightChargePayout: Math.round(driverNightChargePayout * 100) / 100,
    driverPayeeAmount,
    companyProfit,
  };
}
