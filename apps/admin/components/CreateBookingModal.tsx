'use client';

import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { TripType, VehicleCategory, PaymentStatus, PricingBreakdown } from '@kandy-cabs/shared';
import { ALL_LOCATIONS, PlaceLocation, calculateGeoDistanceKm } from '@/lib/locations';
import { calculateRouteDistance } from '@/lib/distance';
import {
  searchOlaPlacesAdmin,
  geocodeOlaAddressAdmin,
  getOlaDirectionsDistanceAdmin,
} from '@/lib/olaMaps';
import {
  IconPhone,
  IconUser,
  IconMail,
  IconMapPin,
  IconCalendar,
  IconClock,
  IconCar,
  IconCash,
  IconCheckCircle,
  IconAlert,
  IconX,
  IconUsers,
  IconPackage,
  IconPlane,
} from '@/components/Icons';

interface CreateBookingModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (booking: any) => void;
}

export interface FleetOption {
  id: string;
  category: VehicleCategory;
  name: string;
  models: string;
  passengers: number;
  luggage: number;
  fuel: string;
  baseKmRate: number;
  minKm: number;
  badge?: string;
  badgeClass?: string;
  hasCarrier: boolean;
}

export const REGISTERED_FLEETS: FleetOption[] = [
  {
    id: 'HATCHBACK',
    category: VehicleCategory.HATCHBACK,
    name: 'Sedan – Compact',
    models: 'Toyota Glanza, WagonR, Tiago',
    passengers: 4,
    luggage: 2,
    fuel: 'CNG / Petrol',
    baseKmRate: 12,
    minKm: 50,
    badge: 'Economy Choice',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-300',
    hasCarrier: false,
  },
  {
    id: 'SWIFT_DZIRE',
    category: VehicleCategory.SEDAN,
    name: 'Sedan – Swift Dzire',
    models: 'Maruti Suzuki Dzire',
    passengers: 4,
    luggage: 3,
    fuel: 'Diesel',
    baseKmRate: 13,
    minKm: 60,
    hasCarrier: false,
  },
  {
    id: 'TOYOTA_ETIOS',
    category: VehicleCategory.SEDAN,
    name: 'Sedan – Toyota Etios',
    models: 'Toyota Etios (Diesel Boot)',
    passengers: 4,
    luggage: 4,
    fuel: 'Diesel with Boot',
    baseKmRate: 14,
    minKm: 60,
    badge: 'Recommended',
    badgeClass: 'bg-amber-100 text-amber-800 border-amber-300',
    hasCarrier: false,
  },
  {
    id: 'SUV_ERTIGA',
    category: VehicleCategory.SUV,
    name: 'SUV – Ertiga',
    models: 'Maruti Suzuki Ertiga',
    passengers: 6,
    luggage: 4,
    fuel: 'CNG / Petrol',
    baseKmRate: 17,
    minKm: 80,
    badge: 'Family & Group',
    badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-300',
    hasCarrier: true,
  },
  {
    id: 'SUV_CARENS',
    category: VehicleCategory.SUV,
    name: 'SUV – Kia Carens',
    models: 'Kia Carens Diesel Luxury',
    passengers: 6,
    luggage: 4,
    fuel: 'Diesel',
    baseKmRate: 18,
    minKm: 80,
    badge: 'Premium 6-Seater',
    badgeClass: 'bg-sky-100 text-sky-800 border-sky-300',
    hasCarrier: true,
  },
  {
    id: 'SUV_INNOVA',
    category: VehicleCategory.SUV_INNOVA,
    name: 'SUV – Toyota Innova',
    models: 'Toyota Innova 7+1 Touring',
    passengers: 7,
    luggage: 5,
    fuel: 'Diesel',
    baseKmRate: 19,
    minKm: 90,
    badge: 'Popular 7-Seater',
    badgeClass: 'bg-blue-100 text-blue-800 border-blue-300',
    hasCarrier: true,
  },
  {
    id: 'SUV_CRYSTA',
    category: VehicleCategory.SUV_INNOVA,
    name: 'SUV – Innova Crysta',
    models: 'Innova Crysta Diesel Luxury',
    passengers: 7,
    luggage: 5,
    fuel: 'Diesel',
    baseKmRate: 20,
    minKm: 100,
    badge: 'Executive Luxury',
    badgeClass: 'bg-purple-100 text-purple-800 border-purple-300',
    hasCarrier: true,
  },
  {
    id: 'TEMPO_TRAVELER',
    category: VehicleCategory.TEMPO_TRAVELER,
    name: 'Tempo Traveller',
    models: 'Force Traveller 12-17 Seater',
    passengers: 14,
    luggage: 10,
    fuel: 'Diesel',
    baseKmRate: 26,
    minKm: 150,
    badge: 'Large Group',
    badgeClass: 'bg-rose-100 text-rose-800 border-rose-300',
    hasCarrier: true,
  },
];

export const calculateFleetFare = (fleet: FleetOption, km: number, type: TripType): number => {
  if (km <= 0) return 0;
  const minKm = type === TripType.ROUND ? Math.max(km, 250) : Math.max(km, fleet.minKm);
  return Math.round(minKm * fleet.baseKmRate * 1.15);
};

