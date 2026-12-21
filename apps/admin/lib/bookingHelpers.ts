/**
 * Helper utilities for parsing booking details, intermediate stops, carrier, and customer notes in the Admin Panel.
 */
import { parseSafeIsoDate } from '@kandy-cabs/shared';

export interface BookingDetailsMetadata {
  intermediateStops: string[];
  specialRequirements?: string;
  notes?: string;
  passengers?: number;
  packageHours?: number | string;
  luggage?: string;
  luggageDetails?: string;
  selectedVehicleName?: string;
  fuelType?: string;
  hasCarrier: boolean;
  hasPet: boolean;
  petType?: string;
  petFee: number;
  flightNumber?: string;
  customerEmail?: string;
  alternatePhone?: string;
  alternateEmail?: string;
  companyName?: string;
  gstin?: string;
  source?: string;
  passengerPhone?: string;
  passengerName?: string;
  // Customer Ride Preferences & Requirements
  isSeniorCitizen: boolean;
  needReturnJourney: boolean;
  needAirportDrop: boolean;
  needAirportPickup: boolean;
  isBabyOnBoard: boolean;
  isPregnancyFriendly: boolean;
  isAccessibilityAssistance: boolean;
}

/**
 * Extracts intermediate drops / via stops from booking object or its tripEvents payload.
 */
export function parseIntermediateStops(booking: any): string[] {
  if (!booking) return [];

  const stops: string[] = [];

  // 1. Check if viaStops is directly an array on booking
  if (Array.isArray(booking.viaStops) && booking.viaStops.length > 0) {
    return booking.viaStops
      .map((s: any) => (typeof s === 'string' ? s : s?.label || s?.address || s?.name || ''))
      .filter((s: string) => s.trim().length > 0);
  }

  // 2. Look in tripEvents for BOOKING_CREATED or any payloadJson with stops/requirements
  const rawTexts: string[] = [];

  if (Array.isArray(booking.tripEvents)) {
    for (const evt of booking.tripEvents) {
      const payload = typeof evt.payloadJson === 'string' ? safeJsonParse(evt.payloadJson) : evt.payloadJson;
      if (payload) {
        if (Array.isArray(payload.viaStops) && payload.viaStops.length > 0) {
          return payload.viaStops
            .map((s: any) => (typeof s === 'string' ? s : s?.label || s?.address || s?.name || ''))
            .filter((s: string) => s.trim().length > 0);
        }
        if (payload.specialRequirements) rawTexts.push(String(payload.specialRequirements));
        if (payload.notes) rawTexts.push(String(payload.notes));
      }
    }
  }

  if (booking.specialRequirements) rawTexts.push(String(booking.specialRequirements));
  if (booking.notes) rawTexts.push(String(booking.notes));

  for (const text of rawTexts) {
    if (!text) continue;

    // Pattern 1: "Intermediate Stops: Stop 1 ➔ Stop 2" or "Via Stops (2): Stop 1 ➔ Stop 2" or "Via: Stop 1 ➔ Stop 2"
    const matchArrow = text.match(/(?:Intermediate Stops|Via Stops(?:\s*\(\d+\))?|Via)\s*:\s*([^|;\n]+)/i);
    if (matchArrow && matchArrow[1]) {
      const rawSegment = matchArrow[1].trim();
      const parts = rawSegment.includes('➔')
        ? rawSegment.split('➔')
        : rawSegment.includes('->')
        ? rawSegment.split('->')
        : rawSegment.split(',');

      for (const p of parts) {
        const clean = p.trim();
        if (clean && !stops.includes(clean)) {
          stops.push(clean);
        }
      }
      if (stops.length > 0) return stops;
    }
  }

  return stops;
}

/**
 * Extracts all booking metadata (passengers, luggage, carrier, pet friendly, notes, requirements) from tripEvents
 */
