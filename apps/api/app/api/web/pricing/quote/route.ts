import { NextRequest, NextResponse } from 'next/server';
import {
  VehicleCategory,
  FuelType,
  TripType,
  calculateFare,
  VEHICLE_RATES,
  QuoteRequest,
  QuoteResponse,
} from '@kandy-cabs/shared';
import { prisma } from '@kandy-cabs/db';
import { calculateRouteDistance, calculateMultiPointRouteDistance } from '@/lib/distance';
import { setCorsHeaders, handleOptions } from '@/lib/cors';
import { getDefaultFuelFlags } from '@/lib/fleetDefaults';
import { extractDriverPayoutOverrides } from '@/lib/driver-pricing';

export const dynamic = 'force-dynamic';

export async function OPTIONS() {
  return handleOptions();
}

// In-Memory Database Cache for Pricing Rules & Fleet (2s TTL for real-time responsiveness)
interface DbPricingCache {
  rules: any[];
  fleet: any[];
  nightSettings: any;
  airportRates: any;
  chauffeurSettings: any;
  driverPricingRules: any;
  expiresAt: number;
}

let dbPricingCache: DbPricingCache | null = null;
const DB_PRICING_CACHE_TTL_MS = 2 * 1000; // 2s

async function getCachedPricingData() {
  const now = Date.now();
  if (dbPricingCache && now < dbPricingCache.expiresAt) {
    return {
      rules: dbPricingCache.rules,
      fleet: dbPricingCache.fleet,
      nightSettings: dbPricingCache.nightSettings,
      airportRates: dbPricingCache.airportRates,
      chauffeurSettings: dbPricingCache.chauffeurSettings,
      driverPricingRules: dbPricingCache.driverPricingRules,
    };
  }

  const [dbPricingRules, dbFleetCategories, systemSettings] = await Promise.all([
    prisma.pricingRule.findMany({ where: { isActive: true } }).catch(() => []),
    prisma.fleetCategory.findMany({ where: { isActive: true } }).catch(() => []),
    prisma.systemSetting.findMany({
      where: { key: { in: ['night_charge_settings', 'airport_city_rates', 'chauffeur_allowance_settings', 'driver_pricing_rules'] } },
    }).catch(() => []),
  ]);

  let nightSettings = null;
  let airportRates = null;
  let chauffeurSettings = null;
  let driverPricingRules: any = {};
  for (const s of systemSettings) {
    if (s.key === 'night_charge_settings') nightSettings = s.value;
    if (s.key === 'airport_city_rates') airportRates = s.value;
    if (s.key === 'chauffeur_allowance_settings') chauffeurSettings = s.value;
    if (s.key === 'driver_pricing_rules') driverPricingRules = (s.value as any) || {};
  }

  dbPricingCache = {
    rules: dbPricingRules,
    fleet: dbFleetCategories,
    nightSettings,
    airportRates,
    chauffeurSettings,
    driverPricingRules,
    expiresAt: now + DB_PRICING_CACHE_TTL_MS,
  };

  return {
    rules: dbPricingRules,
    fleet: dbFleetCategories,
    nightSettings,
    airportRates,
    chauffeurSettings,
    driverPricingRules,
  };
}