export function CreateBookingModal({ isOpen, onClose, onSuccess }: CreateBookingModalProps) {
  // Form State
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [preferredLanguage, setPreferredLanguage] = useState<'en' | 'kn' | 'hi'>('en');
  const [existingCustomerInfo, setExistingCustomerInfo] = useState<any | null>(null);
  const [isLookingUpPhone, setIsLookingUpPhone] = useState(false);

  // Trip Config (matches all 6 Customer Website & Customer App tabs)
  type AdminTripTab = 'ONEWAY' | 'ROUND' | 'LOCAL' | 'AIRPORT' | 'CORPORATE' | 'TOUR';
  const [uiTripTab, setUiTripTab] = useState<AdminTripTab>('ONEWAY');
  const [tripType, setTripType] = useState<TripType>(TripType.ONEWAY);
  const [localRentalHours, setLocalRentalHours] = useState<4 | 8 | 12>(8);
  const [corporateMode, setCorporateMode] = useState<'ONCE' | 'DAILY'>('ONCE');
  const [corporateExtraTimes, setCorporateExtraTimes] = useState<string[]>([]);
  const weekAheadStr = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() + 7);
    return d.toISOString().split('T')[0];
  }, []);
  const [corporateToDate, setCorporateToDate] = useState<string>(weekAheadStr);
  const [corporateExcludedDates, setCorporateExcludedDates] = useState<string[]>([]);
  const [routeOneWayKm, setRouteOneWayKm] = useState<number | null>(null);
  const [selectedFleetId, setSelectedFleetId] = useState<string>('TOYOTA_ETIOS');
  const selectedFleet = useMemo(
    () => REGISTERED_FLEETS.find((f) => f.id === selectedFleetId) || REGISTERED_FLEETS[2],
    [selectedFleetId]
  );
  const [category, setCategory] = useState<VehicleCategory>(VehicleCategory.SEDAN);
  const [pickupAddress, setPickupAddress] = useState('');
  const [dropAddress, setDropAddress] = useState('');
  const [pickupPlace, setPickupPlace] = useState<PlaceLocation | null>(null);
  const [dropPlace, setDropPlace] = useState<PlaceLocation | null>(null);
  const [viaStops, setViaStops] = useState<Array<{ label: string; lat?: number; lng?: number }>>([]);
  const [activeStopIdx, setActiveStopIdx] = useState<number | null>(null);
  const [osmStopResults, setOsmStopResults] = useState<PlaceLocation[]>([]);
  const [isSearchingOsmStop, setIsSearchingOsmStop] = useState(false);

  // Location dropdown & OSM state
  const [isPickupFocused, setIsPickupFocused] = useState(false);
  const [isDropFocused, setIsDropFocused] = useState(false);
  const [osmPickupResults, setOsmPickupResults] = useState<PlaceLocation[]>([]);
  const [isSearchingOsmPickup, setIsSearchingOsmPickup] = useState(false);
  const [osmDropResults, setOsmDropResults] = useState<PlaceLocation[]>([]);
  const [isSearchingOsmDrop, setIsSearchingOsmDrop] = useState(false);
  const [isCalculatingDistance, setIsCalculatingDistance] = useState(false);
  const [distanceSource, setDistanceSource] = useState<'AUTO' | 'MANUAL'>('AUTO');

  const pickupContainerRef = useRef<HTMLDivElement>(null);
  const dropContainerRef = useRef<HTMLDivElement>(null);

  // Date & Time
  const tomorrowStr = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return d.toISOString().split('T')[0];
  }, []);
  const dayAfterStr = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() + 2);
    return d.toISOString().split('T')[0];
  }, []);
  const [pickupDate, setPickupDate] = useState(tomorrowStr);
  const [pickupTime, setPickupTime] = useState('09:00');
  const [returnDate, setReturnDate] = useState(dayAfterStr);
  const [returnTime, setReturnTime] = useState('18:00');

  // Pricing & Advance
  const [distanceKm, setDistanceKm] = useState<string>('');
  const [estimatedFare, setEstimatedFare] = useState<string>('');
  const [advanceAmount, setAdvanceAmount] = useState<string>('');
  const [advancePaymentStatus, setAdvancePaymentStatus] = useState<PaymentStatus>(PaymentStatus.PENDING);
  const [driverPayeeAmount, setDriverPayeeAmount] = useState<string>('');
  const [showFareBreakdown, setShowFareBreakdown] = useState(false);
  const [liveQuotes, setLiveQuotes] = useState<Record<string, { ratePerKm: number; pricing: PricingBreakdown }>>({});
  const [quotesLoading, setQuotesLoading] = useState(false);
  const [fareSource, setFareSource] = useState<'AUTO' | 'MANUAL'>('AUTO');
  const [petRates, setPetRates] = useState<Record<string, number>>({ dog: 500, cat: 500, bird: 500 });

  // Additional Requirements
  const [passengers, setPassengers] = useState<number>(1);
  const [isLuggageSectionOpen, setIsLuggageSectionOpen] = useState(false);
  const [smallBags, setSmallBags] = useState<number>(0);
  const [mediumBags, setMediumBags] = useState<number>(0);
  const [largeBags, setLargeBags] = useState<number>(0);
  const [extraLargeBags, setExtraLargeBags] = useState<number>(0);

  // Care & Ride Preferences
  const [isSeniorCitizen, setIsSeniorCitizen] = useState(false);
  const [isBabyOnBoard, setIsBabyOnBoard] = useState(false);
  const [isPregnancyFriendly, setIsPregnancyFriendly] = useState(false);
  const [isHandicapped, setIsHandicapped] = useState(false);
  const [isPetFriendly, setIsPetFriendly] = useState(false);
  const [selectedPetType, setSelectedPetType] = useState<'dog' | 'cat' | 'bird'>('dog');
  const [requestCarrier, setRequestCarrier] = useState(false);
  const [needAirportDrop, setNeedAirportDrop] = useState(false);
  const [needAirportPickup, setNeedAirportPickup] = useState(false);
  const [needReturnJourney, setNeedReturnJourney] = useState(false);
  const [flightNumber, setFlightNumber] = useState('');
  const [notes, setNotes] = useState('');

  // Driver Assignment (Optional)
  const [assignedDriverId, setAssignedDriverId] = useState('');
  const [availableDrivers, setAvailableDrivers] = useState<any[]>([]);

  // Submission state
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [successToast, setSuccessToast] = useState('');

  const lookupTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Fetch online drivers when modal opens & reset fresh state
  useEffect(() => {
    if (isOpen) {
      setErrorMessage('');
      setSuccessToast('');
      setPickupAddress('');
      setDropAddress('');
      setPickupPlace(null);
      setDropPlace(null);
      setViaStops([]);
      setActiveStopIdx(null);
      setUiTripTab('ONEWAY');
      setTripType(TripType.ONEWAY);
      setLocalRentalHours(8);
      setCorporateMode('ONCE');
      setCorporateExtraTimes([]);
      setCorporateToDate(weekAheadStr);
      setCorporateExcludedDates([]);
      setRouteOneWayKm(null);
      setReturnDate(dayAfterStr);
      setReturnTime('18:00');
      setDistanceKm('');
      setEstimatedFare('');
      setAdvanceAmount('');
      setDriverPayeeAmount('');
      setDistanceSource('AUTO');
      setFareSource('AUTO');
      setLiveQuotes({});
      setPassengers(1);
      setSmallBags(0);
      setMediumBags(0);
      setLargeBags(0);
      setExtraLargeBags(0);
      setIsSeniorCitizen(false);
      setIsBabyOnBoard(false);
      setIsPregnancyFriendly(false);
      setIsHandicapped(false);
      setIsPetFriendly(false);
      setRequestCarrier(false);
      setNeedAirportDrop(false);
      setNeedAirportPickup(false);
      setNeedReturnJourney(false);
      setFlightNumber('');
      setNotes('');
      fetch('/api/admin/drivers/online')
        .then((res) => res.json())
        .then((data) => {
          if (data && Array.isArray(data.drivers)) {
            setAvailableDrivers(data.drivers);
          }
        })
        .catch(() => {});
      fetch('/api/settings/pet-rates')
        .then((res) => res.json())
        .then((data) => {
          if (data?.success && data?.petRates) {
            setPetRates(data.petRates);
          }
        })
        .catch(() => {});
    }
  }, [isOpen]);

  // Instant lightweight Haversine nearby-driver count around selected pickupPlace (zero extra API calls)
  const nearbyDriversStats = useMemo(() => {
    if (!pickupPlace || typeof pickupPlace.lat !== 'number' || typeof pickupPlace.lng !== 'number' || !pickupPlace.lat || !pickupPlace.lng) {
      return null;
    }
    const FRESH_MS = 5 * 60 * 1000;
    const now = Date.now();
    const withDist = availableDrivers
      .filter((d: any) => {
        if (!d?.onlineStatus) return false;
        if (typeof d.currentLat !== 'number' || typeof d.currentLng !== 'number') return false;
        if (!d.lastPingAt) return false;
        const ts = new Date(d.lastPingAt).getTime();
        return !isNaN(ts) && now - ts <= FRESH_MS;
      })
      .map((d: any) => ({
        driver: d,
        km: Math.round(calculateGeoDistanceKm(pickupPlace.lat, pickupPlace.lng, d.currentLat, d.currentLng) * 10) / 10,
      }))
      .sort((a, b) => a.km - b.km);

    return {
      within5: withDist.filter((x) => x.km <= 5).length,
      within15: withDist.filter((x) => x.km <= 15).length,
      within30: withDist.filter((x) => x.km <= 30).length,
      nearest: withDist.slice(0, 5),
      totalActive: withDist.length,
    };
  }, [pickupPlace, availableDrivers]);

  const totalBags = smallBags + mediumBags + largeBags + extraLargeBags;

  const luggageSummary = useMemo(() => {
    const parts: string[] = [];
    if (smallBags > 0) parts.push(`${smallBags} Small`);
    if (mediumBags > 0) parts.push(`${mediumBags} Med (10kg)`);
    if (largeBags > 0) parts.push(`${largeBags} Lrg (20kg)`);
    if (extraLargeBags > 0) parts.push(`${extraLargeBags} XL (30kg)`);
    return parts.length > 0 ? parts.join(', ') : 'No bags added';
  }, [smallBags, mediumBags, largeBags, extraLargeBags]);

  // All dates between pickupDate and corporateToDate for Corporate Daily Rides (capped at 60 days)
  const corporateDateRange = useMemo(() => {
    if (!pickupDate || !corporateToDate) return [] as Array<{ iso: string; dayName: string; dayNum: number; monthShort: string; isWeekend: boolean }>;
    const start = new Date(`${pickupDate}T00:00:00`);
    const end = new Date(`${corporateToDate}T00:00:00`);
    if (isNaN(start.getTime()) || isNaN(end.getTime()) || end < start) return [];
    const list: Array<{ iso: string; dayName: string; dayNum: number; monthShort: string; isWeekend: boolean }> = [];
    const dayNames = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const cur = new Date(start);
    let safety = 0;
    while (cur <= end && safety < 60) {
      const y = cur.getFullYear();
      const m = String(cur.getMonth() + 1).padStart(2, '0');
      const d = String(cur.getDate()).padStart(2, '0');
      const dow = cur.getDay();
      list.push({
        iso: `${y}-${m}-${d}`,
        dayName: dayNames[dow],
        dayNum: cur.getDate(),
        monthShort: monthNames[cur.getMonth()],
        isWeekend: dow === 0 || dow === 6,
      });
      cur.setDate(cur.getDate() + 1);
      safety++;
    }
    return list;
  }, [pickupDate, corporateToDate]);

  const corporateIncludedDates = useMemo(
    () => corporateDateRange.filter((d) => !corporateExcludedDates.includes(d.iso)),
    [corporateDateRange, corporateExcludedDates]
  );

  const allCorporatePickupTimes = useMemo(
    () => [pickupTime || '09:00', ...corporateExtraTimes.filter(Boolean)],
    [pickupTime, corporateExtraTimes]
  );

  const corporateTotalRides = useMemo(() => {
    if (uiTripTab !== 'CORPORATE') return 1;
    if (corporateMode === 'DAILY') {
      return Math.max(corporateIncludedDates.length, 0) * Math.max(allCorporatePickupTimes.length, 1);
    }
    return Math.max(allCorporatePickupTimes.length, 1);
  }, [uiTripTab, corporateMode, corporateIncludedDates.length, allCorporatePickupTimes.length]);

  const toggleCorporateExcludeDate = (iso: string) => {
    setCorporateExcludedDates((prev) =>
      prev.includes(iso) ? prev.filter((x) => x !== iso) : [...prev, iso]
    );
  };

  const handleToggleExcludeWeekends = () => {
    const weekendIsos = corporateDateRange.filter((d) => d.isWeekend).map((d) => d.iso);
    if (weekendIsos.length === 0) return;
    const allExcluded = weekendIsos.every((iso) => corporateExcludedDates.includes(iso));
    if (allExcluded) {
      setCorporateExcludedDates((prev) => prev.filter((iso) => !weekendIsos.includes(iso)));
    } else {
      setCorporateExcludedDates((prev) => Array.from(new Set([...prev, ...weekendIsos])));
    }
  };

  const compiledSpecialRequirements = useMemo(() => {
    const items: string[] = [];
    if (uiTripTab === 'LOCAL') {
      items.push(`Local Rental Package: ${localRentalHours} Hours / ${localRentalHours * 10} km`);
    }
    if (uiTripTab === 'ROUND' || uiTripTab === 'TOUR') {
      items.push(`${uiTripTab === 'TOUR' ? 'Tour Package' : 'Round Trip'} Return: ${returnDate} ${returnTime}`);
    }
    if (uiTripTab === 'CORPORATE') {
      const timesText = allCorporatePickupTimes.join(', ');
      if (corporateMode === 'DAILY') {
        const excludedText =
          corporateExcludedDates.length > 0 ? ` • Excluded: ${corporateExcludedDates.join(', ')}` : '';
        items.push(
          `Corporate (Daily Rides: ${pickupDate} to ${corporateToDate} • ${corporateIncludedDates.length} Days • ${corporateTotalRides} Rides • Times: ${timesText}${excludedText})`
        );
      } else {
        items.push(
          `Corporate (Book Once • ${allCorporatePickupTimes.length} Ride${allCorporatePickupTimes.length > 1 ? 's' : ''} • Times: ${timesText})`
        );
      }
    }
    if (isSeniorCitizen) items.push('Senior Citizens (Above 60)');
    if (isBabyOnBoard) items.push('Baby on Board');
    if (isPregnancyFriendly) items.push('Pregnancy Friendly');
    if (isHandicapped) items.push('Accessibility / Wheelchair Support');
    if (isPetFriendly) items.push(`Pet Friendly (${selectedPetType.toUpperCase()})`);
    if (requestCarrier) items.push('Roof Carrier Required');
    if (needAirportDrop) items.push('Airport Drop');
    if (needAirportPickup) items.push(`Airport Pickup ${flightNumber ? `(Flight: ${flightNumber})` : ''}`);
    if (needReturnJourney) items.push('Return Journey Later');
    if (notes.trim()) items.push(`Note: ${notes.trim()}`);
    return items.join(' • ');
  }, [
    uiTripTab,
    localRentalHours,
    returnDate,
    returnTime,
    corporateMode,
    pickupDate,
    corporateToDate,
    corporateIncludedDates.length,
    corporateExcludedDates,
    corporateTotalRides,
    allCorporatePickupTimes,
    isSeniorCitizen,
    isBabyOnBoard,
    isPregnancyFriendly,
    isHandicapped,
    isPetFriendly,
    selectedPetType,
    requestCarrier,
    needAirportDrop,
    needAirportPickup,
    flightNumber,
    needReturnJourney,
    notes,
  ]);

  const selectedLiveQuote = useMemo(
    () => liveQuotes[selectedFleet.id] || liveQuotes[selectedFleet.category] || null,
    [liveQuotes, selectedFleet]
  );

  // Fetch live server-authoritative pricing quotes from /api/pricing/quote (matches Customer App & Website 100%)
  const manualDistanceKey = distanceSource === 'MANUAL' ? distanceKm : 'AUTO';
  useEffect(() => {
    if (!isOpen) return;
    const isLocal = uiTripTab === 'LOCAL';
    const manualKmVal = manualDistanceKey !== 'AUTO' ? parseFloat(manualDistanceKey) || 0 : 0;
    const hasPinnedRoute = Boolean(
      pickupPlace?.lat && pickupPlace?.lng && dropPlace?.lat && dropPlace?.lng
    );
    const hasManualRoute = manualDistanceKey !== 'AUTO' && manualKmVal > 0;
    if (!isLocal && !hasPinnedRoute && !hasManualRoute) return;

    let cancelled = false;
    const calcDurationDays =
      (uiTripTab === 'ROUND' || uiTripTab === 'TOUR') && returnDate && pickupDate
        ? Math.max(
            1,
            Math.ceil(
              (new Date(returnDate).getTime() - new Date(pickupDate).getTime()) / 86400000
            ) + 1
          )
        : 1;
    const currentPetFee = isPetFriendly ? (petRates[selectedPetType] ?? 500) : 0;
    const resolvedStopsForQuote = viaStops
      .filter((s) => s.label.trim().length > 0 && typeof s.lat === 'number' && typeof s.lng === 'number')
      .map((s) => ({ label: s.label.trim(), lat: s.lat!, lng: s.lng! }));

    const timer = setTimeout(() => {
      if (cancelled) return;
      setQuotesLoading(true);
      fetch('/api/pricing/quote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify({
          pickupAddress: pickupAddress.trim() || pickupPlace?.label || 'Mangaluru',
          pickupLat: pickupPlace?.lat || 12.9141,
          pickupLng: pickupPlace?.lng || 74.856,
          dropAddress: isLocal
            ? `Local Rental (${localRentalHours} Hours / ${localRentalHours * 10} km)`
            : dropAddress.trim() || dropPlace?.label || 'Destination',
          dropLat: isLocal ? (pickupPlace?.lat || 12.9141) : (dropPlace?.lat || 12.9141),
          dropLng: isLocal ? (pickupPlace?.lng || 74.856) : (dropPlace?.lng || 74.856),
          viaStops: resolvedStopsForQuote,
          tripType,
          scheduledAt: pickupDate ? `${pickupDate}T${pickupTime || '09:00'}:00.000+05:30` : new Date().toISOString(),
          durationDays: calcDurationDays,
          packageHours: localRentalHours,
          hasPet: isPetFriendly,
          petFee: currentPetFee,
          ...(hasManualRoute && !isLocal ? { manualDistanceKm: manualKmVal } : {}),
        }),
      })
        .then((res) => res.json())
        .then((data) => {
          if (cancelled || !data?.success || !Array.isArray(data.quotes)) return;
          const map: Record<string, { ratePerKm: number; pricing: PricingBreakdown }> = {};
          for (const q of data.quotes) {
            if (q?.category && q?.pricing) {
              map[q.category] = {
                ratePerKm: Number(q.ratePerKm || 0),
                pricing: q.pricing,
              };
            }
          }
          setLiveQuotes(map);
          if (!isLocal && distanceSource === 'AUTO' && typeof data.distanceKm === 'number' && data.distanceKm > 0) {
            setDistanceKm(String(Math.round(data.distanceKm * 10) / 10));
          }
        })
        .catch(() => {})
        .finally(() => {
          if (!cancelled) setQuotesLoading(false);
        });
    }, distanceSource === 'MANUAL' ? 250 : 50);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    isOpen,
    uiTripTab,
    tripType,
    pickupAddress,
    pickupPlace,
    dropAddress,
    dropPlace,
    viaStops,
    pickupDate,
    pickupTime,
    returnDate,
    localRentalHours,
    isPetFriendly,
    selectedPetType,
    petRates,
    distanceSource,
    manualDistanceKey,
  ]);

  // Keep fare inputs synced with live Customer App / Website quote unless Admin manually edited Customer Total Fare
  useEffect(() => {
    if (!isOpen || fareSource === 'MANUAL') return;
    if (!selectedLiveQuote?.pricing) return;
    const total = Math.round(Number(selectedLiveQuote.pricing.totalFare || 0));
    if (total <= 0) return;
    const adv = Math.round(Number(selectedLiveQuote.pricing.advanceAmount ?? Math.round(total * 0.3)));
    const drvPayout = Math.round(
      Number(selectedLiveQuote.pricing.driverPayeeAmount || Math.round(total * 0.77))
    );
    setEstimatedFare(String(total));
    setAdvanceAmount(String(adv));
    setDriverPayeeAmount(String(drvPayout));
  }, [isOpen, fareSource, selectedLiveQuote]);

  // Recalculate default fare when distance or fleet changes
  const handleDistanceChange = (kmStr: string) => {
    setDistanceKm(kmStr);
    setFareSource('AUTO');
    const km = parseFloat(kmStr) || 0;
    if (km > 0) {
      const liveTotal = selectedLiveQuote?.pricing?.totalFare;
      const calculatedTotal =
        distanceSource === 'AUTO' && liveTotal
          ? Math.round(Number(liveTotal))
          : calculateFleetFare(selectedFleet, km, tripType);
      setEstimatedFare(String(calculatedTotal));
      const calcAdv =
        distanceSource === 'AUTO' && selectedLiveQuote?.pricing?.advanceAmount !== undefined
          ? Math.round(Number(selectedLiveQuote.pricing.advanceAmount))
          : Math.round(calculatedTotal * 0.3);
      setAdvanceAmount(String(calcAdv));
      const calcDriver =
        distanceSource === 'AUTO' && selectedLiveQuote?.pricing?.driverPayeeAmount
          ? Math.round(Number(selectedLiveQuote.pricing.driverPayeeAmount))
          : Math.round(calculatedTotal * 0.77);
      setDriverPayeeAmount(String(calcDriver));
    } else {
      setEstimatedFare('');
      setAdvanceAmount('');
      setDriverPayeeAmount('');
    }
  };

  const handleSelectFleet = (fleet: FleetOption) => {
    setSelectedFleetId(fleet.id);
    setCategory(fleet.category);
    setFareSource('AUTO');
    if (passengers > fleet.passengers) {
      setPassengers(fleet.passengers);
    }
    if (!fleet.hasCarrier && requestCarrier) {
      setRequestCarrier(false);
    }
    const fleetQuote = liveQuotes[fleet.id] || liveQuotes[fleet.category];
    if (fleetQuote?.pricing?.totalFare) {
      const total = Math.round(Number(fleetQuote.pricing.totalFare));
      const adv = Math.round(Number(fleetQuote.pricing.advanceAmount ?? Math.round(total * 0.3)));
      const drv = Math.round(Number(fleetQuote.pricing.driverPayeeAmount || Math.round(total * 0.77)));
      setEstimatedFare(String(total));
      setAdvanceAmount(String(adv));
      setDriverPayeeAmount(String(drv));
      return;
    }
    const km = parseFloat(distanceKm) || 0;
    if (km > 0) {
      const calculatedTotal = calculateFleetFare(fleet, km, tripType);
      setEstimatedFare(String(calculatedTotal));
      setAdvanceAmount(String(Math.round(calculatedTotal * 0.3)));
      setDriverPayeeAmount(String(Math.round(calculatedTotal * 0.77)));
    }
  };

  const applyLocalPackage = (hours: 4 | 8 | 12) => {
    setLocalRentalHours(hours);
    setFareSource('AUTO');
    const pkgKm = hours * 10;
    setDistanceKm(String(pkgKm));
    setDistanceSource('AUTO');
    setRouteOneWayKm(null);
    const calculatedTotal = selectedLiveQuote?.pricing?.totalFare
      ? Math.round(Number(selectedLiveQuote.pricing.totalFare))
      : calculateFleetFare(selectedFleet, pkgKm, TripType.LOCAL);
    setEstimatedFare(String(calculatedTotal));
    setAdvanceAmount(String(Math.round(calculatedTotal * 0.3)));
    setDriverPayeeAmount(String(Math.round(calculatedTotal * 0.77)));
  };

  const handleUiTripTabChange = (tab: AdminTripTab) => {
    setUiTripTab(tab);
    setFareSource('AUTO');
    setDistanceSource('AUTO');
    const mappedType: TripType =
      tab === 'ROUND' || tab === 'TOUR'
        ? TripType.ROUND
        : tab === 'LOCAL'
        ? TripType.LOCAL
        : tab === 'AIRPORT'
        ? TripType.AIRPORT
        : TripType.ONEWAY;
    setTripType(mappedType);

    if (tab === 'AIRPORT') {
      setNeedAirportDrop(true);
    }
    if (tab === 'LOCAL') {
      applyLocalPackage(localRentalHours);
      return;
    }
    if (pickupPlace && dropPlace && pickupPlace.lat && dropPlace.lat) {
      recalcDistance(pickupPlace, dropPlace, viaStops, tab);
    } else {
      if (uiTripTab === 'LOCAL') {
        setDistanceKm('');
        setEstimatedFare('');
        setAdvanceAmount('');
        setDriverPayeeAmount('');
        setRouteOneWayKm(null);
      } else {
        const km = parseFloat(distanceKm) || 0;
        if (km > 0) {
          const calculatedTotal = calculateFleetFare(selectedFleet, km, mappedType);
          setEstimatedFare(String(calculatedTotal));
          setAdvanceAmount(String(Math.round(calculatedTotal * 0.3)));
          setDriverPayeeAmount(String(Math.round(calculatedTotal * 0.77)));
        }
      }
    }
  };

  const handleSwapLocations = () => {
    const nextPickupAddr = dropAddress;
    const nextDropAddr = pickupAddress;
    const nextPickupPlace = dropPlace;
    const nextDropPlace = pickupPlace;
    setPickupAddress(nextPickupAddr);
    setDropAddress(nextDropAddr);
    setPickupPlace(nextPickupPlace);
    setDropPlace(nextDropPlace);
    if (nextPickupPlace && nextDropPlace && nextPickupPlace.lat && nextDropPlace.lat) {
      recalcDistance(nextPickupPlace, nextDropPlace, viaStops, uiTripTab);
    }
  };

  // Phone lookup debounce
  const handlePhoneChange = (val: string) => {
    setCustomerPhone(val);
    const digits = val.replace(/\D/g, '');
    if (digits.length >= 10) {
      if (lookupTimeoutRef.current) clearTimeout(lookupTimeoutRef.current);
      lookupTimeoutRef.current = setTimeout(async () => {
        setIsLookingUpPhone(true);
        try {
          const res = await fetch(`/api/admin/customers/lookup?phone=${encodeURIComponent(digits.slice(-10))}`);
          const data = await res.json();
          if (data && data.found && data.customer) {
            setExistingCustomerInfo(data.customer);
            if (!customerName && data.customer.fullName && data.customer.fullName !== 'Valued Customer') {
              setCustomerName(data.customer.fullName);
            }
            if (!customerEmail && data.customer.email) {
              setCustomerEmail(data.customer.email);
            }
            if (
              data.customer.preferredLanguage === 'en' ||
              data.customer.preferredLanguage === 'kn' ||
              data.customer.preferredLanguage === 'hi'
            ) {
              setPreferredLanguage(data.customer.preferredLanguage);
            }
            if (!pickupAddress && data.customer.recentPickup) {
              setPickupAddress(data.customer.recentPickup);
              const matched = ALL_LOCATIONS.find(
                (l) =>
                  l.label.toLowerCase() === data.customer.recentPickup.toLowerCase() ||
                  (l.sublabel && l.sublabel.toLowerCase() === data.customer.recentPickup.toLowerCase())
              );
              if (matched) {
                setPickupPlace(matched);
              }
            }
          } else {
            setExistingCustomerInfo(null);
          }
        } catch {
          setExistingCustomerInfo(null);
        } finally {
          setIsLookingUpPhone(false);
        }
      }, 400);
    } else {
      setExistingCustomerInfo(null);
    }
  };

  // Handle click outside to close dropdowns
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (pickupContainerRef.current && !pickupContainerRef.current.contains(e.target as Node)) {
        setIsPickupFocused(false);
      }
      if (dropContainerRef.current && !dropContainerRef.current.contains(e.target as Node)) {
        setIsDropFocused(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Filtered preset locations for Pickup
  const filteredPickupPresets = useMemo(() => {
    const q = pickupAddress.toLowerCase().trim();
    if (!q) {
      return ALL_LOCATIONS.filter((l) => l.category === 'AIRPORTS' || l.category === 'MANGALURU').slice(0, 8);
    }
    return ALL_LOCATIONS.filter((loc) => {
      return (
        loc.label.toLowerCase().includes(q) ||
        (loc.sublabel && loc.sublabel.toLowerCase().includes(q)) ||
        (loc.keywords && loc.keywords.some((k) => k.toLowerCase().includes(q)))
      );
    }).slice(0, 8);
  }, [pickupAddress]);

  // Filtered preset locations for Drop
  const filteredDropPresets = useMemo(() => {
    const q = dropAddress.toLowerCase().trim();
    if (!q) {
      return ALL_LOCATIONS.filter((l) => l.category === 'OUTSTATION' || l.category === 'AIRPORTS').slice(0, 8);
    }
    return ALL_LOCATIONS.filter((loc) => {
      return (
        loc.label.toLowerCase().includes(q) ||
        (loc.sublabel && loc.sublabel.toLowerCase().includes(q)) ||
        (loc.keywords && loc.keywords.some((k) => k.toLowerCase().includes(q)))
      );
    }).slice(0, 8);
  }, [dropAddress]);

  // Ola Maps Live Search for Pickup (with OSM Nominatim fallback)
  useEffect(() => {
    if (!pickupAddress || pickupAddress.trim().length < 2) {
      setOsmPickupResults([]);
      setIsSearchingOsmPickup(false);
      return;
    }
    const timer = setTimeout(async () => {
      setIsSearchingOsmPickup(true);
      try {
        const olaPlaces = await searchOlaPlacesAdmin(pickupAddress.trim(), { lat: 12.9141, lng: 74.8560 });
        if (olaPlaces.length > 0) {
          setOsmPickupResults(olaPlaces as any);
          return;
        }
        const q = encodeURIComponent(`${pickupAddress.trim()}, Karnataka, India`);
        const res = await fetch(
          `https://nominatim.openstreetmap.org/search?format=json&q=${q}&countrycodes=in&limit=6&addressdetails=1`
        );
        if (res.ok) {
          const data = await res.json();
          const places: PlaceLocation[] = data.map((item: any) => {
            const parts = (item.display_name || '').split(',');
            return {
              label: parts[0]?.trim() || item.display_name,
              sublabel: parts.slice(1, 4).join(',').trim(),
              lat: parseFloat(item.lat),
              lng: parseFloat(item.lon),
              category: 'OUTSTATION' as const,
              source: 'OSM_LIVE' as const,
            };
          });
          setOsmPickupResults(places);
        }
      } catch {
        // Ignore network errors
      } finally {
        setIsSearchingOsmPickup(false);
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [pickupAddress]);

  // Ola Maps Live Search for Drop (with OSM Nominatim fallback)
  useEffect(() => {
    if (!dropAddress || dropAddress.trim().length < 2) {
      setOsmDropResults([]);
      setIsSearchingOsmDrop(false);
      return;
    }
    const timer = setTimeout(async () => {
      setIsSearchingOsmDrop(true);
      try {
        const olaPlaces = await searchOlaPlacesAdmin(dropAddress.trim(), { lat: 12.9141, lng: 74.8560 });
        if (olaPlaces.length > 0) {
          setOsmDropResults(olaPlaces as any);
          return;
        }
        const q = encodeURIComponent(`${dropAddress.trim()}, Karnataka, India`);
        const res = await fetch(
          `https://nominatim.openstreetmap.org/search?format=json&q=${q}&countrycodes=in&limit=6&addressdetails=1`
        );
        if (res.ok) {
          const data = await res.json();
          const places: PlaceLocation[] = data.map((item: any) => {
            const parts = (item.display_name || '').split(',');
            return {
              label: parts[0]?.trim() || item.display_name,
              sublabel: parts.slice(1, 4).join(',').trim(),
              lat: parseFloat(item.lat),
              lng: parseFloat(item.lon),
              category: 'OUTSTATION' as const,
              source: 'OSM_LIVE' as const,
            };
          });
          setOsmDropResults(places);
        }
      } catch {
        // Ignore network errors
      } finally {
        setIsSearchingOsmDrop(false);
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [dropAddress]);

  // Ola Maps Live Search for active Multi-Stop input (with OSM fallback)
  useEffect(() => {
    if (activeStopIdx === null) {
      setOsmStopResults([]);
      setIsSearchingOsmStop(false);
      return;
    }
    const qText = (viaStops[activeStopIdx]?.label || '').trim();
    if (qText.length < 2) {
      setOsmStopResults([]);
      setIsSearchingOsmStop(false);
      return;
    }
    const timer = setTimeout(async () => {
      setIsSearchingOsmStop(true);
      try {
        const olaPlaces = await searchOlaPlacesAdmin(qText, { lat: 12.9141, lng: 74.8560 });
        if (olaPlaces.length > 0) {
          setOsmStopResults(olaPlaces as any);
          return;
        }
        const q = encodeURIComponent(`${qText}, India`);
        const res = await fetch(
          `https://nominatim.openstreetmap.org/search?format=json&q=${q}&countrycodes=in&limit=5&addressdetails=1`
        );
        if (res.ok) {
          const data = await res.json();
          const places: PlaceLocation[] = data.map((item: any) => {
            const parts = (item.display_name || '').split(',');
            return {
              label: parts[0]?.trim() || item.display_name,
              sublabel: parts.slice(1, 4).join(',').trim(),
              lat: parseFloat(item.lat),
              lng: parseFloat(item.lon),
              category: 'OUTSTATION' as const,
              source: 'OSM_LIVE' as const,
            };
          });
          setOsmStopResults(places);
        }
      } catch {
        // Ignore network errors
      } finally {
        setIsSearchingOsmStop(false);
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [viaStops, activeStopIdx]);

  // Exact driving distance recalculation (Ola Maps Directions primary, OSRM segment fallback)
  // Auto-geocodes any unpinned stops and calculates full loop for Round Trip & Tour
  const recalcDistance = useCallback(
    async (
      p: PlaceLocation,
      d: PlaceLocation,
      stopsOverride?: Array<{ label: string; lat?: number; lng?: number }>,
      tabOverride?: AdminTripTab
    ) => {
      const effectiveTab = tabOverride ?? uiTripTab;
      if (effectiveTab === 'LOCAL') {
        const pkgKm = localRentalHours * 10;
        setDistanceKm(String(pkgKm));
        setDistanceSource('AUTO');
        setRouteOneWayKm(null);
        return;
      }

      setIsCalculatingDistance(true);
      try {
        const rawStops = (stopsOverride ?? viaStops).filter((s) => s.label && s.label.trim().length > 0);
        const resolvedStops: Array<{ label: string; lat: number; lng: number }> = [];
        for (const s of rawStops) {
          if (typeof s.lat === 'number' && typeof s.lng === 'number' && s.lat !== 0 && s.lng !== 0) {
            resolvedStops.push({ label: s.label, lat: s.lat, lng: s.lng });
          } else {
            const geo = await geocodeOlaAddressAdmin(s.label).catch(() => null);
            if (geo && geo.lat && geo.lng) {
              resolvedStops.push({ label: s.label, lat: geo.lat, lng: geo.lng });
            }
          }
        }

        const isRoundLoop = effectiveTab === 'ROUND' || effectiveTab === 'TOUR';

        // 1. One-way leg: Pickup -> Stops -> Drop
        let oneWayKm =
          (await getOlaDirectionsDistanceAdmin(
            { lat: p.lat, lng: p.lng },
            { lat: d.lat, lng: d.lng },
            resolvedStops.map((s) => ({ lat: s.lat, lng: s.lng }))
          )) ?? 0;

        if (!oneWayKm) {
          const waypoints = [
            { lat: p.lat, lng: p.lng },
            ...resolvedStops.map((s) => ({ lat: s.lat, lng: s.lng })),
            { lat: d.lat, lng: d.lng },
          ];
          for (let i = 0; i < waypoints.length - 1; i++) {
            const seg = await calculateRouteDistance(
              waypoints[i].lat,
              waypoints[i].lng,
              waypoints[i + 1].lat,
              waypoints[i + 1].lng
            );
            oneWayKm += seg.distanceKm;
          }
        }

        const cleanOneWay = Math.max(Math.round(oneWayKm * 10) / 10, 1);
        let totalKm = cleanOneWay;

        if (isRoundLoop) {
          // Return leg: Drop -> Pickup (or exact loop if stops exist)
          const returnLegKm =
            resolvedStops.length > 0
              ? (await getOlaDirectionsDistanceAdmin(
                  { lat: d.lat, lng: d.lng },
                  { lat: p.lat, lng: p.lng }
                )) ?? cleanOneWay
              : cleanOneWay;
          totalKm = Math.max(Math.round((cleanOneWay + returnLegKm) * 10) / 10, 2);
          setRouteOneWayKm(cleanOneWay);
        } else {
          setRouteOneWayKm(null);
        }

        const effectiveType: TripType = isRoundLoop
          ? TripType.ROUND
          : effectiveTab === 'AIRPORT'
          ? TripType.AIRPORT
          : TripType.ONEWAY;

        setDistanceKm(String(totalKm));
        setDistanceSource('AUTO');
        const calculatedTotal = calculateFleetFare(selectedFleet, totalKm, effectiveType);
        setEstimatedFare(String(calculatedTotal));
        setAdvanceAmount(String(Math.round(calculatedTotal * 0.3)));
        setDriverPayeeAmount(String(Math.round(calculatedTotal * 0.77)));
      } catch {
        const geo = calculateGeoDistanceKm(p.lat, p.lng, d.lat, d.lng);
        const mult = (tabOverride ?? uiTripTab) === 'ROUND' || (tabOverride ?? uiTripTab) === 'TOUR' ? 2.5 : 1.25;
        const est = Math.max(Math.round(geo * mult * 10) / 10, 5);
        setDistanceKm(String(est));
        setDistanceSource('AUTO');
        handleDistanceChange(String(est));
      } finally {
        setIsCalculatingDistance(false);
      }
    },
    [selectedFleet, uiTripTab, localRentalHours, viaStops]
  );

  const handleSelectPickup = async (place: PlaceLocation) => {
    setPickupAddress(place.label);
    setIsPickupFocused(false);
    let resolved = place;
    if (!place.lat || !place.lng) {
      const geo = await geocodeOlaAddressAdmin(place.sublabel || place.label);
      if (geo) {
        resolved = { ...place, lat: geo.lat, lng: geo.lng };
      }
    }
    setPickupPlace(resolved);
    if (dropPlace && resolved.lat && resolved.lng && dropPlace.lat && dropPlace.lng) {
      recalcDistance(resolved, dropPlace);
    }
  };

  const handleSelectDrop = async (place: PlaceLocation) => {
    setDropAddress(place.label);
    setIsDropFocused(false);
    let resolved = place;
    if (!place.lat || !place.lng) {
      const geo = await geocodeOlaAddressAdmin(place.sublabel || place.label);
      if (geo) {
        resolved = { ...place, lat: geo.lat, lng: geo.lng };
      }
    }
    setDropPlace(resolved);
    if (pickupPlace && resolved.lat && resolved.lng && pickupPlace.lat && pickupPlace.lng) {
      recalcDistance(pickupPlace, resolved);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');

    const cleanPhone = customerPhone.replace(/\D/g, '');
    if (cleanPhone.length < 10) {
      setErrorMessage('Please enter a valid 10-digit customer mobile number.');
      return;
    }

    if (!pickupAddress.trim()) {
      setErrorMessage('Please specify the pickup address/location.');
      return;
    }

    if (uiTripTab !== 'LOCAL' && !dropAddress.trim()) {
      setErrorMessage('Please specify the drop address/location.');
      return;
    }

    const effectiveDropAddress =
      uiTripTab === 'LOCAL'
        ? dropAddress.trim() || `Local Rental (${localRentalHours} Hours / ${localRentalHours * 10} km)`
        : dropAddress.trim();

    const parsedDistance = parseFloat(distanceKm) || 0;
    if (parsedDistance <= 0) {
      setErrorMessage('Please select pickup & drop locations or enter trip distance in KM.');
      return;
    }

    const parsedFare = parseFloat(estimatedFare) || 0;
    if (parsedFare <= 0) {
      setErrorMessage('Please specify or verify the customer fare amount.');
      return;
    }

    const scheduledDateTime = `${pickupDate}T${pickupTime || '09:00'}:00.000+05:30`;

    setSubmitting(true);
    try {
      const payload = {
        customerPhone: `+91${cleanPhone.slice(-10)}`,
        customerName: customerName.trim() || undefined,
        customerEmail: customerEmail.trim() || undefined,
        tripType,
        category,
        fleetId: selectedFleet.id,
        fleetName: selectedFleet.name,
        pickupAddress: pickupAddress.trim(),
        dropAddress: effectiveDropAddress,
        pickupLat: pickupPlace?.lat || undefined,
        pickupLng: pickupPlace?.lng || undefined,
        dropLat: dropPlace?.lat || undefined,
        dropLng: dropPlace?.lng || undefined,
        scheduledAt: scheduledDateTime,
        returnDate: uiTripTab === 'ROUND' || uiTripTab === 'TOUR' ? returnDate : undefined,
        returnTime: uiTripTab === 'ROUND' || uiTripTab === 'TOUR' ? returnTime : undefined,
        localRentalHours: uiTripTab === 'LOCAL' ? localRentalHours : undefined,
        corporateMode: uiTripTab === 'CORPORATE' ? corporateMode : undefined,
        corporateFromDate: uiTripTab === 'CORPORATE' && corporateMode === 'DAILY' ? pickupDate : undefined,
        corporateToDate: uiTripTab === 'CORPORATE' && corporateMode === 'DAILY' ? corporateToDate : undefined,
        corporateIncludedDates:
          uiTripTab === 'CORPORATE' && corporateMode === 'DAILY'
            ? corporateIncludedDates.map((d) => d.iso)
            : undefined,
        corporateExcludedDates:
          uiTripTab === 'CORPORATE' && corporateMode === 'DAILY' ? corporateExcludedDates : undefined,
        corporatePickupTimes: uiTripTab === 'CORPORATE' ? allCorporatePickupTimes : undefined,
        corporateTotalRides: uiTripTab === 'CORPORATE' ? corporateTotalRides : undefined,
        bookingMode: uiTripTab,
        distanceKm: parsedDistance,
        estimatedFare: parsedFare,
        advanceAmount: parseFloat(advanceAmount) || 0,
        advancePaymentStatus,
        driverAllowance: selectedLiveQuote?.pricing?.driverAllowance ?? undefined,
        driverPayeeAmount: parseFloat(driverPayeeAmount) || undefined,
        assignedDriverId: assignedDriverId || undefined,
        passengers,
        luggage: luggageSummary,
        luggageDetails: {
          small: smallBags,
          medium: mediumBags,
          large: largeBags,
          extraLarge: extraLargeBags,
        },
        hasCarrier: requestCarrier,
        hasPet: isPetFriendly,
        petType: isPetFriendly ? selectedPetType : undefined,
        isSeniorCitizen,
        isBabyOnBoard,
        isPregnancyFriendly,
        isHandicapped,
        needAirportDrop,
        needAirportPickup,
        needReturnJourney,
        flightNumber: flightNumber.trim() || undefined,
        preferredLanguage,
        specialRequirements: compiledSpecialRequirements || undefined,
        notes: notes.trim() || undefined,
        viaStops: viaStops.filter((s) => s.label.trim().length > 0).map((s) => ({
          label: s.label.trim(),
          ...(typeof s.lat === 'number' && typeof s.lng === 'number' ? { lat: s.lat, lng: s.lng } : {}),
        })),
        stops: viaStops.filter((s) => s.label.trim().length > 0).map((s) => ({
          label: s.label.trim(),
          ...(typeof s.lat === 'number' && typeof s.lng === 'number' ? { lat: s.lat, lng: s.lng } : {}),
        })),
      };

      const res = await fetch('/api/admin/bookings', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to create booking');
      }

      setSuccessToast(`Booking ${data.booking?.humanReadableRef || ''} confirmed!`);
      setTimeout(() => {
        onSuccess(data.booking);
      }, 700);
    } catch (err: any) {
      setErrorMessage(err.message || 'An error occurred while creating the booking');
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
      <div className="bg-white rounded-2xl shadow-2xl max-w-4xl w-full border border-slate-200 overflow-hidden flex flex-col max-h-[92vh] animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="px-5 py-4 bg-gradient-to-r from-slate-900 to-slate-800 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center space-x-2.5">
            <div className="w-8 h-8 rounded-lg bg-amber-500/20 border border-amber-400/40 flex items-center justify-center text-amber-400 font-extrabold text-lg">
              +
            </div>
            <div>
              <h2 className="text-base font-bold text-white tracking-tight">Book Trip for Customer</h2>
              <p className="text-xs text-slate-300">
                Create & dispatch an official booking via Customer Phone Number
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-700/50 transition cursor-pointer"
          >
            <IconX className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <form onSubmit={handleSubmit} className="p-5 overflow-y-auto space-y-5 text-xs text-slate-700">
          {errorMessage && (
            <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl flex items-center space-x-2">
              <IconAlert className="w-4 h-4 shrink-0 text-rose-500" />
              <span className="font-medium">{errorMessage}</span>
            </div>
          )}

          {successToast && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl flex items-center space-x-2">
              <IconCheckCircle className="w-4 h-4 shrink-0 text-emerald-600" />
              <span className="font-bold">{successToast}</span>
            </div>
          )}

          {/* 1. CUSTOMER INFO */}
          <div className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-800 uppercase tracking-wider text-[11px] flex items-center space-x-1.5">
                <IconUser className="w-3.5 h-3.5 text-slate-500" />
                <span>1. Customer Details</span>
              </span>
              {existingCustomerInfo && (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 border border-emerald-300 flex items-center space-x-1">
                  <span>✓ Existing Customer:</span>
                  <span className="underline">{existingCustomerInfo.fullName || 'Registered'}</span>
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Customer Phone <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <span className="absolute left-2.5 top-2 text-slate-400 text-xs font-semibold">+91</span>
                  <input
                    type="tel"
                    required
                    placeholder="9481086058"
                    value={customerPhone}
                    onChange={(e) => handlePhoneChange(e.target.value)}
                    className="w-full pl-10 pr-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-medium focus:ring-2 focus:ring-amber-500 focus:outline-hidden"
                  />
                  {isLookingUpPhone && (
                    <span className="absolute right-2.5 top-2 text-[10px] text-amber-600 font-semibold animate-pulse">
                      Searching...
                    </span>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Passenger Name</label>
                <input
                  type="text"
                  placeholder="e.g. Rakshith"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-medium focus:ring-2 focus:ring-amber-500 focus:outline-hidden"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Email (Optional)</label>
                <input
                  type="email"
                  placeholder="customer@gmail.com"
                  value={customerEmail}
                  onChange={(e) => setCustomerEmail(e.target.value)}
                  className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-medium focus:ring-2 focus:ring-amber-500 focus:outline-hidden"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  AI Call Reminder Language
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { code: 'en', label: 'English' },
                      { code: 'kn', label: 'ಕನ್ನಡ' },
                      { code: 'hi', label: 'हिन्दी' },
                    ] as const
                  ).map((langOpt) => (
                    <button
                      key={langOpt.code}
                      type="button"
                      onClick={() => setPreferredLanguage(langOpt.code)}
                      className={`py-1.5 px-2 rounded-lg text-[11px] font-bold border transition-colors ${
                        preferredLanguage === langOpt.code
                          ? 'bg-amber-500 border-amber-500 text-slate-900'
                          : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {langOpt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* 2. ROUTE & TRIP TYPE */}
          <div className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-slate-800 uppercase tracking-wider text-[11px] flex items-center space-x-1.5">
                <IconMapPin className="w-3.5 h-3.5 text-slate-500" />
                <span>2. Trip Route & Schedule</span>
              </span>

              {/* All 6 Customer Trip Type Tabs */}
              <div className="flex flex-wrap items-center bg-slate-200 p-0.5 rounded-lg text-[10px] font-bold gap-0.5">
                {(
                  [
                    { id: 'ONEWAY', label: 'ONE WAY' },
                    { id: 'ROUND', label: 'ROUND TRIP' },
                    { id: 'LOCAL', label: 'LOCAL RENTAL' },
                    { id: 'AIRPORT', label: 'AIRPORT' },
                    { id: 'CORPORATE', label: 'CORPORATE' },
                    { id: 'TOUR', label: 'TOUR' },
                  ] as Array<{ id: AdminTripTab; label: string }>
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => handleUiTripTabChange(t.id)}
                    className={`px-2.5 py-1 rounded-md transition cursor-pointer ${
                      uiTripTab === t.id
                        ? 'bg-orange-600 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Corporate Mode Selector: Book Once vs Daily Rides */}
            {uiTripTab === 'CORPORATE' && (
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setCorporateMode('ONCE')}
                  className={`p-2.5 rounded-xl border text-left transition cursor-pointer flex items-center space-x-2.5 ${
                    corporateMode === 'ONCE'
                      ? 'bg-slate-900/5 border-slate-900 ring-1 ring-slate-900'
                      : 'bg-white border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <span
                    className={`w-4 h-4 rounded-full flex items-center justify-center text-[10px] font-bold ${
                      corporateMode === 'ONCE' ? 'bg-slate-900 text-white' : 'border border-slate-300'
                    }`}
                  >
                    {corporateMode === 'ONCE' ? '✓' : ''}
                  </span>
                  <div>
                    <div className="text-xs font-bold text-slate-900">Book Once</div>
                    <div className="text-[10px] text-slate-500">Single day ride</div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setCorporateMode('DAILY')}
                  className={`p-2.5 rounded-xl border text-left transition cursor-pointer flex items-center space-x-2.5 ${
                    corporateMode === 'DAILY'
                      ? 'bg-slate-900/5 border-slate-900 ring-1 ring-slate-900'
                      : 'bg-white border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <span
                    className={`w-4 h-4 rounded-full flex items-center justify-center text-[10px] font-bold ${
                      corporateMode === 'DAILY' ? 'bg-slate-900 text-white' : 'border border-slate-300'
                    }`}
                  >
                    {corporateMode === 'DAILY' ? '✓' : ''}
                  </span>
                  <div>
                    <div className="text-xs font-bold text-slate-900">Daily Rides</div>
                    <div className="text-[10px] text-slate-500">Daily commute</div>
                  </div>
                </button>
              </div>
            )}

            <div className={`grid grid-cols-1 ${uiTripTab === 'LOCAL' ? '' : 'sm:grid-cols-[1fr_auto_1fr]'} gap-2.5 items-end`}>
              {/* Pickup Address Autocomplete */}
              <div className="relative" ref={pickupContainerRef}>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-[11px] font-semibold text-slate-600">
                    Pickup Address / Landmark <span className="text-rose-500">*</span>
                  </label>
                  {pickupPlace && (
                    <span className="text-[10px] text-emerald-700 font-bold bg-emerald-50 px-1.5 py-0.2 rounded border border-emerald-200 flex items-center space-x-1">
                      <span>Pinned</span>
                    </span>
                  )}
                </div>
                <div className="relative">
                  <input
                    type="text"
                    required
                    placeholder="e.g. Mangaluru Airport (IXE) or Kadri, Mangalore"
                    value={pickupAddress}
                    onFocus={() => setIsPickupFocused(true)}
                    onChange={(e) => {
                      setPickupAddress(e.target.value);
                      setIsPickupFocused(true);
                      if (!e.target.value) setPickupPlace(null);
                    }}
                    className="w-full pl-3 pr-8 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-medium focus:ring-2 focus:ring-amber-500 focus:outline-hidden transition"
                  />
                  {pickupAddress && (
                    <button
                      type="button"
                      onClick={() => {
                        setPickupAddress('');
                        setPickupPlace(null);
                        setIsPickupFocused(false);
                      }}
                      className="absolute right-2 top-2 text-slate-400 hover:text-slate-600 p-0.5 rounded cursor-pointer"
                      title="Clear"
                    >
                      <IconX className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* Dropdown Menu */}
                {isPickupFocused && (
                  <div className="absolute left-0 right-0 top-full mt-1.5 bg-white border border-slate-200 rounded-xl shadow-2xl max-h-60 overflow-y-auto z-50 divide-y divide-slate-100">
                    <div className="px-3 py-1.5 bg-slate-50 text-[10px] font-bold text-slate-500 uppercase tracking-wider flex items-center justify-between sticky top-0 z-10 border-b border-slate-100">
                      <span>{pickupAddress.trim() ? 'Matching Locations' : 'Popular Pickup Hubs'}</span>
                      {isSearchingOsmPickup && (
                        <span className="text-amber-600 font-medium flex items-center space-x-1">
                          <span className="w-2 h-2 border-2 border-amber-500 border-t-transparent rounded-full animate-spin inline-block" />
                          <span>Searching map...</span>
                        </span>
                      )}
                    </div>

                    {filteredPickupPresets.map((loc, idx) => {
                      const badge =
                        loc.category === 'AIRPORTS'
                          ? { text: 'Airport', bg: 'bg-sky-50 text-sky-700 border-sky-200' }
                          : loc.category === 'MANGALURU'
                          ? { text: 'Coastal', bg: 'bg-emerald-50 text-emerald-700 border-emerald-200' }
                          : { text: 'Outstation', bg: 'bg-amber-50 text-amber-700 border-amber-200' };
                      return (
                        <button
                          key={`preset-p-${idx}-${loc.label}`}
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            handleSelectPickup(loc);
                          }}
                          className="w-full text-left px-3 py-2 hover:bg-amber-50/60 transition flex items-center justify-between group cursor-pointer"
                        >
                          <div className="flex items-center space-x-2.5 min-w-0 pr-2">
                            <IconMapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-800 text-xs truncate group-hover:text-amber-600">
                                {loc.label}
                              </div>
                              {loc.sublabel && (
                                <div className="text-[10px] text-slate-400 truncate">{loc.sublabel}</div>
                              )}
                            </div>
                          </div>
                          <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full border shrink-0 ${badge.bg}`}>
                            {badge.text}
                          </span>
                        </button>
                      );
                    })}

                    {osmPickupResults.length > 0 && (
                      <>
                        <div className="px-3 py-1 bg-slate-50 text-[10px] font-bold text-slate-400 uppercase tracking-wider border-y border-slate-100">
                          {(osmPickupResults[0] as any)?.source === 'OLA_MAPS'
                            ? 'Live Ola Maps Results'
                            : 'Live OpenStreetMap Results'}
                        </div>
                        {osmPickupResults.map((loc, idx) => (
                          <button
                            key={`osm-p-${idx}-${loc.label}`}
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              handleSelectPickup(loc);
                            }}
                            className="w-full text-left px-3 py-2 hover:bg-amber-50/60 transition flex items-center justify-between group cursor-pointer"
                          >
                            <div className="flex items-center space-x-2.5 min-w-0 pr-2">
                              <IconMapPin className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                              <div className="min-w-0">
                                <div className="font-semibold text-slate-800 text-xs truncate group-hover:text-amber-600">
                                  {loc.label}
                                </div>
                                {loc.sublabel && (
                                  <div className="text-[10px] text-slate-400 truncate">{loc.sublabel}</div>
                                )}
                              </div>
                            </div>
                            <span
                              className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full border shrink-0 ${
                                (loc as any).source === 'OLA_MAPS'
                                  ? 'bg-sky-50 text-sky-700 border-sky-200'
                                  : 'bg-purple-50 text-purple-700 border-purple-200'
                              }`}
                            >
                              {(loc as any).source === 'OLA_MAPS' ? 'Ola Maps' : 'Live OSM'}
                            </span>
                          </button>
                        ))}
                      </>
                    )}

                    {filteredPickupPresets.length === 0 && osmPickupResults.length === 0 && (
                      <div className="p-3 text-center text-slate-400 text-xs">
                        {isSearchingOsmPickup
                          ? 'Searching map locations...'
                          : 'No preset matches. You can keep typing any custom address.'}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Swap Pickup <-> Drop button */}
              {uiTripTab !== 'LOCAL' && (
                <div className="flex justify-center sm:pb-1">
                  <button
                    type="button"
                    onClick={handleSwapLocations}
                    title="Swap Pickup and Drop"
                    className="w-8 h-8 rounded-full bg-white border border-slate-300 hover:border-orange-500 hover:text-orange-600 text-slate-600 flex items-center justify-center shadow-2xs transition cursor-pointer text-xs font-bold"
                  >
                    ⇄
                  </button>
                </div>
              )}

              {/* Drop Address Autocomplete (hidden for Local Rental) */}
              {uiTripTab !== 'LOCAL' && (
              <div className="relative" ref={dropContainerRef}>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-[11px] font-semibold text-slate-600">
                    Drop Address / City <span className="text-rose-500">*</span>
                  </label>
                  {dropPlace && (
                    <span className="text-[10px] text-emerald-700 font-bold bg-emerald-50 px-1.5 py-0.2 rounded border border-emerald-200 flex items-center space-x-1">
                      <span>Pinned</span>
                    </span>
                  )}
                </div>
                <div className="relative">
                  <input
                    type="text"
                    required
                    placeholder="e.g. Kempegowda Intl Airport (BLR) or Udupi"
                    value={dropAddress}
                    onFocus={() => setIsDropFocused(true)}
                    onChange={(e) => {
                      setDropAddress(e.target.value);
                      setIsDropFocused(true);
                      if (!e.target.value) setDropPlace(null);
                    }}
                    className="w-full pl-3 pr-8 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-medium focus:ring-2 focus:ring-amber-500 focus:outline-hidden transition"
                  />
                  {dropAddress && (
                    <button
                      type="button"
                      onClick={() => {
                        setDropAddress('');
                        setDropPlace(null);
                        setIsDropFocused(false);
                      }}
                      className="absolute right-2 top-2 text-slate-400 hover:text-slate-600 p-0.5 rounded cursor-pointer"
                      title="Clear"
                    >
                      <IconX className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* Dropdown Menu */}
                {isDropFocused && (
                  <div className="absolute left-0 right-0 top-full mt-1.5 bg-white border border-slate-200 rounded-xl shadow-2xl max-h-60 overflow-y-auto z-50 divide-y divide-slate-100">
                    <div className="px-3 py-1.5 bg-slate-50 text-[10px] font-bold text-slate-500 uppercase tracking-wider flex items-center justify-between sticky top-0 z-10 border-b border-slate-100">
                      <span>{dropAddress.trim() ? 'Matching Destinations' : 'Popular Destinations'}</span>
                      {isSearchingOsmDrop && (
                        <span className="text-amber-600 font-medium flex items-center space-x-1">
                          <span className="w-2 h-2 border-2 border-amber-500 border-t-transparent rounded-full animate-spin inline-block" />
                          <span>Searching map...</span>
                        </span>
                      )}
                    </div>

                    {filteredDropPresets.map((loc, idx) => {
                      const badge =
                        loc.category === 'AIRPORTS'
                          ? { text: 'Airport', bg: 'bg-sky-50 text-sky-700 border-sky-200' }
                          : loc.category === 'MANGALURU'
                          ? { text: 'Coastal', bg: 'bg-emerald-50 text-emerald-700 border-emerald-200' }
                          : { text: 'Outstation', bg: 'bg-amber-50 text-amber-700 border-amber-200' };
                      return (
                        <button
                          key={`preset-d-${idx}-${loc.label}`}
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            handleSelectDrop(loc);
                          }}
                          className="w-full text-left px-3 py-2 hover:bg-amber-50/60 transition flex items-center justify-between group cursor-pointer"
                        >
                          <div className="flex items-center space-x-2.5 min-w-0 pr-2">
                            <IconMapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-800 text-xs truncate group-hover:text-amber-600">
                                {loc.label}
                              </div>
                              {loc.sublabel && (
                                <div className="text-[10px] text-slate-400 truncate">{loc.sublabel}</div>
                              )}
                            </div>
                          </div>
                          <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full border shrink-0 ${badge.bg}`}>
                            {badge.text}
                          </span>
                        </button>
                      );
                    })}

                    {osmDropResults.length > 0 && (
                      <>
                        <div className="px-3 py-1 bg-slate-50 text-[10px] font-bold text-slate-400 uppercase tracking-wider border-y border-slate-100">
                          {(osmDropResults[0] as any)?.source === 'OLA_MAPS'
                            ? 'Live Ola Maps Results'
                            : 'Live OpenStreetMap Results'}
                        </div>
                        {osmDropResults.map((loc, idx) => (
                          <button
                            key={`osm-d-${idx}-${loc.label}`}
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              handleSelectDrop(loc);
                            }}
                            className="w-full text-left px-3 py-2 hover:bg-amber-50/60 transition flex items-center justify-between group cursor-pointer"
                          >
                            <div className="flex items-center space-x-2.5 min-w-0 pr-2">
                              <IconMapPin className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                              <div className="min-w-0">
                                <div className="font-semibold text-slate-800 text-xs truncate group-hover:text-amber-600">
                                  {loc.label}
                                </div>
                                {loc.sublabel && (
                                  <div className="text-[10px] text-slate-400 truncate">{loc.sublabel}</div>
                                )}
                              </div>
                            </div>
                            <span
                              className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full border shrink-0 ${
                                (loc as any).source === 'OLA_MAPS'
                                  ? 'bg-sky-50 text-sky-700 border-sky-200'
                                  : 'bg-purple-50 text-purple-700 border-purple-200'
                              }`}
                            >
                              {(loc as any).source === 'OLA_MAPS' ? 'Ola Maps' : 'Live OSM'}
                            </span>
                          </button>
                        ))}
                      </>
                    )}

                    {filteredDropPresets.length === 0 && osmDropResults.length === 0 && (
                      <div className="p-3 text-center text-slate-400 text-xs">
                        {isSearchingOsmDrop
                          ? 'Searching map destinations...'
                          : 'No preset matches. You can keep typing any custom address.'}
                      </div>
                    )}
                  </div>
                )}
              </div>
              )}
            </div>

            {/* Instant Nearby Active Drivers around Pickup (pure Haversine, zero extra server load) */}
            {nearbyDriversStats && (
              <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl px-3 py-2 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-emerald-900 flex items-center space-x-1.5">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse inline-block" />
                    <span>Nearby Live Drivers around Pickup:</span>
                  </span>
                  <div className="flex items-center gap-1.5 text-[10px] font-extrabold">
                    <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white">
                      {nearbyDriversStats.within5} within 5 km
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-sky-600 text-white">
                      {nearbyDriversStats.within15} within 15 km
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-slate-700 text-white">
                      {nearbyDriversStats.within30} within 30 km
                    </span>
                  </div>
                </div>
                {nearbyDriversStats.nearest.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] text-emerald-700 font-semibold">Nearest (click to assign):</span>
                    {nearbyDriversStats.nearest.map(({ driver: d, km }) => {
                      const isPicked = assignedDriverId === d.id;
                      return (
                        <button
                          key={`near-drv-${d.id}`}
                          type="button"
                          onClick={() => setAssignedDriverId(isPicked ? '' : d.id)}
                          className={`px-2 py-0.5 rounded-lg text-[10px] font-bold border transition cursor-pointer ${
                            isPicked
                              ? 'bg-emerald-700 text-white border-emerald-800'
                              : 'bg-white text-slate-800 border-emerald-300 hover:bg-emerald-100'
                          }`}
                        >
                          🟢 {d.user?.fullName || 'Driver'} • {km} km
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="text-[10px] text-emerald-800/80">
                    No active drivers with live GPS pinged near this pickup in the last 5 minutes.
                  </div>
                )}
              </div>
            )}

            {/* Local Rental Duration & Distance Packages */}
            {uiTripTab === 'LOCAL' && (
              <div className="space-y-1.5">
                <span className="block text-[10px] font-bold text-slate-600 uppercase tracking-wider">
                  Rental Duration & Distance
                </span>
                <div className="grid grid-cols-3 gap-2.5">
                  {([4, 8, 12] as const).map((hrs) => {
                    const active = localRentalHours === hrs;
                    return (
                      <button
                        key={hrs}
                        type="button"
                        onClick={() => applyLocalPackage(hrs)}
                        className={`p-2.5 rounded-xl border text-center transition cursor-pointer ${
                          active
                            ? 'bg-white border-slate-900 ring-1 ring-slate-900 shadow-xs'
                            : 'bg-white border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        <div className="text-xs font-extrabold text-slate-900">{hrs} Hours</div>
                        <div className="text-[10px] text-slate-500">{hrs * 10} km included</div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Multiple Stops (Via Stops — available for One Way, Round Trip, Airport, Corporate, Tour) */}
            {uiTripTab !== 'LOCAL' && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-slate-600">
                  Intermediate Stops {viaStops.length > 0 ? `(${viaStops.length})` : '(Optional)'}
                </span>
                <button
                  type="button"
                  disabled={viaStops.length > 0 && !viaStops[viaStops.length - 1]?.label?.trim()}
                  onClick={() => {
                    if (viaStops.length > 0 && !viaStops[viaStops.length - 1]?.label?.trim()) return;
                    const nextIdx = viaStops.length;
                    setViaStops((prev) => [...prev, { label: '' }]);
                    setActiveStopIdx(nextIdx);
                    setOsmStopResults([]);
                  }}
                  className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 disabled:opacity-45 disabled:cursor-not-allowed text-amber-700 border border-amber-200 text-[11px] font-bold transition cursor-pointer"
                >
                  <span>+ Add a Stop</span>
                </button>
              </div>

              {viaStops.length > 0 && (
                <div className="space-y-2">
                  {viaStops.map((stop, sIdx) => (
                    <div key={`admin-via-stop-${sIdx}`} className="relative">
                      <div className="flex items-center space-x-2">
                        <span className="w-5 h-5 rounded-full bg-amber-500 text-white text-[10px] font-extrabold flex items-center justify-center shrink-0">
                          {sIdx + 1}
                        </span>
                        <div className="relative flex-1">
                          <input
                            type="text"
                            placeholder={`Stop ${sIdx + 1} address or landmark...`}
                            value={stop.label}
                            onFocus={() => setActiveStopIdx(sIdx)}
                            onChange={(e) => {
                              const val = e.target.value;
                              setActiveStopIdx(sIdx);
                              setViaStops((prev) =>
                                prev.map((item, idx) =>
                                  idx === sIdx ? { label: val } : item
                                )
                              );
                            }}
                            className="w-full pl-3 pr-8 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-medium focus:ring-2 focus:ring-amber-500 focus:outline-hidden transition"
                          />
                          {typeof stop.lat === 'number' && typeof stop.lng === 'number' && (
                            <span className="absolute right-2 top-1.5 text-[10px] text-emerald-700 font-bold bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">
                              Pinned
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const nextStops = viaStops.filter((_, idx) => idx !== sIdx);
                            setViaStops(nextStops);
                            setActiveStopIdx(null);
                            setOsmStopResults([]);
                            if (pickupPlace && dropPlace) {
                              recalcDistance(pickupPlace, dropPlace, nextStops);
                            }
                          }}
                          className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 transition cursor-pointer"
                          title="Remove stop"
                        >
                          <IconX className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {activeStopIdx === sIdx && (osmStopResults.length > 0 || isSearchingOsmStop) && (
                        <div className="absolute left-7 right-8 top-full mt-1 bg-white border border-slate-200 rounded-xl shadow-2xl max-h-48 overflow-y-auto z-50 divide-y divide-slate-100">
                          {isSearchingOsmStop && osmStopResults.length === 0 && (
                            <div className="px-3 py-2 text-[11px] text-slate-400">Searching stop locations...</div>
                          )}
                          {osmStopResults.map((loc, rIdx) => (
                            <button
                              key={`stop-res-${sIdx}-${rIdx}`}
                              type="button"
                              onMouseDown={async (e) => {
                                e.preventDefault();
                                let lat = loc.lat;
                                let lng = loc.lng;
                                if (!lat || !lng) {
                                  const geo = await geocodeOlaAddressAdmin(loc.sublabel || loc.label);
                                  if (geo) {
                                    lat = geo.lat;
                                    lng = geo.lng;
                                  }
                                }
                                const nextStops = viaStops.map((item, idx) =>
                                  idx === sIdx ? { label: loc.label, lat, lng } : item
                                );
                                setViaStops(nextStops);
                                setActiveStopIdx(null);
                                setOsmStopResults([]);
                                if (pickupPlace && dropPlace) {
                                  recalcDistance(pickupPlace, dropPlace, nextStops);
                                }
                              }}
                              className="w-full text-left px-3 py-2 hover:bg-amber-50/60 transition flex items-center justify-between cursor-pointer"
                            >
                              <div className="min-w-0 pr-2">
                                <div className="font-semibold text-slate-800 text-xs truncate">{loc.label}</div>
                                {loc.sublabel && (
                                  <div className="text-[10px] text-slate-400 truncate">{loc.sublabel}</div>
                                )}
                              </div>
                              <span
                                className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full border shrink-0 ${
                                  (loc as any).source === 'OLA_MAPS'
                                    ? 'bg-sky-50 text-sky-700 border-sky-200'
                                    : 'bg-purple-50 text-purple-700 border-purple-200'
                                }`}
                              >
                                {(loc as any).source === 'OLA_MAPS' ? 'Ola Maps' : 'Live OSM'}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
            )}

            {/* CORPORATE: Daily Rides Schedule (From/To Date + Exclude Dates + Exclude Weekends + Multiple Daily Pickup Times) */}
            {uiTripTab === 'CORPORATE' && corporateMode === 'DAILY' ? (
              <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-orange-600 flex items-center space-x-1.5">
                    <IconCalendar className="w-3.5 h-3.5" />
                    <span>Daily Rides Schedule</span>
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full bg-slate-900 text-white text-[10px] font-bold">
                    {corporateTotalRides} {corporateTotalRides === 1 ? 'Ride' : 'Rides'}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                      From Date <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="date"
                      required
                      value={pickupDate}
                      onChange={(e) => {
                        setPickupDate(e.target.value);
                        if (corporateToDate && e.target.value > corporateToDate) {
                          setCorporateToDate(e.target.value);
                        }
                      }}
                      className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-medium focus:ring-2 focus:ring-amber-500 focus:outline-hidden"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                      To Date <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="date"
                      required
                      min={pickupDate}
                      value={corporateToDate}
                      onChange={(e) => setCorporateToDate(e.target.value)}
                      className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-medium focus:ring-2 focus:ring-amber-500 focus:outline-hidden"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-[10px] font-bold text-slate-500 uppercase">
                        Exact Distance (KM)
                      </label>
                      {isCalculatingDistance ? (
                        <span className="text-[10px] text-amber-600 font-semibold animate-pulse">Calculating...</span>
                      ) : distanceSource === 'AUTO' && pickupPlace && dropPlace ? (
                        <span className="text-[9px] font-bold text-emerald-700 bg-emerald-50 px-1.5 rounded border border-emerald-200">
                          Exact Route
                        </span>
                      ) : null}
                    </div>
                    <input
                      type="number"
                      min="0.1"
                      step="0.1"
                      placeholder="Auto or enter KM"
                      value={distanceKm}
                      onChange={(e) => {
                        setDistanceSource('MANUAL');
                        handleDistanceChange(e.target.value);
                      }}
                      className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-medium focus:ring-2 focus:ring-amber-500 focus:outline-hidden"
                    />
                  </div>
                </div>

                {/* Included / Excluded Dates Picker */}
                {corporateDateRange.length > 0 && (
                  <div className="border border-slate-200 rounded-xl p-2.5 space-y-2 bg-slate-50/60">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-bold text-slate-800">
                          Included Dates ({corporateIncludedDates.length})
                        </div>
                        <div className="text-[10px] text-slate-500">
                          Tap any date below to exclude it from schedule
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={handleToggleExcludeWeekends}
                        className="px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-[10px] font-bold text-slate-700 transition cursor-pointer"
                      >
                        {corporateDateRange.filter((d) => d.isWeekend).every((d) => corporateExcludedDates.includes(d.iso)) &&
                        corporateDateRange.some((d) => d.isWeekend)
                          ? 'Include Weekends (Sat/Sun)'
                          : 'Exclude Weekends (Sat/Sun)'}
                      </button>
                    </div>

                    <div className="grid grid-cols-4 sm:grid-cols-7 gap-1.5 max-h-40 overflow-y-auto pr-0.5">
                      {corporateDateRange.map((d) => {
                        const isExcluded = corporateExcludedDates.includes(d.iso);
                        return (
                          <button
                            key={d.iso}
                            type="button"
                            onClick={() => toggleCorporateExcludeDate(d.iso)}
                            className={`p-2 rounded-xl border text-center transition cursor-pointer ${
                              isExcluded
                                ? 'bg-slate-100 border-slate-200 opacity-55'
                                : 'bg-white border-slate-300 hover:border-orange-400 shadow-2xs'
                            }`}
                          >
                            <div className="text-[9px] font-bold text-slate-500">{d.dayName}</div>
                            <div className={`text-sm font-extrabold ${isExcluded ? 'line-through text-slate-400' : 'text-slate-900'}`}>
                              {d.dayNum}
                            </div>
                            <div className="text-[9px] text-slate-500">{d.monthShort}</div>
                            <span
                              className={`mt-1 inline-block px-1.5 py-0.5 rounded text-[8.5px] font-bold ${
                                isExcluded ? 'bg-rose-100 text-rose-700' : 'bg-emerald-100 text-emerald-700'
                              }`}
                            >
                              {isExcluded ? 'Excluded' : 'Ride'}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Daily Pickup Times (Multiple) */}
                <div className="space-y-2 pt-1 border-t border-slate-100">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold text-slate-600 uppercase tracking-wider">
                      Daily Pickup Times ({allCorporatePickupTimes.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => setCorporateExtraTimes((prev) => [...prev, '18:00'])}
                      className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-full bg-slate-900 hover:bg-slate-800 text-white text-[10px] font-bold transition cursor-pointer"
                    >
                      <span>+ Add Pickup Time</span>
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div className="flex items-center justify-between bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5">
                      <div>
                        <div className="text-[9px] font-bold text-slate-500">Morning / Primary Pickup</div>
                        <input
                          type="time"
                          required
                          value={pickupTime}
                          onChange={(e) => setPickupTime(e.target.value)}
                          className="text-xs font-bold text-slate-900 bg-transparent focus:outline-hidden"
                        />
                      </div>
                    </div>
                    {corporateExtraTimes.map((tm, tIdx) => (
                      <div
                        key={`daily-tm-${tIdx}`}
                        className="flex items-center justify-between bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5"
                      >
                        <div>
                          <div className="text-[9px] font-bold text-slate-500">Pickup Time {tIdx + 2}</div>
                          <input
                            type="time"
                            value={tm}
                            onChange={(e) =>
                              setCorporateExtraTimes((prev) => prev.map((v, i) => (i === tIdx ? e.target.value : v)))
                            }
                            className="text-xs font-bold text-slate-900 bg-transparent focus:outline-hidden"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => setCorporateExtraTimes((prev) => prev.filter((_, i) => i !== tIdx))}
                          className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                          title="Remove pickup time"
                        >
                          <IconX className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
            <>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  {uiTripTab === 'ROUND' || uiTripTab === 'TOUR' ? 'Departure Date' : 'Pickup Date'}{' '}
                  <span className="text-rose-500">*</span>
                </label>
                <input
                  type="date"
                  required
                  value={pickupDate}
                  onChange={(e) => setPickupDate(e.target.value)}
                  className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-medium focus:ring-2 focus:ring-amber-500 focus:outline-hidden"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-[11px] font-semibold text-slate-600">
                    {uiTripTab === 'ROUND' || uiTripTab === 'TOUR'
                      ? 'Departure Time'
                      : uiTripTab === 'CORPORATE'
                      ? 'Primary Pickup Time'
                      : 'Pickup Time'}{' '}
                    <span className="text-rose-500">*</span>
                  </label>
                  {uiTripTab === 'CORPORATE' && (
                    <button
                      type="button"
                      onClick={() => setCorporateExtraTimes((prev) => [...prev, '18:00'])}
                      className="inline-flex items-center space-x-0.5 px-2 py-0.5 rounded-full bg-slate-900 hover:bg-slate-800 text-white text-[9.5px] font-bold cursor-pointer"
                    >
                      <span>+ Add Time</span>
                    </button>
                  )}
                </div>
                <input
                  type="time"
                  required
                  value={pickupTime}
                  onChange={(e) => setPickupTime(e.target.value)}
                  className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-medium focus:ring-2 focus:ring-amber-500 focus:outline-hidden"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-[11px] font-semibold text-slate-600">
                    Exact Distance (KM)
                  </label>
                  {isCalculatingDistance ? (
                    <span className="text-[10px] text-amber-600 font-semibold animate-pulse flex items-center space-x-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-amber-500 inline-block animate-ping" />
                      <span>Calculating...</span>
                    </span>
                  ) : distanceSource === 'AUTO' && (uiTripTab === 'LOCAL' || (pickupPlace && dropPlace)) ? (
                    <span
                      className="text-[9px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.2 rounded border border-emerald-200"
                      title="Calculated from exact road route including stops"
                    >
                      {uiTripTab === 'LOCAL'
                        ? `${localRentalHours}h Pkg`
                        : routeOneWayKm
                        ? `Round (${routeOneWayKm} km/way)`
                        : viaStops.filter((s) => s.label.trim()).length > 0
                        ? `Via ${viaStops.filter((s) => s.label.trim()).length} Stop${viaStops.filter((s) => s.label.trim()).length > 1 ? 's' : ''}`
                        : 'Exact Route'}
                    </span>
                  ) : null}
                </div>
                <input
                  type="number"
                  min="0.1"
                  step="0.1"
                  placeholder="Auto or enter KM"
                  value={distanceKm}
                  onChange={(e) => {
                    setDistanceSource('MANUAL');
                    handleDistanceChange(e.target.value);
                  }}
                  className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-medium focus:ring-2 focus:ring-amber-500 focus:outline-hidden"
                />
              </div>
            </div>

            {/* Return Schedule for Round Trip & Tour */}
            {(uiTripTab === 'ROUND' || uiTripTab === 'TOUR') && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 border-t border-slate-200/80">
                <div>
                  <label className="block text-[11px] font-semibold text-amber-700 mb-1">
                    Return Date <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="date"
                    required
                    min={pickupDate}
                    value={returnDate}
                    onChange={(e) => setReturnDate(e.target.value)}
                    className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-medium focus:ring-2 focus:ring-amber-500 focus:outline-hidden"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-amber-700 mb-1">
                    Return Time <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="time"
                    required
                    value={returnTime}
                    onChange={(e) => setReturnTime(e.target.value)}
                    className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-medium focus:ring-2 focus:ring-amber-500 focus:outline-hidden"
                  />
                </div>
              </div>
            )}

            {/* Additional Pickup Times for Corporate Book Once */}
            {uiTripTab === 'CORPORATE' && corporateExtraTimes.length > 0 && (
              <div className="bg-white border border-slate-200 rounded-xl p-2.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold text-slate-600 uppercase">
                    Additional Pickup Times ({corporateExtraTimes.length + 1} Total Rides)
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {corporateExtraTimes.map((tm, tIdx) => (
                    <div
                      key={`corp-tm-${tIdx}`}
                      className="flex items-center justify-between bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5"
                    >
                      <div>
                        <div className="text-[9px] font-bold text-slate-500">Pickup {tIdx + 2}</div>
                        <input
                          type="time"
                          value={tm}
                          onChange={(e) =>
                            setCorporateExtraTimes((prev) => prev.map((v, i) => (i === tIdx ? e.target.value : v)))
                          }
                          className="text-xs font-bold text-slate-900 bg-transparent focus:outline-hidden"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => setCorporateExtraTimes((prev) => prev.filter((_, i) => i !== tIdx))}
                        className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                      >
                        <IconX className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
            </>
            )}
          </div>

          {/* 3. REGISTERED FLEET SELECTION */}
          <div className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-800 uppercase tracking-wider text-[11px] flex items-center space-x-1.5">
                <IconCar className="w-3.5 h-3.5 text-slate-500" />
                <span>3. Registered Fleet Selection</span>
              </span>
              <span className="text-[10px] text-slate-500 font-medium">
                {quotesLoading ? 'Syncing Live Rates...' : `${REGISTERED_FLEETS.length} Registered Models`}
              </span>
            </div>

            {/* Fleet Cards Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {REGISTERED_FLEETS.map((f) => {
                const isSelected = selectedFleetId === f.id;
                const km = parseFloat(distanceKm) || 0;
                const q = liveQuotes[f.id] || liveQuotes[f.category];
                const displayKmRate = q?.ratePerKm || f.baseKmRate;
                const cardFare = q?.pricing?.totalFare
                  ? Math.round(Number(q.pricing.totalFare))
                  : km > 0
                  ? calculateFleetFare(f, km, tripType)
                  : null;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => handleSelectFleet(f)}
                    className={`p-2.5 rounded-xl border text-left transition cursor-pointer flex flex-col justify-between relative group ${
                      isSelected
                        ? 'border-amber-500 bg-amber-50/80 ring-2 ring-amber-500 shadow-xs'
                        : 'border-slate-200 bg-white hover:border-slate-300 hover:shadow-xs'
                    }`}
                  >
                    {f.badge && (
                      <span className={`text-[8px] font-extrabold uppercase px-1.5 py-0.2 rounded-full border mb-1.5 self-start ${f.badgeClass}`}>
                        {f.badge}
                      </span>
                    )}
                    <div>
                      <div className="font-bold text-xs text-slate-900 group-hover:text-amber-700 leading-tight">
                        {f.name}
                      </div>
                      <div className="text-[10px] text-slate-400 truncate mt-0.5" title={f.models}>
                        {f.models}
                      </div>
                    </div>

                    <div className="mt-2.5 pt-2 border-t border-slate-100 space-y-1">
                      <div className="flex items-center justify-between text-[10px] text-slate-600 font-medium">
                        <span>👥 {f.passengers}+1 Seats</span>
                        <span>{f.luggage} Bags</span>
                      </div>
                      <div className="flex items-center justify-between text-[10px]">
                        <span className="text-slate-500 truncate text-[9px] font-semibold">{f.fuel}</span>
                        <span className="font-bold text-amber-700">₹{displayKmRate}/km</span>
                      </div>
                      {cardFare !== null && (
                        <div className="text-right text-[11px] font-extrabold text-emerald-700 pt-0.5">
                          ₹{cardFare.toLocaleString('en-IN')}
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 4. ALL ADDITIONAL REQUIREMENTS & SPECIAL PREFERENCES */}
          <div className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl space-y-3.5">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-800 uppercase tracking-wider text-[11px] flex items-center space-x-1.5">
                <IconUsers className="w-3.5 h-3.5 text-slate-500" />
                <span>4. Additional Requirements & Preferences</span>
              </span>
              {compiledSpecialRequirements && (
                <span className="text-[10px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full truncate max-w-xs" title={compiledSpecialRequirements}>
                  {compiledSpecialRequirements}
                </span>
              )}
            </div>

            {/* Row: Travellers count & Luggage Drawer */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-white p-3 rounded-xl border border-slate-200">
              {/* Travellers */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-bold text-slate-700 flex items-center space-x-1.5">
                    <span>👥</span>
                    <span>Travellers</span>
                  </label>
                  <span className="text-[10px] text-slate-400 font-medium">
                    {passengers} of max {selectedFleet.passengers} seats selected
                  </span>
                </div>
                <div className="flex items-center space-x-2">
                  <div className="flex items-center border border-slate-300 rounded-lg overflow-hidden bg-slate-50">
                    <button
                      type="button"
                      disabled={passengers <= 1}
                      onClick={() => setPassengers((p) => Math.max(1, p - 1))}
                      className="px-2.5 py-1 text-slate-700 hover:bg-slate-200 disabled:opacity-30 font-extrabold text-sm transition cursor-pointer"
                    >
                      -
                    </button>
                    <span className="px-3 py-1 font-bold text-xs text-slate-900 bg-white">
                      {passengers}
                    </span>
                    <button
                      type="button"
                      disabled={passengers >= selectedFleet.passengers}
                      onClick={() => setPassengers((p) => Math.min(selectedFleet.passengers, p + 1))}
                      className="px-2.5 py-1 text-slate-700 hover:bg-slate-200 disabled:opacity-30 font-extrabold text-sm transition cursor-pointer"
                    >
                      +
                    </button>
                  </div>
                  <span className="text-[10px] text-slate-500">
                    Max {selectedFleet.passengers} for {selectedFleet.name}
                  </span>
                </div>
              </div>

              {/* Luggage Load Dropdown */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-bold text-slate-700 flex items-center space-x-1.5">
                    <IconPackage className="w-3.5 h-3.5 text-slate-500" />
                    <span>Luggage Load</span>
                  </label>
                  <span className="text-[10px] font-bold text-amber-700">
                    {totalBags > 0 ? `${totalBags} Bags Selected` : '0 Bags'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setIsLuggageSectionOpen(!isLuggageSectionOpen)}
                  className="w-full px-3 py-1.5 bg-slate-50 hover:bg-slate-100 border border-slate-300 rounded-lg text-left text-xs font-medium text-slate-700 flex items-center justify-between transition cursor-pointer"
                >
                  <span className="truncate">{luggageSummary}</span>
                  <span className="text-slate-400 text-xs ml-2 shrink-0">
                    {isLuggageSectionOpen ? '▲ Close' : '▼ Select Bags'}
                  </span>
                </button>
              </div>
            </div>

            {/* Detailed Luggage Expandable Box */}
            {isLuggageSectionOpen && (
              <div className="bg-white p-3 rounded-xl border border-slate-200 grid grid-cols-2 sm:grid-cols-4 gap-2.5 animate-in fade-in duration-150">
                {/* Small Bag */}
                <div className="p-2 bg-slate-50 border border-slate-200 rounded-lg flex flex-col justify-between">
                  <div>
                    <div className="font-bold text-xs text-slate-800 flex items-center space-x-1">
                      <span>🎒</span>
                      <span>Small Bag</span>
                    </div>
                    <div className="text-[9px] text-slate-500 mt-0.5 leading-tight">Handbags, laptop & personal</div>
                  </div>
                  <div className="flex items-center justify-between mt-2 pt-1 border-t border-slate-200">
                    <button
                      type="button"
                      disabled={smallBags <= 0}
                      onClick={() => setSmallBags((b) => Math.max(0, b - 1))}
                      className="w-5 h-5 rounded bg-white border border-slate-300 flex items-center justify-center font-bold text-xs disabled:opacity-30 cursor-pointer"
                    >
                      -
                    </button>
                    <span className="font-bold text-xs text-slate-800">{smallBags}</span>
                    <button
                      type="button"
                      onClick={() => setSmallBags((b) => b + 1)}
                      className="w-5 h-5 rounded bg-white border border-slate-300 flex items-center justify-center font-bold text-xs cursor-pointer"
                    >
                      +
                    </button>
                  </div>
                </div>

                {/* Medium Bag */}
                <div className="p-2 bg-slate-50 border border-slate-200 rounded-lg flex flex-col justify-between">
                  <div>
                    <div className="font-bold text-xs text-slate-800 flex items-center space-x-1">
                      <IconPackage className="w-3.5 h-3.5 text-slate-500" />
                      <span>Medium (10 Kg)</span>
                    </div>
                    <div className="text-[9px] text-slate-500 mt-0.5 leading-tight">Cabin-size trolley bags</div>
                  </div>
                  <div className="flex items-center justify-between mt-2 pt-1 border-t border-slate-200">
                    <button
                      type="button"
                      disabled={mediumBags <= 0}
                      onClick={() => setMediumBags((b) => Math.max(0, b - 1))}
                      className="w-5 h-5 rounded bg-white border border-slate-300 flex items-center justify-center font-bold text-xs disabled:opacity-30 cursor-pointer"
                    >
                      -
                    </button>
                    <span className="font-bold text-xs text-slate-800">{mediumBags}</span>
                    <button
                      type="button"
                      onClick={() => setMediumBags((b) => b + 1)}
                      className="w-5 h-5 rounded bg-white border border-slate-300 flex items-center justify-center font-bold text-xs cursor-pointer"
                    >
                      +
                    </button>
                  </div>
                </div>

                {/* Large Bag */}
                <div className="p-2 bg-slate-50 border border-slate-200 rounded-lg flex flex-col justify-between">
                  <div>
                    <div className="font-bold text-xs text-slate-800 flex items-center space-x-1">
                      <IconPackage className="w-3.5 h-3.5 text-slate-500" />
                      <span>Large (20 Kg)</span>
                    </div>
                    <div className="text-[9px] text-slate-500 mt-0.5 leading-tight">Standard check-in suitcases</div>
                  </div>
                  <div className="flex items-center justify-between mt-2 pt-1 border-t border-slate-200">
                    <button
                      type="button"
                      disabled={largeBags <= 0}
                      onClick={() => setLargeBags((b) => Math.max(0, b - 1))}
                      className="w-5 h-5 rounded bg-white border border-slate-300 flex items-center justify-center font-bold text-xs disabled:opacity-30 cursor-pointer"
                    >
                      -
                    </button>
                    <span className="font-bold text-xs text-slate-800">{largeBags}</span>
                    <button
                      type="button"
                      onClick={() => setLargeBags((b) => b + 1)}
                      className="w-5 h-5 rounded bg-white border border-slate-300 flex items-center justify-center font-bold text-xs cursor-pointer"
                    >
                      +
                    </button>
                  </div>
                </div>

                {/* Extra Large Bag */}
                <div className="p-2 bg-slate-50 border border-slate-200 rounded-lg flex flex-col justify-between">
                  <div>
                    <div className="font-bold text-xs text-slate-800 flex items-center space-x-1">
                      <span>📦</span>
                      <span>XL Bag (30 Kg)</span>
                    </div>
                    <div className="text-[9px] text-slate-500 mt-0.5 leading-tight">Oversized check-in travel bags</div>
                  </div>
                  <div className="flex items-center justify-between mt-2 pt-1 border-t border-slate-200">
                    <button
                      type="button"
                      disabled={extraLargeBags <= 0}
                      onClick={() => setExtraLargeBags((b) => Math.max(0, b - 1))}
                      className="w-5 h-5 rounded bg-white border border-slate-300 flex items-center justify-center font-bold text-xs disabled:opacity-30 cursor-pointer"
                    >
                      -
                    </button>
                    <span className="font-bold text-xs text-slate-800">{extraLargeBags}</span>
                    <button
                      type="button"
                      onClick={() => setExtraLargeBags((b) => b + 1)}
                      className="w-5 h-5 rounded bg-white border border-slate-300 flex items-center justify-center font-bold text-xs cursor-pointer"
                    >
                      +
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Special Care & Preferences Toggles Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {/* Senior Citizens */}
              <label className="flex items-start space-x-2.5 p-2.5 bg-white border border-slate-200 rounded-xl cursor-pointer hover:border-amber-300 transition">
                <input
                  type="checkbox"
                  checked={isSeniorCitizen}
                  onChange={(e) => setIsSeniorCitizen(e.target.checked)}
                  className="mt-0.5 rounded text-amber-600 focus:ring-amber-500 w-4 h-4 cursor-pointer shrink-0"
                />
                <div>
                  <div className="font-bold text-xs text-slate-800 flex items-center space-x-1">
                    <span>🧓</span>
                    <span>Senior Citizens (Above Age 60)?</span>
                  </div>
                  <p className="text-[10px] text-slate-500 leading-tight mt-0.5">
                    Easy access seating, gentle driving & driver assistance
                  </p>
                </div>
              </label>

              {/* Baby on Board */}
              <label className="flex items-start space-x-2.5 p-2.5 bg-white border border-slate-200 rounded-xl cursor-pointer hover:border-amber-300 transition">
                <input
                  type="checkbox"
                  checked={isBabyOnBoard}
                  onChange={(e) => setIsBabyOnBoard(e.target.checked)}
                  className="mt-0.5 rounded text-amber-600 focus:ring-amber-500 w-4 h-4 cursor-pointer shrink-0"
                />
                <div>
                  <div className="font-bold text-xs text-slate-800 flex items-center space-x-1">
                    <span>Baby on Board</span>
                  </div>
                  <p className="text-[10px] text-slate-500 leading-tight mt-0.5">
                    Traveling with an infant or child for safer driving
                  </p>
                </div>
              </label>

              {/* Pregnancy Friendly */}
              <label className="flex items-start space-x-2.5 p-2.5 bg-white border border-slate-200 rounded-xl cursor-pointer hover:border-amber-300 transition">
                <input
                  type="checkbox"
                  checked={isPregnancyFriendly}
                  onChange={(e) => setIsPregnancyFriendly(e.target.checked)}
                  className="mt-0.5 rounded text-amber-600 focus:ring-amber-500 w-4 h-4 cursor-pointer shrink-0"
                />
                <div>
                  <div className="font-bold text-xs text-slate-800 flex items-center space-x-1">
                    <span>Pregnancy Friendly</span>
                  </div>
                  <p className="text-[10px] text-slate-500 leading-tight mt-0.5">
                    Extra gentle driving & careful speed on bumpy roads
                  </p>
                </div>
              </label>

              {/* Accessibility Assistance */}
              <label className="flex items-start space-x-2.5 p-2.5 bg-white border border-slate-200 rounded-xl cursor-pointer hover:border-amber-300 transition">
                <input
                  type="checkbox"
                  checked={isHandicapped}
                  onChange={(e) => setIsHandicapped(e.target.checked)}
                  className="mt-0.5 rounded text-amber-600 focus:ring-amber-500 w-4 h-4 cursor-pointer shrink-0"
                />
                <div>
                  <div className="font-bold text-xs text-slate-800 flex items-center space-x-1">
                    <span>Accessibility Assistance</span>
                  </div>
                  <p className="text-[10px] text-slate-500 leading-tight mt-0.5">
                    Wheelchair support, easy boarding & driver assistance
                  </p>
                </div>
              </label>

              {/* Pet Friendly */}
              <div className="p-2.5 bg-white border border-slate-200 rounded-xl space-y-2">
                <label className="flex items-start space-x-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isPetFriendly}
                    onChange={(e) => setIsPetFriendly(e.target.checked)}
                    className="mt-0.5 rounded text-amber-600 focus:ring-amber-500 w-4 h-4 cursor-pointer shrink-0"
                  />
                  <div>
                    <div className="font-bold text-xs text-slate-800 flex items-center space-x-1">
                      <span>Pet Friendly</span>
                    </div>
                    <p className="text-[10px] text-slate-500 leading-tight mt-0.5">
                      Customer traveling with pets (clean cab & pet allowed)
                    </p>
                  </div>
                </label>
                {isPetFriendly && (
                  <div className="flex items-center space-x-2 pl-6 pt-1">
                    <span className="text-[10px] text-slate-500 font-medium">Pet Type:</span>
                    {(['dog', 'cat', 'bird'] as const).map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setSelectedPetType(t)}
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase transition cursor-pointer ${
                          selectedPetType === t
                            ? 'bg-amber-500 text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {t === 'dog' ? '🐕 Dog' : t === 'cat' ? '🐈 Cat' : '🦜 Bird'}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Roof Carrier */}
              <label className="flex items-start space-x-2.5 p-2.5 bg-white border border-slate-200 rounded-xl cursor-pointer hover:border-amber-300 transition">
                <input
                  type="checkbox"
                  checked={requestCarrier}
                  disabled={!selectedFleet.hasCarrier}
                  onChange={(e) => setRequestCarrier(e.target.checked)}
                  className="mt-0.5 rounded text-amber-600 focus:ring-amber-500 w-4 h-4 cursor-pointer shrink-0 disabled:opacity-40"
                />
                <div>
                  <div className="font-bold text-xs text-slate-800 flex items-center space-x-1">
                    <span>Roof Carrier?</span>
                    {!selectedFleet.hasCarrier && (
                      <span className="text-[9px] font-bold text-slate-400 bg-slate-100 px-1 py-0.2 rounded">
                        Sedan Boot Only
                      </span>
                    )}
                  </div>
                  <p className="text-[10px] text-slate-500 leading-tight mt-0.5">
                    Rooftop luggage carrier for excess bags (SUVs / Travellers)
                  </p>
                </div>
              </label>

              {/* Need an Airport Drop? */}
              <label className="flex items-start space-x-2.5 p-2.5 bg-white border border-slate-200 rounded-xl cursor-pointer hover:border-amber-300 transition">
                <input
                  type="checkbox"
                  checked={needAirportDrop}
                  onChange={(e) => setNeedAirportDrop(e.target.checked)}
                  className="mt-0.5 rounded text-amber-600 focus:ring-amber-500 w-4 h-4 cursor-pointer shrink-0"
                />
                <div>
                  <div className="font-bold text-xs text-slate-800 flex items-center space-x-1">
                    <span>Need an Airport Drop?</span>
                  </div>
                  <p className="text-[10px] text-slate-500 leading-tight mt-0.5">
                    Driver alerted for airport departure terminal drop-off
                  </p>
                </div>
              </label>

              {/* Need an Airport Pickup? + Flight Number */}
              <div className="p-2.5 bg-white border border-slate-200 rounded-xl space-y-1.5">
                <label className="flex items-start space-x-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={needAirportPickup}
                    onChange={(e) => setNeedAirportPickup(e.target.checked)}
                    className="mt-0.5 rounded text-amber-600 focus:ring-amber-500 w-4 h-4 cursor-pointer shrink-0"
                  />
                  <div>
                    <div className="font-bold text-xs text-slate-800 flex items-center space-x-1">
                      <span>Need an Airport Pickup?</span>
                    </div>
                    <p className="text-[10px] text-slate-500 leading-tight mt-0.5">
                      Driver arrival gate pickup with flight tracking
                    </p>
                  </div>
                </label>
                {needAirportPickup && (
                  <div className="flex items-center space-x-2 pl-6 pt-1">
                    <span className="text-[10px] text-slate-500 font-medium">Flight No:</span>
                    <input
                      type="text"
                      placeholder="e.g. 6E 312"
                      value={flightNumber}
                      onChange={(e) => setFlightNumber(e.target.value)}
                      className="px-2 py-0.5 bg-slate-50 border border-slate-300 rounded text-xs uppercase font-bold text-slate-800 w-32"
                    />
                  </div>
                )}
              </div>

              {/* Need a Return Journey Later? */}
              <label className="flex items-start space-x-2.5 p-2.5 bg-white border border-slate-200 rounded-xl cursor-pointer hover:border-amber-300 transition col-span-1 sm:col-span-2">
                <input
                  type="checkbox"
                  checked={needReturnJourney}
                  onChange={(e) => setNeedReturnJourney(e.target.checked)}
                  className="mt-0.5 rounded text-amber-600 focus:ring-amber-500 w-4 h-4 cursor-pointer shrink-0"
                />
                <div>
                  <div className="font-bold text-xs text-slate-800 flex items-center space-x-1">
                    <span>🔄</span>
                    <span>Need a Return Journey Later?</span>
                  </div>
                  <p className="text-[10px] text-slate-500 leading-tight mt-0.5">
                    Customer may require a return trip on a later date (preferred driver priority)
                  </p>
                </div>
              </label>
            </div>
          </div>

          {/* 5. PRICING & PAYMENT STATUS */}
          <div className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl space-y-3">
            <span className="font-bold text-slate-800 uppercase tracking-wider text-[11px] flex items-center space-x-1.5">
              <IconCash className="w-3.5 h-3.5 text-slate-500" />
              <span>5. Pricing & Advance Payment</span>
            </span>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Customer Total Fare (₹) <span className="text-rose-500">*</span>
                </label>
                <input
                  type="number"
                  required
                  min="0"
                  placeholder="Auto or enter ₹"
                  value={estimatedFare}
                  onChange={(e) => {
                    setFareSource('MANUAL');
                    setEstimatedFare(e.target.value);
                    const total = parseFloat(e.target.value) || 0;
                    setAdvanceAmount(total > 0 ? String(Math.round(total * 0.3)) : '');
                    setDriverPayeeAmount(total > 0 ? String(Math.round(total * 0.77)) : '');
                  }}
                  className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-bold text-slate-900 focus:ring-2 focus:ring-amber-500 focus:outline-hidden"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Advance Amount (₹)</label>
                <input
                  type="number"
                  min="0"
                  placeholder="Auto or enter ₹"
                  value={advanceAmount}
                  onChange={(e) => setAdvanceAmount(e.target.value)}
                  className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-semibold focus:ring-2 focus:ring-amber-500 focus:outline-hidden"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Advance Collection</label>
                <select
                  value={advancePaymentStatus}
                  onChange={(e) => setAdvancePaymentStatus(e.target.value as PaymentStatus)}
                  className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-semibold focus:ring-2 focus:ring-amber-500 focus:outline-hidden"
                >
                  <option value={PaymentStatus.PENDING}>Pending (Customer pays via App)</option>
                  <option value={PaymentStatus.PAID}>Paid (Cash / UPI collected upfront)</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Driver Payout (₹)</label>
                <input
                  type="number"
                  min="0"
                  placeholder="Auto or enter ₹"
                  value={driverPayeeAmount}
                  onChange={(e) => setDriverPayeeAmount(e.target.value)}
                  className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-emerald-700 focus:ring-2 focus:ring-amber-500 focus:outline-hidden"
                />
              </div>
            </div>

            {/* Helper note explaining Balance & Advance status */}
            <div className={`p-2.5 rounded-lg text-xs flex items-center justify-between border ${
              advancePaymentStatus === PaymentStatus.PAID
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : 'bg-amber-50 text-amber-900 border-amber-200'
            }`}>
              <div className="flex items-center space-x-2">
                <IconCheckCircle className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {advancePaymentStatus === PaymentStatus.PAID
                    ? `Advance of ₹${advanceAmount || '0'} is PAID. Customer pays remaining Balance of ₹${Math.max(0, (parseFloat(estimatedFare) || 0) - (parseFloat(advanceAmount) || 0))} directly to the driver at drop.`
                    : `Advance is PENDING. Full Total Fare of ₹${estimatedFare || '0'} is due at drop (or switch to "Paid" if you collected the ₹${advanceAmount || '0'} advance upfront).`}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowFareBreakdown(!showFareBreakdown)}
                className="text-[11px] font-bold underline hover:opacity-80 ml-2 shrink-0 cursor-pointer"
              >
                {showFareBreakdown ? 'Hide Breakdown ▲' : 'View Fare Breakdown ▼'}
              </button>
            </div>

            {/* Profit margin summary bar */}
            <div className="flex items-center justify-between px-3 py-2 bg-slate-100 rounded-lg text-[11px] font-medium text-slate-600">
              <div>
                <span>Balance Due from Customer at Drop: </span>
                <span className="font-extrabold text-slate-900 text-xs">
                  ₹{Math.max(0, (parseFloat(estimatedFare) || 0) - (advancePaymentStatus === PaymentStatus.PAID ? (parseFloat(advanceAmount) || 0) : 0))}
                </span>
              </div>
              <div>
                <span>Est. Company Margin: </span>
                <span className="font-bold text-emerald-700">
                  +₹{Math.max(0, (parseFloat(estimatedFare) || 0) - (parseFloat(driverPayeeAmount) || 0))} ({(parseFloat(estimatedFare) > 0 ? Math.round(((parseFloat(estimatedFare) - parseFloat(driverPayeeAmount)) / parseFloat(estimatedFare)) * 100) : 23)}%)
                </span>
              </div>
            </div>

            {/* Collapsible itemized pricing breakdown */}
            {showFareBreakdown && (() => {
              const lp = selectedLiveQuote?.pricing;
              const dispRate = selectedLiveQuote?.ratePerKm || selectedFleet.baseKmRate;
              const dispKm = lp?.billableDistanceKm ?? Math.max(parseFloat(distanceKm) || 0, selectedFleet.minKm);
              const baseAndExtra = lp
                ? Math.round(Number(lp.baseFare || 0) + Number(lp.extraKmCharge || 0))
                : Math.round(dispKm * dispRate);
              const driverBataAmt = lp
                ? Math.round(Number(lp.driverAllowance || 0))
                : (tripType !== TripType.AIRPORT && tripType !== TripType.LOCAL ? 350 : 0);
              const nightAmt = lp ? Math.round(Number(lp.nightCharge || 0)) : 0;
              const petAmt = lp
                ? Math.round(Number(lp.petCharge || 0))
                : (isPetFriendly ? (petRates[selectedPetType] ?? 500) : 0);
              const gstAmt = lp
                ? Math.round(Number(lp.gstAmount || 0))
                : Math.round((parseFloat(estimatedFare) || 0) * 0.05 / 1.05);
              return (
              <div className="bg-white p-3 rounded-xl border border-slate-200 text-xs text-slate-700 space-y-2 animate-in fade-in duration-150">
                <div className="font-bold text-slate-900 border-b border-slate-100 pb-1 flex items-center justify-between">
                  <span>Itemized Fare Breakdown & Allowances</span>
                  <span className="text-[10px] text-slate-500 font-normal">
                    {lp ? 'Live Pricing Rule' : 'Fallback Estimate'}
                  </span>
                </div>
                <div className="space-y-1.5 text-[11px]">
                  <div className="flex justify-between">
                    <span className="text-slate-600">
                      1. {tripType === TripType.LOCAL ? `Local Package Fare (${localRentalHours} hrs / ${dispKm} km)` : `Base Distance Fare (${dispKm} KM @ ₹${dispRate}/km)`}:
                    </span>
                    <span className="font-semibold text-slate-900">₹{baseAndExtra}</span>
                  </div>
                  {driverBataAmt > 0 && (
                    <div className="flex justify-between">
                      <span className="text-slate-600">2. Driver Allowance (Chauffeur Day Bata):</span>
                      <span className="font-semibold text-slate-900">₹{driverBataAmt}</span>
                    </div>
                  )}
                  {nightAmt > 0 && (
                    <div className="flex justify-between">
                      <span className="text-slate-600">Night Driving Allowance:</span>
                      <span className="font-semibold text-slate-900">₹{nightAmt}</span>
                    </div>
                  )}
                  {petAmt > 0 && (
                    <div className="flex justify-between">
                      <span className="text-slate-600">Pet Friendly Surcharge (Sanitization):</span>
                      <span className="font-semibold text-slate-900">₹{petAmt}</span>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <span className="text-slate-600">Applicable GST (5% Transport Service Tax):</span>
                    <span className="font-semibold text-slate-900">₹{gstAmt}</span>
                  </div>
                  <div className="flex justify-between pt-1 border-t border-slate-200 font-bold text-xs text-slate-900">
                    <span>= Customer Total Fare:</span>
                    <span className="text-amber-700">₹{estimatedFare || '0'}</span>
                  </div>
                </div>

                <div className="bg-slate-50 p-2 rounded-lg space-y-1 text-[10px] text-slate-600 mt-2">
                  <div className="flex justify-between">
                    <span>• Advance Deposit (30%):</span>
                    <span className="font-bold text-slate-800">₹{advanceAmount || '0'}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>• Balance Payable at Drop:</span>
                    <span className="font-bold text-slate-800">
                      ₹{Math.max(0, (parseFloat(estimatedFare) || 0) - (parseFloat(advanceAmount) || 0))}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>• Driver Payee Settlement:</span>
                    <span className="font-bold text-emerald-700">₹{driverPayeeAmount || '0'}</span>
                  </div>
                </div>
              </div>
              );
            })()}
          </div>

          {/* 6. DRIVER ASSIGNMENT (OPTIONAL) & DISPATCH */}
          <div className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl space-y-3">
            <span className="font-bold text-slate-800 uppercase tracking-wider text-[11px] flex items-center space-x-1.5">
              <IconCar className="w-3.5 h-3.5 text-slate-500" />
              <span>6. Chauffeur Assignment (Optional) & Dispatch</span>
            </span>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Assign Driver (Leave blank for broadcast/dispatch later)
                </label>
                <select
                  value={assignedDriverId}
                  onChange={(e) => setAssignedDriverId(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-medium focus:ring-2 focus:ring-amber-500 focus:outline-hidden"
                >
                  <option value="">Unassigned (Keep in Pending Dispatch)</option>
                  {availableDrivers.map((d: any) => (
                    <option key={d.id} value={d.id}>
                      {d.user?.fullName || 'Driver'} ({d.user?.phone}) {d.vehicles?.[0] ? `• ${d.vehicles[0].plateNumber}` : ''} {d.onlineStatus ? '🟢 Online' : '⚪ Offline'}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Special Notes / Landmark Instructions
                </label>
                <input
                  type="text"
                  placeholder="e.g. Call before arrival, gate #2"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-medium focus:ring-2 focus:ring-amber-500 focus:outline-hidden"
                />
              </div>
            </div>
          </div>

          {/* Footer Buttons */}
          <div className="flex items-center justify-end space-x-3 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-4 py-2 border border-slate-300 text-slate-700 hover:bg-slate-100 rounded-xl font-bold text-xs transition cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2 bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-white rounded-xl font-bold text-xs shadow-md transition flex items-center space-x-2 cursor-pointer disabled:opacity-50"
            >
              {submitting ? (
                <>
                  <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  <span>Creating Booking...</span>
                </>
              ) : (
                <>
                  <IconCheckCircle className="w-3.5 h-3.5 text-white" />
                  <span>Confirm & Book Ride</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