export function getBookingMetadata(booking: any): BookingDetailsMetadata {
  const intermediateStops = parseIntermediateStops(booking);
  let specialRequirements = booking?.specialRequirements;
  let notes = booking?.notes;
  let passengers = booking?.passengers;
  let packageHours = booking?.packageHours;
  let luggage = booking?.luggage;
  let luggageDetails = booking?.luggageDetails;
  let selectedVehicleName = booking?.selectedVehicleName || booking?.fleetName;
  let fuelType = booking?.fuelType;
  let source = booking?.source;
  let passengerPhone = booking?.passengerPhone;
  let passengerName = booking?.passengerName;
  let flightNumber = booking?.flightNumber ? String(booking.flightNumber).trim().toUpperCase() : undefined;
  let customerEmail = booking?.customerEmail ? String(booking.customerEmail).trim() : undefined;
  let alternatePhone = booking?.alternatePhone ? String(booking.alternatePhone).trim() : undefined;
  let alternateEmail = booking?.alternateEmail ? String(booking.alternateEmail).trim() : undefined;
  let companyName = booking?.companyName ? String(booking.companyName).trim() : undefined;
  let gstin = booking?.gstin ? String(booking.gstin).trim().toUpperCase() : undefined;
  let hasCarrier = Boolean(
    booking?.requestCarrier ||
    booking?.hasCarrier ||
    booking?.roofCarrier
  );
  let hasPet = Boolean(
    booking?.hasPet ||
    booking?.petFriendly ||
    booking?.isPetFriendly
  );
  let petType = booking?.petType ? String(booking.petType).trim().toLowerCase() : undefined;
  let petFee = booking?.petFee ? Number(booking.petFee) : 0;
  let isSeniorCitizen = Boolean(booking?.isSeniorCitizen);
  let needReturnJourney = Boolean(booking?.needReturnJourney);
  let needAirportDrop = Boolean(booking?.needAirportDrop);
  let needAirportPickup = Boolean(booking?.needAirportPickup);
  let isBabyOnBoard = Boolean(booking?.isBabyOnBoard);
  let isPregnancyFriendly = Boolean(booking?.isPregnancyFriendly);
  let isAccessibilityAssistance = Boolean(booking?.isAccessibilityAssistance || booking?.isHandicapped);

  if (Array.isArray(booking?.tripEvents)) {
    for (const evt of booking.tripEvents) {
      const p = typeof evt.payloadJson === 'string' ? safeJsonParse(evt.payloadJson) : evt.payloadJson;
      if (p) {
        if (!hasCarrier && (p.requestCarrier === true || p.hasCarrier === true || p.roofCarrier === true)) {
          hasCarrier = true;
        }
        if (!hasPet && (p.hasPet === true || p.petFriendly === true || p.isPetFriendly === true)) {
          hasPet = true;
          if (p.petFee) petFee = Number(p.petFee);
        }
        if (!petType && p.petType) petType = String(p.petType).trim().toLowerCase();
        if (!specialRequirements && p.specialRequirements) specialRequirements = p.specialRequirements;
        if (!notes && p.notes) notes = p.notes;
        if (!passengers && p.passengers) passengers = p.passengers;
        if (!packageHours && p.packageHours) packageHours = p.packageHours;
        if (!luggage && p.luggage) luggage = p.luggage;
        if (!luggageDetails && p.luggageDetails) luggageDetails = String(p.luggageDetails).trim();
        if (!selectedVehicleName && (p.selectedVehicleName || p.fleetName)) {
          selectedVehicleName = String(p.selectedVehicleName || p.fleetName).trim();
        }
        if (!fuelType && p.fuelType) fuelType = String(p.fuelType).trim().toUpperCase();
        if (!source && p.source) source = p.source;
        if (!passengerPhone && (p.passengerPhone || p.customerPhone)) passengerPhone = String(p.passengerPhone || p.customerPhone).trim();
        if (!passengerName && (p.passengerName || p.customerName)) passengerName = String(p.passengerName || p.customerName).trim();
        if (!flightNumber && p.flightNumber) flightNumber = String(p.flightNumber).trim().toUpperCase();
        if (!customerEmail && (p.customerEmail || p.email)) customerEmail = String(p.customerEmail || p.email).trim();
        if (!alternatePhone && p.alternatePhone) alternatePhone = String(p.alternatePhone).trim();
        if (!alternateEmail && p.alternateEmail) alternateEmail = String(p.alternateEmail).trim();
        if (!companyName && p.companyName) companyName = String(p.companyName).trim();
        if (!gstin && p.gstin) gstin = String(p.gstin).trim().toUpperCase();
        if (!isSeniorCitizen && p.isSeniorCitizen) isSeniorCitizen = true;
        if (!needReturnJourney && p.needReturnJourney) needReturnJourney = true;
        if (!needAirportDrop && p.needAirportDrop) needAirportDrop = true;
        if (!needAirportPickup && p.needAirportPickup) needAirportPickup = true;
        if (!isBabyOnBoard && p.isBabyOnBoard) isBabyOnBoard = true;
        if (!isPregnancyFriendly && p.isPregnancyFriendly) isPregnancyFriendly = true;
        if (!isAccessibilityAssistance && (p.isAccessibilityAssistance || p.isHandicapped)) isAccessibilityAssistance = true;
      }
    }
  }

  // Also check if text notes/requirements mention Roof Carrier, Pet Friendly, Flight Number, GST, or Alt Email
  const combinedText = `${specialRequirements || ''} ${notes || ''} ${luggage || ''} ${booking?.specialRequirements || ''} ${booking?.notes || ''}`;
  if (!hasCarrier && /roof\s*carrier|luggage\s*carrier|carrier\s*requested|roof\s*luggage/i.test(combinedText)) {
    hasCarrier = true;
  }
  if (!hasPet && /pet\s*friendly|pet\s*on\s*board|travelling\s*with\s*pet|pet\s*charge/i.test(combinedText)) {
    hasPet = true;
    if (!petFee) petFee = 500;
  }
  if (hasPet && !petFee) {
    petFee = 500;
  }
  if (!flightNumber) {
    const flightMatch = combinedText.match(/flight(?:\s*number|\s*no)?\s*[:#-]?\s*([A-Z0-9\s-]+)/i);
    if (flightMatch && flightMatch[1]) {
      const extracted = flightMatch[1].trim().split(/\s*[,|;\n]/)[0].trim().toUpperCase();
      if (extracted && extracted.length >= 2 && extracted.length <= 15) {
        flightNumber = extracted;
      }
    }
  }
  if (!gstin) {
    const gstMatch = combinedText.match(/GST(?:IN)?\s*[:#-]?\s*([0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1})/i) ||
                     combinedText.match(/GST(?:IN)?\s*[:#-]?\s*([A-Z0-9]{15})/i);
    if (gstMatch && gstMatch[1]) {
      gstin = gstMatch[1].trim().toUpperCase();
    }
  }
  if (!companyName && gstin) {
    const compMatch = combinedText.match(/GSTIN:\s*[A-Z0-9]{15}\s*\(([^)]+)\)/i) ||
                      combinedText.match(/GST Details:\s*[A-Z0-9]{15}\s*-\s*([^|;\n]+)/i);
    if (compMatch && compMatch[1]) {
      companyName = compMatch[1].trim();
    }
  }
  if (!alternateEmail) {
    const emailMatch = combinedText.match(/Alt(?:\s*Contact)?\s*Email\s*[:#-]?\s*([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/i);
    if (emailMatch && emailMatch[1]) {
      alternateEmail = emailMatch[1].trim();
    }
  }

  if (hasPet && !petType) {
    if (/\b(?:cat|kitten)\b/i.test(combinedText)) {
      petType = 'cat';
    } else if (/\b(?:bird|parrot)\b/i.test(combinedText)) {
      petType = 'bird';
    } else if (/\b(?:dog|puppy)\b/i.test(combinedText)) {
      petType = 'dog';
    }
  }

  // Parse additional ride options / preferences from combined requirements & notes
  if (!isSeniorCitizen && /senior\s*citizen|elderly|age\s*60\+/i.test(combinedText)) {
    isSeniorCitizen = true;
  }
  if (!needReturnJourney && /return\s*journey/i.test(combinedText)) {
    needReturnJourney = true;
  }
  if (!needAirportDrop && /airport\s*drop/i.test(combinedText)) {
    needAirportDrop = true;
  }
  if (!needAirportPickup && /airport\s*pickup/i.test(combinedText)) {
    needAirportPickup = true;
  }
  if (!isBabyOnBoard && /baby\s*on\s*board|infant|child\s*safety/i.test(combinedText)) {
    isBabyOnBoard = true;
  }
  if (!isPregnancyFriendly && /pregnancy|pregnant/i.test(combinedText)) {
    isPregnancyFriendly = true;
  }
  if (!isAccessibilityAssistance && /accessibility|wheelchair|handicap/i.test(combinedText)) {
    isAccessibilityAssistance = true;
  }

  return {
    intermediateStops,
    specialRequirements,
    notes,
    passengers,
    packageHours,
    luggage,
    luggageDetails,
    selectedVehicleName,
    fuelType,
    hasCarrier,
    hasPet,
    petType,
    petFee,
    flightNumber,
    customerEmail,
    alternatePhone,
    alternateEmail,
    companyName,
    gstin,
    source,
    passengerPhone,
    passengerName,
    isSeniorCitizen,
    needReturnJourney,
    needAirportDrop,
    needAirportPickup,
    isBabyOnBoard,
    isPregnancyFriendly,
    isAccessibilityAssistance,
  };
}

export interface TripVerificationPhotoItem {
  key: 'selfie' | 'front' | 'rear' | 'front_door' | 'back_door';
  label: string;
  sub: string;
  url: string | null;
  idx: number;
}

/**
 * Checks whether a stored photo path is renderable in the admin web browser
 * (ignores local device URIs like file:// or content:// that cannot load on web).
 */
function isRenderableWebPhotoUrl(val: any): val is string {
  if (typeof val !== 'string') return false;
  const s = val.trim();
  if (!s) return false;
  const lower = s.toLowerCase();
  if (
    lower.startsWith('demo_') ||
    lower.startsWith('file://') ||
    lower.startsWith('content://') ||
    lower.startsWith('ph://') ||
    lower.startsWith('assets-library://')
  ) {
    return false;
  }
  return true;
}

/**
 * Extracts and maps the exact 4 pre-trip verification photos captured by the driver:
 * 1. Driver Cabin Selfie (Driver Seat & Face)
 * 2. Front Angle (Front Bumper & Plate)
 * 3. Front Door (Inside Front & Steering)
 * 4. Back Door (Inside Back Seats)
 */
export function getTripVerificationPhotos(booking: any): {
  photos: TripVerificationPhotoItem[];
  uploadedCount: number;
  totalCount: number;
} {
  const defaultItems: TripVerificationPhotoItem[] = [
    { key: 'selfie', label: 'Driver Cabin Selfie', sub: 'Driver Seat & Face', url: null, idx: 0 },
    { key: 'front', label: 'Front Angle', sub: 'Front Bumper & Plate', url: null, idx: 1 },
    { key: 'front_door', label: 'Front Door', sub: 'Inside Front & Steering', url: null, idx: 2 },
    { key: 'back_door', label: 'Back Door', sub: 'Inside Back Seats', url: null, idx: 3 },
  ];

  if (!booking) {
    return { photos: defaultItems, uploadedCount: 0, totalCount: 4 };
  }

  const rawList: string[] = Array.isArray(booking.vehicleInspectionPhotos)
    ? booking.vehicleInspectionPhotos.filter((p: any) => isRenderableWebPhotoUrl(p))
    : [];

  const directSelfie = isRenderableWebPhotoUrl(booking.driverSelfie) ? booking.driverSelfie.trim() : null;

  let selfieUrl: string | null = null;
  let frontUrl: string | null = null;
  let frontDoorUrl: string | null = null;
  let backDoorUrl: string | null = null;

  if (rawList.length === 4) {
    // Exact 4-photo driver upload order: [0: Selfie, 1: Front, 2: Front Door, 3: Back Door]
    selfieUrl = rawList[0] || directSelfie || null;
    frontUrl = rawList[1] || null;
    frontDoorUrl = rawList[2] || null;
    backDoorUrl = rawList[3] || null;
  } else if (rawList.length >= 5) {
    // Legacy 5-photo array had Rear at [2]: map [0: Selfie, 1: Front, 3: Front Door, 4: Back Door]
    selfieUrl = rawList[0] || directSelfie || null;
    frontUrl = rawList[1] || null;
    frontDoorUrl = rawList[3] || null;
    backDoorUrl = rawList[4] || null;
  } else if (rawList.length === 3 && directSelfie) {
    // Separate driverSelfie + 3 vehicle angles [Front, Front Door, Back Door]
    selfieUrl = directSelfie;
    frontUrl = rawList[0] || null;
    frontDoorUrl = rawList[1] || null;
    backDoorUrl = rawList[2] || null;
  } else {
    // Partial uploads fallback
    selfieUrl = rawList[0] || directSelfie || null;
    frontUrl = rawList[1] || null;
    frontDoorUrl = rawList[2] || null;
    backDoorUrl = rawList[3] || null;
  }

  const items: TripVerificationPhotoItem[] = [
    { key: 'selfie', label: 'Driver Cabin Selfie', sub: 'Driver Seat & Face', url: selfieUrl, idx: 0 },
    { key: 'front', label: 'Front Angle', sub: 'Front Bumper & Plate', url: frontUrl, idx: 1 },
    { key: 'front_door', label: 'Front Door', sub: 'Inside Front & Steering', url: frontDoorUrl, idx: 2 },
    { key: 'back_door', label: 'Back Door', sub: 'Inside Back Seats', url: backDoorUrl, idx: 3 },
  ];

  const uploadedCount = items.filter((i) => Boolean(i.url)).length;

  return {
    photos: items,
    uploadedCount,
    totalCount: 4,
  };
}

export interface PhotoGpsLocation {
  lat: number;
  lng: number;
  label: string;
  time?: string | null;
  address?: string | null;
  mapsUrl: string;
}

function buildGpsLoc(
  lat: any,
  lng: any,
  time?: string | null,
  address?: string | null
): PhotoGpsLocation | null {
  const nLat = typeof lat === 'number' ? lat : parseFloat(String(lat));
  const nLng = typeof lng === 'number' ? lng : parseFloat(String(lng));
  if (!Number.isFinite(nLat) || !Number.isFinite(nLng) || (nLat === 0 && nLng === 0)) {
    return null;
  }
  const latDir = nLat >= 0 ? 'N' : 'S';
  const lngDir = nLng >= 0 ? 'E' : 'W';
  return {
    lat: nLat,
    lng: nLng,
    label: `${Math.abs(nLat).toFixed(4)}° ${latDir}, ${Math.abs(nLng).toFixed(4)}° ${lngDir}`,
    time: time || null,
    address: address || null,
    mapsUrl: `https://www.google.com/maps?q=${nLat},${nLng}`,
  };
}

/**
 * Extracts exact driver GPS coordinates where each verification photo and odometer photo was clicked.
 */
export function getPhotoGpsLocations(booking: any): {
  inspection: Array<PhotoGpsLocation | null>;
  startOdometer: PhotoGpsLocation | null;
  finalOdometer: PhotoGpsLocation | null;
} {
  if (!booking) {
    return { inspection: [null, null, null, null], startOdometer: null, finalOdometer: null };
  }

  const events: any[] = Array.isArray(booking.tripEvents) ? booking.tripEvents : [];

  const inspEvent = events.find((e) => e?.type === 'INSPECTION_SUBMITTED');
  const odoEvent = events.find((e) => e?.type === 'ODOMETER_RECORDED');
  const compEvent = events.find((e) => e?.type === 'TRIP_COMPLETED');

  const pickupFallback = buildGpsLoc(
    booking.actualPickupLat,
    booking.actualPickupLng,
    null,
    booking.actualPickupAddress || null
  );

  const odoLocRaw = odoEvent?.payloadJson?.photoLocation;
  const startOdoTimeFallback =
    odoLocRaw?.time || odoEvent?.createdAt || booking.actualStartedAt || null;
  const startOdometer =
    buildGpsLoc(
      odoLocRaw?.lat ?? booking.actualPickupLat,
      odoLocRaw?.lng ?? booking.actualPickupLng,
      startOdoTimeFallback,
      odoLocRaw?.address || booking.actualPickupAddress || null
    ) || pickupFallback;

  const compLocRaw = compEvent?.payloadJson?.photoLocation || compEvent?.payloadJson;
  const finalOdoTimeFallback =
    compLocRaw?.time || compEvent?.createdAt || booking.actualCompletedAt || null;
  const finalOdometer =
    buildGpsLoc(
      booking.actualDropLat ?? compLocRaw?.actualDropLat ?? compLocRaw?.lat,
      booking.actualDropLng ?? compLocRaw?.actualDropLng ?? compLocRaw?.lng,
      finalOdoTimeFallback,
      booking.actualDropAddress || compLocRaw?.actualDropAddress || compLocRaw?.address || null
    ) || null;

  const rawInspLocs = Array.isArray(inspEvent?.payloadJson?.photoLocations)
    ? inspEvent.payloadJson.photoLocations
    : [];

  const inspection: Array<PhotoGpsLocation | null> = [0, 1, 2, 3].map((idx) => {
    const raw = rawInspLocs[idx];
    return buildGpsLoc(raw?.lat, raw?.lng, raw?.time, raw?.address || null) || startOdometer;
  });

  return {
    inspection,
    startOdometer,
    finalOdometer,
  };
}

export interface TripTimingMilestoneItem {
  id: 'photos_verified' | 'arrived_at_pickup' | 'customer_waiting' | 'trip_started' | 'trip_completed';
  label: string;
  sub: string;
  icon: string;
  timeStr: string | null;
  dateStr: string | null;
  rawIso: string | null;
  status: 'COMPLETED' | 'IN_PROGRESS' | 'PENDING';
  extraInfo?: string;
  badgeColor: string;
}

export interface TripTimingsSummary {
  milestones: TripTimingMilestoneItem[];
  photosTime: string | null;
  arrivedPickupTime: string | null;
  waitingMinutes: number;
  totalAccumulatedSeconds?: number;
  isWaitingActive?: boolean;
  waitingSessions?: Array<{
    id: string;
    label?: string;
    startedAt: string;
    stoppedAt?: string;
    durationSeconds: number;
    address?: string;
    location?: {
      lat?: number;
      lng?: number;
      address?: string;
    };
    lat?: number;
    lng?: number;
  }>;
  waitingTimeWindow: string | null;
  startedTime: string | null;
  completedTime: string | null;
  totalTripDuration: string | null;
  drivingDuration: string | null;
}

export function formatTimeAmPm(isoOrDate: string | Date | null | undefined): string | null {
  if (!isoOrDate) return null;
  try {
    const d = new Date(isoOrDate);
    if (isNaN(d.getTime())) return null;
    return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true });
  } catch {
    return null;
  }
}

export function formatDateShort(isoOrDate: string | Date | null | undefined): string | null {
  if (!isoOrDate) return null;
  try {
    const d = new Date(isoOrDate);
    if (isNaN(d.getTime())) return null;
    return d.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
  } catch {
    return null;
  }
}

export function formatPickupDateTime(isoOrDate: string | Date | null | undefined): {
  dateStr: string;
  timeStr: string;
  fullStr: string;
} {
  if (!isoOrDate) {
    return { dateStr: '--', timeStr: '--', fullStr: '--' };
  }
  try {
    const d = parseSafeIsoDate(isoOrDate);
    if (!d || isNaN(d.getTime())) return { dateStr: '--', timeStr: '--', fullStr: '--' };

    const dateStr = d.toLocaleDateString('en-IN', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
    const timeStr = d.toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
    return {
      dateStr,
      timeStr,
      fullStr: `${dateStr} at ${timeStr}`,
    };
  } catch {
    return { dateStr: '--', timeStr: '--', fullStr: '--' };
  }
}

/**
 * Extracts all chronological trip timings and milestones:
 * 1. Photos Attached / Verified Time
 * 2. Arrived at Pickup Time
 * 3. Customer Waiting Time (in minutes + time window)
 * 4. Odometer Image & Trip Start Time
 * 5. Reached Destination & Drop Time
 */
export function getTripTimingMilestones(booking: any): TripTimingsSummary {
  if (!booking) {
    return {
      milestones: [],
      photosTime: null,
      arrivedPickupTime: null,
      waitingMinutes: 0,
      waitingTimeWindow: null,
      startedTime: null,
      completedTime: null,
      totalTripDuration: null,
      drivingDuration: null,
    };
  }

  const events: any[] = Array.isArray(booking.tripEvents) ? booking.tripEvents : [];
  const getEvent = (type: string) => events.find((e) => e.type === type);
  const getPayload = (e: any) =>
    (typeof e?.payloadJson === 'string' ? safeJsonParse(e.payloadJson) : e?.payloadJson) || {};

  // 1. Photos Attached / Verified
  const inspectionEvt = getEvent('INSPECTION_SUBMITTED') || getEvent('DRIVER_INSPECTION_UPLOADED');
  const inspectionPayload = getPayload(inspectionEvt);
  const hasPhotos =
    Array.isArray(booking.vehicleInspectionPhotos) && booking.vehicleInspectionPhotos.filter(Boolean).length > 0;
  const rawPhotosIso =
    inspectionEvt?.createdAt ||
    inspectionPayload?.timestamp ||
    (hasPhotos ? booking.actualStartedAt || booking.createdAt : null);
  const photosCount = hasPhotos
    ? booking.vehicleInspectionPhotos.filter(Boolean).length
    : inspectionPayload?.photosCount || 0;

  // 2. Arrived at Pickup
  const arrivedEvt =
    getEvent('DRIVER_ARRIVED_AT_PICKUP') ||
    getEvent('DRIVER_ARRIVED') ||
    events.find(
      (e) =>
        (e.type === 'DRIVER_EN_ROUTE' || e.type === 'DRIVER_ARRIVED') &&
        getPayload(e)?.action === 'ARRIVED_AT_PICKUP'
    );
  const arrivedPayload = getPayload(arrivedEvt);
  let rawArrivedIso =
    arrivedEvt?.createdAt || arrivedPayload?.arrivedAt || arrivedPayload?.timestamp || null;

  // 3. Starting Odometer / Trip Started
  const startEvt = getEvent('TRIP_STARTED');
  const startPayload = getPayload(startEvt);
  const rawStartedIso = booking.actualStartedAt || startEvt?.createdAt || startPayload?.timestamp || null;

  // Fallback arrival timestamp if booking progressed to started
  if (!rawArrivedIso && (booking.status === 'DRIVER_EN_ROUTE' || booking.status === 'TRIP_STARTED' || booking.status === 'TRIP_COMPLETED')) {
    const enRouteEvt = getEvent('DRIVER_EN_ROUTE');
    if (enRouteEvt?.createdAt) {
      rawArrivedIso = enRouteEvt.createdAt;
    }
  }

  // 4. Waiting Time Calculation
  const waitEvt = getEvent('WAITING_RECORDED');
  const waitPayload = getPayload(waitEvt);
  const completeEvt = getEvent('TRIP_COMPLETED');
  const completePayload = getPayload(completeEvt);

  const isWaitingActive = !!waitPayload?.isWaitingActive;
  const rawWaitSessions = waitPayload?.waitingSessions || waitPayload?.sessions || completePayload?.waitingSessions || [];
  const waitingSessions = Array.isArray(rawWaitSessions) ? rawWaitSessions : [];
  const totalWaitSecs =
    typeof waitPayload?.totalAccumulatedSeconds === 'number'
      ? waitPayload.totalAccumulatedSeconds
      : typeof waitPayload?.durationSeconds === 'number'
      ? waitPayload.durationSeconds
      : typeof completePayload?.waitingDurationSeconds === 'number'
      ? completePayload.waitingDurationSeconds
      : 0;

  let recordedWaitMins = 0;
  if (typeof waitPayload?.waitingMinutes === 'number' && waitPayload.waitingMinutes > 0) {
    recordedWaitMins = waitPayload.waitingMinutes;
  } else if (typeof completePayload?.waitingMinutes === 'number' && completePayload.waitingMinutes > 0) {
    recordedWaitMins = completePayload.waitingMinutes;
  } else if (totalWaitSecs > 0) {
    recordedWaitMins = Math.round(totalWaitSecs / 60);
  } else if (rawArrivedIso && rawStartedIso) {
    const arrMs = new Date(rawArrivedIso).getTime();
    const strMs = new Date(rawStartedIso).getTime();
    if (!isNaN(arrMs) && !isNaN(strMs) && strMs > arrMs) {
      const diffMins = Math.round((strMs - arrMs) / 60000);
      if (diffMins >= 1 && diffMins <= 180) {
        recordedWaitMins = diffMins;
      }
    }
  }

  let waitTimeWindow: string | null = null;
  if (waitPayload?.waitTimeWindow) {
    waitTimeWindow = waitPayload.waitTimeWindow;
  } else if (waitPayload?.startedAt && waitPayload?.stoppedAt) {
    waitTimeWindow = `${waitPayload.startedAt} – ${waitPayload.stoppedAt}`;
  } else if (waitingSessions.length > 0) {
    const s0 = waitingSessions[0]?.startedAt;
    const sLast = waitingSessions[waitingSessions.length - 1]?.stoppedAt;
    if (s0 && sLast) {
      waitTimeWindow = `${s0} – ${sLast}`;
    } else if (s0) {
      waitTimeWindow = `From ${s0}`;
    }
  } else if (rawArrivedIso && rawStartedIso && recordedWaitMins > 0) {
    const aTime = formatTimeAmPm(rawArrivedIso);
    const sTime = formatTimeAmPm(rawStartedIso);
    if (aTime && sTime) {
      waitTimeWindow = `${aTime} – ${sTime}`;
    }
  }

  // 5. Trip Completed / Drop
  const rawCompletedIso = booking.actualCompletedAt || completeEvt?.createdAt || completePayload?.timestamp || null;

  // Elapsed Calculations
  let drivingDuration: string | null = null;
  let totalTripDuration: string | null = null;

  if (rawStartedIso && rawCompletedIso) {
    const sMs = new Date(rawStartedIso).getTime();
    const cMs = new Date(rawCompletedIso).getTime();
    if (!isNaN(sMs) && !isNaN(cMs) && cMs > sMs) {
      const driveTotalMins = Math.round((cMs - sMs) / 60000);
      const hrs = Math.floor(driveTotalMins / 60);
      const mins = driveTotalMins % 60;
      drivingDuration = hrs > 0 ? `${hrs}h ${mins}m` : `${mins} mins`;
    }
  }

  if (rawArrivedIso && rawCompletedIso) {
    const aMs = new Date(rawArrivedIso).getTime();
    const cMs = new Date(rawCompletedIso).getTime();
    if (!isNaN(aMs) && !isNaN(cMs) && cMs > aMs) {
      const tripTotalMins = Math.round((cMs - aMs) / 60000);
      const hrs = Math.floor(tripTotalMins / 60);
      const mins = tripTotalMins % 60;
      totalTripDuration = hrs > 0 ? `${hrs}h ${mins}m` : `${mins} mins`;
    }
  }

  const milestones: TripTimingMilestoneItem[] = [
    {
      id: 'photos_verified',
      label: 'Vehicle Photos Verified',
      sub: `${photosCount || 4} Photos Verified & Attached`,
      icon: '',
      timeStr: formatTimeAmPm(rawPhotosIso),
      dateStr: formatDateShort(rawPhotosIso),
      rawIso: rawPhotosIso,
      status: rawPhotosIso || hasPhotos ? 'COMPLETED' : 'PENDING',
      extraInfo: photosCount > 0 ? `${photosCount} of ${photosCount === 5 ? 5 : 4} Photos` : 'Pending Upload',
      badgeColor: 'border-emerald-200 bg-emerald-50 text-emerald-800',
    },
    {
      id: 'arrived_at_pickup',
      label: 'Arrived at Pickup',
      sub: booking.pickupAddress ? String(booking.pickupAddress).split(',')[0] : 'Customer Pickup Location',
      icon: '',
      timeStr: formatTimeAmPm(rawArrivedIso),
      dateStr: formatDateShort(rawArrivedIso),
      rawIso: rawArrivedIso,
      status: rawArrivedIso ? 'COMPLETED' : booking.status === 'DRIVER_EN_ROUTE' ? 'IN_PROGRESS' : 'PENDING',
      extraInfo: rawArrivedIso ? 'Driver on spot' : 'En Route to pickup',
      badgeColor: 'border-blue-200 bg-blue-50 text-blue-800',
    },
    {
      id: 'customer_waiting',
      label: 'Customer Waiting Time',
      sub: waitTimeWindow ? `Window: ${waitTimeWindow}` : isWaitingActive ? 'Waiting In Progress' : 'Boarding & Pickup Window',
      icon: '',
      timeStr:
        isWaitingActive
          ? totalWaitSecs > 0 ? `${Math.round(totalWaitSecs / 60)}m (Active)` : 'Waiting...'
          : recordedWaitMins > 0
          ? `${recordedWaitMins} Mins`
          : totalWaitSecs > 0
          ? `${totalWaitSecs}s`
          : rawArrivedIso && !rawStartedIso
          ? 'Waiting...'
          : '0 Mins',
      dateStr: formatDateShort(rawArrivedIso || rawStartedIso || waitEvt?.createdAt),
      rawIso: rawArrivedIso,
      status: isWaitingActive ? 'IN_PROGRESS' : (recordedWaitMins > 0 || totalWaitSecs > 0) ? 'COMPLETED' : rawArrivedIso && !rawStartedIso ? 'IN_PROGRESS' : 'PENDING',
      extraInfo:
        isWaitingActive
          ? 'Driver waiting for customer now'
          : waitingSessions.length > 0
          ? `${waitingSessions.length} session${waitingSessions.length > 1 ? 's' : ''} recorded`
          : recordedWaitMins > 0
          ? `${recordedWaitMins} mins waited`
          : rawArrivedIso && !rawStartedIso
          ? 'Driver waiting for customer'
          : 'No wait time recorded',
      badgeColor:
        isWaitingActive
          ? 'border-amber-300 bg-amber-100 text-amber-950 font-bold'
          : (recordedWaitMins > 0 || totalWaitSecs > 0)
          ? 'border-amber-200 bg-amber-50 text-amber-900'
          : 'border-slate-200 bg-slate-50 text-slate-600',
    },
    {
      id: 'trip_started',
      label: 'Odometer Image & Trip Start',
      sub: booking.startingOdometer ? `Start Odometer: ${booking.startingOdometer} KM` : 'OTP & Start Odometer',
      icon: '',
      timeStr: formatTimeAmPm(rawStartedIso),
      dateStr: formatDateShort(rawStartedIso),
      rawIso: rawStartedIso,
      status: rawStartedIso ? 'COMPLETED' : booking.status === 'TRIP_STARTED' ? 'IN_PROGRESS' : 'PENDING',
      extraInfo: booking.startingOdometer ? `${booking.startingOdometer} KM` : 'Pending OTP',
      badgeColor: 'border-indigo-200 bg-indigo-50 text-indigo-800',
    },
    {
      id: 'trip_completed',
      label: 'Reached Destination & Drop',
      sub: booking.actualDropAddress
        ? String(booking.actualDropAddress).split(',')[0]
        : String(booking.dropAddress || '').split(',')[0],
      icon: '',
      timeStr: formatTimeAmPm(rawCompletedIso),
      dateStr: formatDateShort(rawCompletedIso),
      rawIso: rawCompletedIso,
      status:
        rawCompletedIso || booking.status === 'TRIP_COMPLETED'
          ? 'COMPLETED'
          : rawStartedIso
          ? 'IN_PROGRESS'
          : 'PENDING',
      extraInfo: booking.finalOdometer
        ? `${booking.finalOdometer} KM (${booking.actualDistanceKm || '0'} KM)`
        : 'In Transit',
      badgeColor: 'border-emerald-200 bg-emerald-50 text-emerald-900',
    },
  ];

  return {
    milestones,
    photosTime: formatTimeAmPm(rawPhotosIso),
    arrivedPickupTime: formatTimeAmPm(rawArrivedIso),
    waitingMinutes: recordedWaitMins,
    totalAccumulatedSeconds: totalWaitSecs,
    isWaitingActive,
    waitingSessions,
    waitingTimeWindow: waitTimeWindow,
    startedTime: formatTimeAmPm(rawStartedIso),
    completedTime: formatTimeAmPm(rawCompletedIso),
    totalTripDuration,
    drivingDuration,
  };
}

function safeJsonParse(val: string): any {
  try {
    return JSON.parse(val);
  } catch {
    return null;
  }
}

/**
 * Checks whether a booking is a missed trip:
 * The pickup date/time has passed, but the trip was never completed, started, or cancelled.
 */
export function isBookingMissed(b: any): boolean {
  if (!b) return false;
  const s = b.status;
  if (
    s === 'TRIP_COMPLETED' ||
    s === 'TRIP_STARTED' ||
    s === 'DRIVER_EN_ROUTE' ||
    s === 'CANCELLED'
  ) {
    return false;
  }
  const schedVal = b.scheduledAt;
  if (!schedVal) return false;
  const d = new Date(schedVal);
  if (isNaN(d.getTime())) return false;
  return d.getTime() < Date.now();
}

export interface DriverExpenseLine {
  key: string;
  label: string;
  shortLabel: string;
  amount: number;
}

export interface DriverCompletionSummary {
  isCompleted: boolean;
  startOdometer: number | null;
  finalOdometer: number | null;
  bookedDistanceKm: number;
  actualDistanceKm: number | null;
  extraKm: number;
  extraKmRate: number;
  extraKmCharge: number;
  packageHours: number;
  extraHours: number;
  extraHourRate: number;
  extraHourCharge: number;
  waitingMinutes: number;
  baseBookedFare: number;
  finalTripFare: number;
  expenseItems: DriverExpenseLine[];
  tollAmount: number;
  parkingAmount: number;
  chargingAmount: number;
  foodAmount: number;
  generalAmount: number;
  totalExtras: number;
  advancePaid: number;
  isAdvancePaid: boolean;
  baseBalance: number;
  finalBalanceAmount: number;
  exactGrandTotal: number;
  paymentMethod: string | null;
  isPayLater: boolean;
  isBalancePaid: boolean;
  paymentBadgeLabel: string;
  paymentBadgeShort: string;
  paymentTone: 'emerald' | 'sky' | 'amber' | 'slate';
  actualDropAddress: string | null;
  completedAt: string | null;
}

const EXPENSE_FIELD_DEFINITIONS: Array<{
  key: string;
  payloadKeys: string[];
  label: string;
  shortLabel: string;
}> = [
  { key: 'nh_toll', payloadKeys: ['nhTollAmount'], label: 'NH Toll', shortLabel: 'NH Toll' },
  {
    key: 'expressway_toll',
    payloadKeys: ['expresswayTollAmount', 'niceRoadTollAmount'],
    label: 'Expressway Toll',
    shortLabel: 'Exp Toll',
  },
  { key: 'parking', payloadKeys: ['parkingAmount'], label: 'Parking', shortLabel: 'Parking' },
  { key: 'airport_fee', payloadKeys: ['airportFeeAmount'], label: 'Airport Fee', shortLabel: 'Airport Fee' },
  { key: 'airport_toll', payloadKeys: ['airportTollAmount'], label: 'Airport Toll', shortLabel: 'Airport Toll' },
  { key: 'state_permit', payloadKeys: ['statePermitAmount'], label: 'State Permit', shortLabel: 'State Permit' },
  { key: 'special_permit', payloadKeys: ['specialPermitAmount'], label: 'Special Permit', shortLabel: 'Special Permit' },
  { key: 'charging', payloadKeys: ['chargingAmount'], label: 'EV Charging', shortLabel: 'Charging' },
  { key: 'food', payloadKeys: ['foodAmount', 'foodCharges'], label: 'Food / Refreshment', shortLabel: 'Food' },
  { key: 'general', payloadKeys: ['generalAmount', 'generalCharges'], label: 'Other Charges', shortLabel: 'Other' },
];

/**
 * Extracts all driver-entered trip completion metrics, itemized additional expenses,
 * and final customer payment settlement state from a booking record.
 */
export function getDriverCompletionSummary(booking: any): DriverCompletionSummary {
  const events: any[] = Array.isArray(booking?.tripEvents) ? booking.tripEvents : [];
  const completeEvent = events.find((e) => e?.type === 'TRIP_COMPLETED');
  const payLaterEvent = events.find(
    (e) => e?.type === 'CUSTOMER_PAY_LATER' || e?.type === 'CUSTOMER_PAY_LATER_REVERTED'
  );
  const completedPayload =
    (typeof completeEvent?.payloadJson === 'string'
      ? safeJsonParse(completeEvent.payloadJson)
      : completeEvent?.payloadJson) || {};
  const payLaterPayload =
    (payLaterEvent?.type === 'CUSTOMER_PAY_LATER'
      ? typeof payLaterEvent.payloadJson === 'string'
        ? safeJsonParse(payLaterEvent.payloadJson)
        : payLaterEvent.payloadJson
      : null) || {};
  const waitEvent = events.find((e) => e?.type === 'WAITING_RECORDED');
  const waitPayload =
    (typeof waitEvent?.payloadJson === 'string'
      ? safeJsonParse(waitEvent.payloadJson)
      : waitEvent?.payloadJson) || {};

  const isCompleted = booking?.status === 'TRIP_COMPLETED' || Boolean(completeEvent);

  const startOdoRaw = booking?.startingOdometer ?? completedPayload.startOdometer;
  const finalOdoRaw = booking?.finalOdometer ?? completedPayload.finalOdometer;
  const startOdometer =
    startOdoRaw !== null && startOdoRaw !== undefined && !isNaN(Number(startOdoRaw))
      ? Number(startOdoRaw)
      : null;
  const finalOdometer =
    finalOdoRaw !== null && finalOdoRaw !== undefined && !isNaN(Number(finalOdoRaw))
      ? Number(finalOdoRaw)
      : null;

  const bookedDistanceKm = Number(completedPayload.bookedDistanceKm ?? booking?.distanceKm ?? 0);
  const rawActualDist = booking?.actualDistanceKm ?? completedPayload.actualDistanceKm;
  const actualDistanceKm =
    rawActualDist !== null && rawActualDist !== undefined && !isNaN(Number(rawActualDist))
      ? Number(rawActualDist)
      : startOdometer !== null && finalOdometer !== null && finalOdometer >= startOdometer
      ? Math.round((finalOdometer - startOdometer) * 10) / 10
      : null;

  const extraKm = Number(completedPayload.extraKm || 0);
  const extraKmRate = Number(completedPayload.extraKmRate || 0);
  const extraKmCharge = Number(completedPayload.extraKmCharge || 0);
  const packageHours = Number(completedPayload.packageHours || 0);
  const extraHours = Number(completedPayload.extraHours || 0);
  const extraHourRate = Number(completedPayload.extraHourRate || 0);
  const extraHourCharge = Number(completedPayload.extraHourCharge || 0);
  const waitingMinutes = Number(
    completedPayload.waitingMinutes ?? waitPayload.waitingMinutes ?? 0
  );

  const finalTripFare = Number(completedPayload.finalTripFare ?? booking?.estimatedFare ?? 0);
  const baseBookedFare = Number(completedPayload.baseBookedFare || finalTripFare);

  const tollAmount = Number(booking?.tollAmount ?? completedPayload.tollAmount ?? 0);
  const parkingAmount = Number(booking?.parkingAmount ?? completedPayload.parkingAmount ?? 0);
  const chargingAmount = Number(completedPayload.chargingAmount || 0);
  const foodAmount = Number(completedPayload.foodAmount ?? completedPayload.foodCharges ?? 0);
  const generalAmount = Number(completedPayload.generalAmount ?? completedPayload.generalCharges ?? 0);

  const expenseItems: DriverExpenseLine[] = [];
  for (const def of EXPENSE_FIELD_DEFINITIONS) {
    let val = 0;
    if (def.key === 'parking') {
      val = parkingAmount;
    } else {
      for (const pk of def.payloadKeys) {
        const candidate = Number(completedPayload[pk] ?? payLaterPayload[pk] ?? 0);
        if (candidate > 0) {
          val = candidate;
          break;
        }
      }
    }
    if (val > 0) {
      expenseItems.push({
        key: def.key,
        label: def.label,
        shortLabel: def.shortLabel,
        amount: val,
      });
    }
  }

  // Fallback to addedExpenses array when itemized keys aren't populated yet
  if (expenseItems.length === 0 && Array.isArray(completedPayload.addedExpenses)) {
    for (const item of completedPayload.addedExpenses) {
      const amt = Number(item?.amount || 0);
      if (amt > 0) {
        expenseItems.push({
          key: String(item.type || item.id || item.title || 'extra'),
          label: String(item.title || 'Trip Expense'),
          shortLabel: String(item.title || 'Expense'),
          amount: amt,
        });
      }
    }
  }

  const tollKeySet = new Set([
    'nh_toll',
    'expressway_toll',
    'airport_fee',
    'airport_toll',
    'state_permit',
    'special_permit',
  ]);
  const itemizedTollSum = expenseItems
    .filter((i) => tollKeySet.has(i.key))
    .reduce((sum, i) => sum + i.amount, 0);
  const leftoverToll = Math.max(0, Math.round((tollAmount - itemizedTollSum) * 100) / 100);
  if (leftoverToll > 0) {
    expenseItems.push({
      key: 'toll_gate',
      label: itemizedTollSum > 0 ? 'Other Toll Charges' : 'Toll Gate Charges',
      shortLabel: 'Toll',
      amount: leftoverToll,
    });
  }

  const summedItemsTotal = expenseItems.reduce((sum, i) => sum + i.amount, 0);
  const rawTotals = tollAmount + parkingAmount + chargingAmount + foodAmount + generalAmount;
  const totalExtras =
    Math.max(
      summedItemsTotal,
      rawTotals,
      Number(completedPayload.totalExtraCharges || 0)
    ) || 0;

  const isAdvancePaid = booking?.advancePaymentStatus === 'PAID';
  const advancePaid = isAdvancePaid ? Number(booking?.advanceAmount || 0) : 0;
  const baseBalance = Math.max(0, Math.round(finalTripFare - advancePaid));
  const finalBalanceAmount = baseBalance + totalExtras;
  const exactGrandTotal = finalTripFare + totalExtras;

  const balancePayment = Array.isArray(booking?.payments)
    ? booking.payments.find((p: any) => p?.type === 'BALANCE')
    : null;
  const isPayLater =
    Boolean(booking?.isPayLater) ||
    Boolean(booking?.customerPaysLater) ||
    payLaterEvent?.type === 'CUSTOMER_PAY_LATER' ||
    completedPayload.isPayLater === true ||
    completedPayload.paymentMethod === 'PAY_LATER';
  const paymentMethod: string | null =
    balancePayment?.paymentMethod || completedPayload.paymentMethod || null;
  const isBalancePaid =
    booking?.balancePaymentStatus === 'PAID' || balancePayment?.status === 'PAID';

  let paymentBadgeLabel = 'Balance Pending';
  let paymentBadgeShort = 'Balance Pending';
  let paymentTone: 'emerald' | 'sky' | 'amber' | 'slate' = 'amber';

  if (isPayLater && !isBalancePaid) {
    paymentBadgeLabel = `Pay Later — Balance Pending (₹${finalBalanceAmount.toLocaleString('en-IN')})`;
    paymentBadgeShort = `Pay Later: ₹${finalBalanceAmount.toLocaleString('en-IN')} Due`;
    paymentTone = 'amber';
  } else if (isCompleted && finalBalanceAmount === 0 && isAdvancePaid) {
    paymentBadgeLabel = `Full Payment Paid (₹${exactGrandTotal.toLocaleString('en-IN')})`;
    paymentBadgeShort = 'Full Pay ✓';
    paymentTone = 'emerald';
  } else if (paymentMethod === 'CASH') {
    paymentBadgeLabel = `Paid Cash to Driver (₹${finalBalanceAmount.toLocaleString('en-IN')})`;
    paymentBadgeShort = `Paid Cash ₹${finalBalanceAmount.toLocaleString('en-IN')}`;
    paymentTone = 'emerald';
  } else if (paymentMethod === 'UPI_QR' || paymentMethod === 'RAZORPAY' || paymentMethod === 'NET_BANKING') {
    const label = paymentMethod === 'UPI_QR' ? 'Paid via UPI QR' : `Paid via ${paymentMethod}`;
    paymentBadgeLabel = `${label} (₹${finalBalanceAmount.toLocaleString('en-IN')})`;
    paymentBadgeShort = `${paymentMethod === 'UPI_QR' ? 'UPI Paid' : 'Full Paid'} ₹${finalBalanceAmount.toLocaleString('en-IN')}`;
    paymentTone = 'sky';
  } else if (isBalancePaid) {
    paymentBadgeLabel = isPayLater
      ? `Admin Collected Balance (₹${finalBalanceAmount.toLocaleString('en-IN')})`
      : `Full Trip Payment Paid (₹${exactGrandTotal.toLocaleString('en-IN')})`;
    paymentBadgeShort = 'Full Paid ✓';
    paymentTone = 'emerald';
  } else {
    paymentTone = isCompleted ? 'amber' : 'slate';
  }

  return {
    isCompleted,
    startOdometer,
    finalOdometer,
    bookedDistanceKm,
    actualDistanceKm,
    extraKm,
    extraKmRate,
    extraKmCharge,
    packageHours,
    extraHours,
    extraHourRate,
    extraHourCharge,
    waitingMinutes,
    baseBookedFare,
    finalTripFare,
    expenseItems,
    tollAmount,
    parkingAmount,
    chargingAmount,
    foodAmount,
    generalAmount,
    totalExtras,
    advancePaid,
    isAdvancePaid,
    baseBalance,
    finalBalanceAmount,
    exactGrandTotal,
    paymentMethod,
    isPayLater,
    isBalancePaid,
    paymentBadgeLabel,
    paymentBadgeShort,
    paymentTone,
    actualDropAddress: booking?.actualDropAddress || completedPayload.actualDropAddress || null,
    completedAt: booking?.actualCompletedAt || completedPayload.timestamp || null,
  };
}