export async function POST(req: NextRequest) {
  try {
    const body: QuoteRequest & {
      hasPet?: boolean;
      petFee?: number;
      viaStops?: { address?: string; lat: number; lng: number }[];
    } = await req.json();
    const {
      pickupLat,
      pickupLng,
      dropLat,
      dropLng,
      viaStops = [],
      stops = [],
      tripType = TripType.ONEWAY,
      scheduledAt = new Date().toISOString(),
      durationDays = 1,
      packageHours = 8,
      category,
      fuelType,
      couponCode,
      hasPet = false,
      petFee = 0,
    } = body;

    const allStops = Array.isArray(viaStops) && viaStops.length > 0 ? viaStops : (Array.isArray(stops) ? stops : []);

    // 1. Calculate server-authoritative distance (never trust client)
    let distanceKm = tripType === TripType.LOCAL ? (packageHours === 4 ? 40 : packageHours === 8 ? 80 : 120) : 50;
    let durationMins = 60;

    if (
      typeof pickupLat === 'number' &&
      typeof pickupLng === 'number' &&
      typeof dropLat === 'number' &&
      typeof dropLng === 'number' &&
      tripType !== TripType.LOCAL
    ) {
      if (tripType === TripType.ROUND) {
        // Compute one-way leg distance (Pickup -> Via stops -> Drop); pricingEngine applies day-1 + return + in-between day rules
        const waypoints: { lat: number; lng: number }[] = [{ lat: pickupLat, lng: pickupLng }];
        for (const s of allStops) {
          if (s && typeof s.lat === 'number' && typeof s.lng === 'number') {
            waypoints.push({ lat: s.lat, lng: s.lng });
          }
        }
        waypoints.push({ lat: dropLat, lng: dropLng });

        const route =
          waypoints.length > 2
            ? await calculateMultiPointRouteDistance(waypoints)
            : await calculateRouteDistance(pickupLat, pickupLng, dropLat, dropLng);
        distanceKm = route.distanceKm;
        durationMins = route.durationMins;
      } else if (allStops.length > 0) {
        const waypoints: { lat: number; lng: number }[] = [{ lat: pickupLat, lng: pickupLng }];
        for (const s of allStops) {
          if (s && typeof s.lat === 'number' && typeof s.lng === 'number') {
            waypoints.push({ lat: s.lat, lng: s.lng });
          }
        }
        waypoints.push({ lat: dropLat, lng: dropLng });

        const route = await calculateMultiPointRouteDistance(waypoints);
        distanceKm = route.distanceKm;
        durationMins = route.durationMins;
      } else {
        const route = await calculateRouteDistance(pickupLat, pickupLng, dropLat, dropLng);
        distanceKm = route.distanceKm;
        durationMins = route.durationMins;
      }
    }

    // 2. Load dynamic pricing rules, fleet categories, & settings from in-memory cached database snapshot
    const {
      rules: dbPricingRules,
      fleet: dbFleetCategories,
      nightSettings,
      airportRates,
      chauffeurSettings,
      driverPricingRules = {},
    } = await getCachedPricingData();

    const fleetMap = new Map<string, any>();
    for (const f of dbFleetCategories) {
      fleetMap.set(f.category, f);
    }

    const pricingRuleMap = new Map<string, any>();
    for (const r of dbPricingRules) {
      const key = `${r.category}_${r.tripType}_${r.fuelType}`;
      pricingRuleMap.set(key, r);
    }

    // 3. Compute quotes for categories
    const categoriesToQuote = category
      ? [category]
      : [
          VehicleCategory.HATCHBACK,
          VehicleCategory.SWIFT_DZIRE,
          VehicleCategory.TOYOTA_ETIOS,
          VehicleCategory.SUV_ERTIGA,
          VehicleCategory.SUV_CARENS,
          VehicleCategory.SUV_INNOVA,
          VehicleCategory.SUV_CRYSTA,
          VehicleCategory.TEMPO_TRAVELER,
          VehicleCategory.URBANIA,
          VehicleCategory.SEDAN,
          VehicleCategory.SUV,
          VehicleCategory.SUV_PREMIUM,
        ];

    const quotes = categoriesToQuote.map((cat) => {
      const config = VEHICLE_RATES[cat] || VEHICLE_RATES[VehicleCategory.SEDAN];
      const dbFleet = fleetMap.get(cat);

      // Determine strictly enabled fuels for this category configured in Admin Panel
      const defaultFuels = getDefaultFuelFlags(cat);
      const isCngOn = dbFleet ? Boolean(dbFleet.cngEnabled) : defaultFuels.cngEnabled;
      const isPetrolOn = dbFleet ? Boolean(dbFleet.petrolEnabled) : defaultFuels.petrolEnabled;
      const isDieselOn = dbFleet ? Boolean(dbFleet.dieselEnabled) : defaultFuels.dieselEnabled;

      const candidateFuels = [
        {
          fuelType: FuelType.CNG,
          isEnabled: isCngOn,
          rate: config.perKmRate[FuelType.CNG] || 11.0,
        },
        {
          fuelType: FuelType.PETROL,
          isEnabled: isPetrolOn,
          rate: config.perKmRate[FuelType.PETROL] || 12.0,
        },
        {
          fuelType: FuelType.DIESEL,
          isEnabled: isDieselOn,
          rate: config.perKmRate[FuelType.DIESEL] || 13.0,
        },
      ];

      // Calculate pricing for each enabled candidate fuel
      const fuelOptions = candidateFuels
        .filter((f) => f.isEnabled)
        .map((f) => {
          const dbRuleKey = `${cat}_${tripType}_${f.fuelType}`;
          const dbRule = pricingRuleMap.get(dbRuleKey);

          const overrides: any = {
            ratePerKm: dbRule ? Number(dbRule.baseRatePerKm) : f.rate,
            extraKmRate: dbRule ? Number(dbRule.extraKmRate) : dbFleet ? Number(dbFleet.extraKmRate) : undefined,
            extraKmThreshold: dbRule?.extraKmThreshold ? Number(dbRule.extraKmThreshold) : dbFleet?.extraKmThreshold ? Number(dbFleet.extraKmThreshold) : undefined,
            minKm: dbRule?.minKm ? Number(dbRule.minKm) : dbFleet?.minKm ? Number(dbFleet.minKm) : (cat === VehicleCategory.URBANIA || (cat as string) === 'FORCE_URBANIA' || cat === VehicleCategory.TEMPO_TRAVELER ? 150 : undefined),
            driverAllowance: dbRule ? Number(dbRule.driverAllowance) : dbFleet ? Number(dbFleet.driverAllowance) : undefined,
            nightCharge: dbRule ? Number(dbRule.nightCharge) : dbFleet ? Number(dbFleet.nightCharge) : undefined,
            nightChargeEnabled: nightSettings ? Boolean(nightSettings.enabled) : true,
            applicableNightTripTypes: nightSettings?.applicableTripTypes,
            gstRatePercent: dbRule ? Number(dbRule.gstRatePercent) : undefined,
            nightWindowStartHour: dbRule ? dbRule.nightWindowStartHour : undefined,
            nightWindowEndHour: dbRule ? dbRule.nightWindowEndHour : undefined,
            minRoundTripKmPerDay: dbFleet ? Number(dbFleet.minRoundTripKmPerDay) : undefined,
            localPackage4hrBase: dbRule?.localPackage4hrBase ? Number(dbRule.localPackage4hrBase) : dbFleet?.localPackage4hrBase ? Number(dbFleet.localPackage4hrBase) : undefined,
            localPackage4hrKm: dbRule?.localPackage4hrKm ? Number(dbRule.localPackage4hrKm) : dbFleet?.localPackage4hrKm ? Number(dbFleet.localPackage4hrKm) : 40,
            localPackage4hrExtraKmRate: dbRule?.localPackage4hrExtraKmRate ? Number(dbRule.localPackage4hrExtraKmRate) : undefined,
            localPackage8hrBase: dbRule?.localPackage8hrBase ? Number(dbRule.localPackage8hrBase) : dbFleet?.localPackage8hrBase ? Number(dbFleet.localPackage8hrBase) : undefined,
            localPackage8hrKm: dbRule?.localPackage8hrKm ? Number(dbRule.localPackage8hrKm) : dbFleet?.localPackage8hrKm ? Number(dbFleet.localPackage8hrKm) : 80,
            localPackage8hrExtraKmRate: dbRule?.localPackage8hrExtraKmRate ? Number(dbRule.localPackage8hrExtraKmRate) : undefined,
            localPackage12hrBase: dbRule?.localPackage12hrBase ? Number(dbRule.localPackage12hrBase) : dbFleet?.localPackage12hrBase ? Number(dbFleet.localPackage12hrBase) : undefined,
            localPackage12hrKm: dbRule?.localPackage12hrKm ? Number(dbRule.localPackage12hrKm) : dbFleet?.localPackage12hrKm ? Number(dbFleet.localPackage12hrKm) : 120,
            localPackage12hrExtraKmRate: dbRule?.localPackage12hrExtraKmRate ? Number(dbRule.localPackage12hrExtraKmRate) : undefined,
            extraHourRate: dbRule?.extraHourRate ? Number(dbRule.extraHourRate) : dbFleet?.extraHourRate ? Number(dbFleet.extraHourRate) : undefined,
            ...extractDriverPayoutOverrides(driverPricingRules, dbRuleKey),
            chauffeurConfig: chauffeurSettings,
          };

          const pricing = calculateFare({
            category: cat,
            fuelType: f.fuelType,
            tripType,
            distanceKm,
            scheduledAt,
            durationDays,
            packageHours,
            couponCode,
            hasPet,
            petFee,
            overrides,
            pickupAddress: body.pickupAddress,
            dropAddress: body.dropAddress,
            airportCityRates: airportRates,
            chauffeurConfig: chauffeurSettings,
          });

          return {
            fuelType: f.fuelType,
            ratePerKm: overrides.ratePerKm,
            pricing,
            isEnabled: true,
          };
        });

      const preferredFuel =
        cat === VehicleCategory.HATCHBACK || cat === VehicleCategory.SUV_ERTIGA
          ? FuelType.PETROL
          : FuelType.DIESEL;

      // Selected fuel option (match requested fuelType or preferred fuel, preferring PETROL over CNG)
      const selectedOption =
        (fuelType && fuelOptions.find((fo) => fo.fuelType === fuelType)) ||
        fuelOptions.find((fo) => fo.fuelType === preferredFuel) ||
        fuelOptions.find((fo) => fo.fuelType === FuelType.PETROL) ||
        fuelOptions[0] || {
          fuelType: FuelType.DIESEL,
          ratePerKm: 14.0,
          pricing: calculateFare({
            category: cat,
            tripType,
            distanceKm,
            scheduledAt,
            durationDays,
            packageHours,
            couponCode,
          }),
          isEnabled: true,
        };

      return {
        category: cat,
        name: dbFleet?.name || config.name,
        description: dbFleet?.description || config.description,
        seats: dbFleet?.seatCount || config.seats,
        luggage: dbFleet?.luggageCount || config.luggage,
        fuelTypes: fuelOptions.map((fo) => fo.fuelType),
        pricing: selectedOption.pricing,
        fuelOptions,
      };
    });

    const responsePayload: QuoteResponse = {
      success: true,
      distanceKm,
      estimatedDurationMins: durationMins,
      quotes,
    };

    const res = NextResponse.json(responsePayload, { status: 200 });
    return setCorsHeaders(res);
  } catch (error: any) {
    console.error('Error in POST /api/pricing/quote:', error);
    const res = NextResponse.json(
      { success: false, message: error.message || 'Failed to compute fare quote' },
      { status: 500 }
    );
    return setCorsHeaders(res);
  }
}
