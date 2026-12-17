/**
 * Helper utilities to extract and format Trip Date & Customer Requirements for Driver App
 */

import {
  getTripInProcessSync,
  isTripVerificationCompletedSync,
  isTripPickupReachedSync,
  isTripOdometerCompletedSync,
  isTripDestinationReachedSync,
} from './tripState';

export interface RequirementPill {
  icon: string;
  label: string;
  type?: 'default' | 'highlight' | 'warning' | 'info';
}

export function formatTripDateTime(dateStr?: string | null, t?: (key: string, options?: any) => string): {
  dateText: string;
  timeText: string;
  fullText: string;
  isToday: boolean;
  isTomorrow: boolean;
} {
  const tr = (k: string, d: string, opts?: any) => (t ? t(k, { defaultValue: d, ...opts }) : d);
  if (!dateStr) {
    const imm = tr('trip_reqs.immediate_pickup', 'Immediate Pickup');
    const now = tr('trip_reqs.now', 'Now');
    return {
      dateText: imm,
      timeText: now,
      fullText: imm,
      isToday: true,
      isTomorrow: false,
    };
  }
  let cleanStr = typeof dateStr === 'string' ? dateStr : String(dateStr);
  cleanStr = cleanStr.replace(/^00(\d{2})/, (_, yy) => `20${yy}`);
  cleanStr = cleanStr.replace(/^(\d{1,3})-/, (_, y) => `${String(Number(y) < 100 ? 2000 + Number(y) : Number(y)).padStart(4, '0')}-`);
  const d = new Date(cleanStr);
  if (isNaN(d.getTime())) {
    return {
      dateText: String(dateStr),
      timeText: '',
      fullText: String(dateStr),
      isToday: false,
      isTomorrow: false,
    };
  }
  if (d.getFullYear() < 100) d.setFullYear(2000 + d.getFullYear());
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const tripStart = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const oneDayMs = 24 * 60 * 60 * 1000;
  const isToday = tripStart === todayStart;
  const isTomorrow = tripStart === todayStart + oneDayMs;

  const dateFormatted = d.toLocaleDateString('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  const timeFormatted = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  let datePrefix = dateFormatted;
  const dayMonth = d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  if (isToday) datePrefix = `${tr('dashboard.today_cap', 'Today')}, ${dayMonth}`;
  else if (isTomorrow) datePrefix = `${tr('dashboard.tomorrow_cap', 'Tomorrow')}, ${dayMonth}`;

  return {
    dateText: datePrefix,
    timeText: timeFormatted,
    fullText: `${datePrefix} • ${timeFormatted}`,
    isToday,
    isTomorrow,
  };
}

export function parseCustomerRequirements(booking: any, t?: (key: string, options?: any) => string): RequirementPill[] {
  if (!booking) return [];
  const pills: RequirementPill[] = [];
  const tr = (k: string, d: string, opts?: any) => (t ? t(k, { defaultValue: d, ...opts }) : d);

  // 1. Passengers / Travellers
  const pax = booking.passengers || booking.passengerCount;
  if (pax && Number(pax) > 0) {
    const count = Number(pax);
    const label = count === 1
      ? tr('trip_reqs.traveller_one', `${count} Traveller`, { count })
      : tr('trip_reqs.traveller_other', `${count} Travellers`, { count });
    pills.push({
      icon: 'people',
      label,
      type: 'default',
    });
  }

  // 2. Luggage Load
  const lug = booking.luggage || booking.luggageDetails;
  if (lug) {
    if (typeof lug === 'string' && lug.trim().length > 0) {
      const cleanLug = lug.replace(/^Luggage:\s*/i, '').trim();
      let translatedLug = cleanLug;
      const lower = cleanLug.toLowerCase();
      if (lower === 'no luggage' || lower === '0 luggage') {
        translatedLug = tr('trip_reqs.no_luggage', 'No Luggage');
      } else if (lower === 'normal luggage') {
        translatedLug = tr('trip_reqs.normal_luggage', 'Normal Luggage');
      } else if (lower.includes('heavy') || lower.includes('extra luggage')) {
        translatedLug = tr('trip_reqs.heavy_luggage', 'Heavy / Extra Luggage');
      }
      pills.push({
        icon: 'briefcase',
        label: translatedLug,
        type: 'default',
      });
    } else if (typeof lug === 'object') {
      const parts: string[] = [];
      if (lug.small) parts.push(tr('trip_reqs.small_bags', `${lug.small} Small`, { count: lug.small }));
      if (lug.medium) parts.push(tr('trip_reqs.med_bags', `${lug.medium} Med`, { count: lug.medium }));
      if (lug.large) parts.push(tr('trip_reqs.large_bags', `${lug.large} Large`, { count: lug.large }));
      if (parts.length > 0) {
        pills.push({
          icon: 'briefcase',
          label: parts.join(', '),
          type: 'default',
        });
      }
    }
  }

  // Search through specialRequirements, notes, and direct fields
  const texts: string[] = [];
  if (booking.specialRequirements) texts.push(String(booking.specialRequirements));
  if (booking.notes) texts.push(String(booking.notes));
  if (Array.isArray(booking.tripEvents)) {
    for (const evt of booking.tripEvents) {
      try {
        const p = typeof evt.payloadJson === 'string' ? JSON.parse(evt.payloadJson) : evt.payloadJson;
        if (p?.specialRequirements) texts.push(String(p.specialRequirements));
        if (p?.notes) texts.push(String(p.notes));
      } catch (_) {}
    }
  }
  const combinedText = texts.join(' | ').toLowerCase();

  // 3. Senior Citizens
  if (
    booking.hasSeniorCitizen ||
    booking.isSeniorCitizen ||
    combinedText.includes('senior citizen') ||
    combinedText.includes('elderly') ||
    combinedText.includes('age 60+')
  ) {
    pills.push({
      icon: 'body',
      label: tr('trip_reqs.senior_citizen', 'Senior Citizen (60+)'),
      type: 'highlight',
    });
  }

  // 4. Return Journey Later
  if (
    booking.needReturnJourney ||
    booking.returnJourney ||
    combinedText.includes('return journey') ||
    combinedText.includes('return trip') ||
    booking.tripType === 'ROUND' ||
    booking.tripType === 'ROUND_TRIP'
  ) {
    pills.push({
      icon: 'repeat',
      label: tr('trip_reqs.return_round_trip', 'Return / Round Trip'),
      type: 'info',
    });
  }

  // 5. Roof Luggage Carrier
  if (
    booking.requestCarrier ||
    booking.hasCarrier ||
    booking.roofCarrier ||
    combinedText.includes('carrier')
  ) {
    pills.push({
      icon: 'cube',
      label: tr('trip_reqs.roof_carrier', 'Roof Carrier'),
      type: 'default',
    });
  }

  // 6. Pet Friendly
  if (
    booking.hasPet ||
    booking.isPetFriendly ||
    booking.petFriendly ||
    combinedText.includes('pet friendly') ||
    combinedText.includes('pet')
  ) {
    const petType = booking.petType ? ` (${booking.petType})` : '';
    pills.push({
      icon: 'paw',
      label: `${tr('trip_reqs.pet_friendly', 'Pet Friendly')}${petType}`,
      type: 'warning',
    });
  }

  // 7. Child / Baby on board
  if (combinedText.includes('baby on board') || combinedText.includes('child safety')) {
    pills.push({
      icon: 'shield-checkmark',
      label: tr('trip_reqs.baby_on_board', 'Baby on Board'),
      type: 'info',
    });
  }

  // 8. Pregnancy Friendly
  if (combinedText.includes('pregnancy')) {
    pills.push({
      icon: 'heart',
      label: tr('trip_reqs.pregnancy_friendly', 'Pregnancy Friendly'),
      type: 'highlight',
    });
  }

  // 9. Accessibility / Wheelchair
  if (combinedText.includes('accessibility') || combinedText.includes('handicapped') || combinedText.includes('wheelchair')) {
    pills.push({
      icon: 'accessibility',
      label: tr('trip_reqs.special_assistance', 'Special Assistance'),
      type: 'highlight',
    });
  }

  // 10. Flight Number
  if (booking.flightNumber) {
    pills.push({
      icon: 'airplane',
      label: tr('trip_reqs.flight', `Flight ${booking.flightNumber}`, { flightNum: booking.flightNumber }),
      type: 'info',
    });
  } else {
    const flightMatch = combinedText.match(/flight(?:\s*number)?:\s*([a-z0-9\-]+)/i);
    if (flightMatch && flightMatch[1]) {
      const flightNum = flightMatch[1].toUpperCase();
      pills.push({
        icon: 'airplane',
        label: tr('trip_reqs.flight', `Flight ${flightNum}`, { flightNum }),
        type: 'info',
      });
    }
  }

  return pills;
}

export function extractCustomerNotes(booking: any): string | null {
  if (!booking) return null;
  const notes = booking.notes || booking.specialRequirements;
  if (!notes || typeof notes !== 'string') return null;

  const lines = notes.split('|').map((s) => s.trim()).filter(Boolean);
  const userNotes: string[] = [];
  for (const l of lines) {
    if (
      l.startsWith('[FLEET') ||
      l.startsWith('[CORPORATE') ||
      l.startsWith('Payment') ||
      l.startsWith('Intermediate Stops:') ||
      l.startsWith('Via Stops') ||
      l.startsWith('Alt Contact:') ||
      l.startsWith('Alt Email:') ||
      l.startsWith('GSTIN:') ||
      l.startsWith('GST Details:') ||
      l.startsWith('Luggage:') ||
      l.startsWith('Roof Luggage Carrier') ||
      l.startsWith('Senior Citizen') ||
      l.startsWith('Return Journey') ||
      l.startsWith('Airport Drop') ||
      l.startsWith('Airport Pickup') ||
      l.startsWith('Pet Friendly') ||
      l.startsWith('Baby on Board') ||
      l.startsWith('Pregnancy Friendly') ||
      l.startsWith('Accessibility Assistance') ||
      l.startsWith('Flight:') ||
      l.startsWith('Flight Number:')
    ) {
      continue;
    }
    userNotes.push(l);
  }
  return userNotes.length > 0 ? userNotes.join(' • ') : null;
}

const STARTED_OR_IN_PROCESS_STATUSES = new Set<string>([
  'TRIP_STARTED',
  'ON_TRIP',
  'IN_PROGRESS',
  'STARTED',
  'DRIVER_EN_ROUTE',
  'EN_ROUTE',
  'ARRIVED',
  'DRIVER_ARRIVED',
  'OTP_VERIFIED',
]);

/**
 * Returns true when a trip is already started / in progress (renders MANAGE TRIP CTA).
 */
export function isTripStartedOrInProcess(trip: any, activeBooking?: any): boolean {
  if (!trip) return false;
  const rawTrip = trip?.booking || trip;

  const isMatchingActive = Boolean(
    activeBooking &&
      (activeBooking.id === rawTrip?.id ||
        (rawTrip?.humanReadableRef && activeBooking.humanReadableRef === rawTrip?.humanReadableRef))
  );

  const effectiveStatus = String((isMatchingActive && activeBooking?.status) || rawTrip?.status || '')
    .trim()
    .toUpperCase();

  if (STARTED_OR_IN_PROCESS_STATUSES.has(effectiveStatus)) {
    return true;
  }

  if (
    rawTrip?.startedAt ||
    rawTrip?.actualStartedAt ||
    (isMatchingActive && (activeBooking?.startedAt || activeBooking?.actualStartedAt)) ||
    rawTrip?.isTripStarted ||
    (isMatchingActive && activeBooking?.isTripStarted)
  ) {
    return true;
  }

  const targetBookingId = rawTrip?.id || (isMatchingActive ? activeBooking?.id : undefined);
  if (
    targetBookingId &&
    (getTripInProcessSync(targetBookingId) ||
      isTripVerificationCompletedSync(targetBookingId) ||
      isTripPickupReachedSync(targetBookingId) ||
      isTripOdometerCompletedSync(targetBookingId) ||
      isTripDestinationReachedSync(targetBookingId))
  ) {
    return true;
  }

  return false;
}

/**
 * Sort trips placing active/started (MANAGE TRIP) trips on top,
 * then sorting remaining trips chronologically by scheduled date/time ascending.
 */
export function sortTripsByDateTimeAscending<T>(trips: T[], activeBooking?: any): T[] {
  if (!Array.isArray(trips)) return [];
  return [...trips].sort((a: any, b: any) => {
    const bA = a?.booking || a;
    const bB = b?.booking || b;

    const startedA = isTripStartedOrInProcess(bA, activeBooking) ? 1 : 0;
    const startedB = isTripStartedOrInProcess(bB, activeBooking) ? 1 : 0;
    if (startedA !== startedB) {
      return startedB - startedA; // Active/started (MANAGE TRIP) trip always on top
    }

    const getMs = (item: any) => {
      const val = item?.scheduledAt || item?.pickupDateTime;
      if (!val) {
        const created = item?.createdAt;
        if (!created) return Number.MAX_SAFE_INTEGER;
        const cMs = new Date(created).getTime();
        return isNaN(cMs) ? Number.MAX_SAFE_INTEGER : cMs;
      }
      const t = new Date(val).getTime();
      return isNaN(t) ? Number.MAX_SAFE_INTEGER : t;
    };

    const timeA = getMs(bA);
    const timeB = getMs(bB);

    if (timeA !== timeB) {
      return timeA - timeB; // Earliest first
    }

    const broadcastA = new Date(a?.broadcastAt || bA?.createdAt || 0).getTime() || 0;
    const broadcastB = new Date(b?.broadcastAt || bB?.createdAt || 0).getTime() || 0;
    return broadcastA - broadcastB;
  });
}

/**
 * Check if customer phone is released for a trip (allowing driver to call/message and slide to start trip)
 * 1. Explicitly released by Admin/Customer (customerPhoneReleased === true)
 * 2. Trip is already in progress / started
 * 3. Immediate trip or pickup is within 5 hours
 */
export function isTripPhoneReleased(trip: any, activeBooking?: any): boolean {
  if (!trip) return false;
  if (trip.customerPhoneReleased) return true;

  const isMatchingActive = Boolean(
    activeBooking &&
      (activeBooking.id === trip.id ||
        (trip.humanReadableRef && activeBooking.humanReadableRef === trip.humanReadableRef))
  );
  const effectiveStatus = (isMatchingActive && activeBooking?.status) || trip?.status;

  if (effectiveStatus === 'COMPLETED' || isTripStartedOrInProcess(trip, activeBooking)) {
    return true;
  }

  if (!trip?.scheduledAt) return true;
  const d = new Date(trip.scheduledAt);
  if (isNaN(d.getTime())) return false;
  const diffHours = (d.getTime() - Date.now()) / (1000 * 60 * 60);
  return diffHours <= 5;
}

export interface FleetInfo {
  display: string;
  category: string;
}

export function normalizeFleetName(name: string): string {
  if (!name || typeof name !== 'string') return '';
  const clean = name.replace(/\s*[–—\-]\s*/g, ' – ').trim();
  const lower = clean.toLowerCase();
  if (lower.includes('compact') || lower.includes('glanza') || lower.includes('wagonr') || lower.includes('tiago')) {
    return 'Sedan – Compact';
  }
  if (lower.includes('etios')) {
    return 'Sedan – Toyota Etios';
  }
  if (lower.includes('dzire') || lower.includes('swift')) {
    return 'Sedan – Swift Dzire';
  }
  if (lower.includes('ertiga')) {
    return 'SUV – Ertiga';
  }
  if (lower.includes('carens')) {
    return 'SUV – Kia Carens';
  }
  if (lower.includes('crysta')) {
    return 'SUV – Innova Crysta';
  }
  if (lower.includes('innova')) {
    return 'SUV – Toyota Innova';
  }
  if (lower.includes('urbania')) {
    return 'Force Urbania';
  }
  if (lower.includes('traveller') || lower.includes('traveler')) {
    return 'Tempo Traveller';
  }
  return clean;
}

export function getFleetDisplay(b: any): FleetInfo {
  if (!b) return { display: 'Sedan – Swift Dzire', category: 'SWIFT_DZIRE' };

  // 1. Direct explicit fleetName or selectedVehicleName
  const directName = b?.fleetName || b?.selectedVehicleName || b?.vehicleName;
  if (directName && typeof directName === 'string' && directName.trim().length > 0) {
    const display = normalizeFleetName(directName.trim());
    return { display, category: b?.fleetId || b?.category || 'VEHICLE' };
  }

  // 2. Check tripEvents BOOKING_CREATED payload
  if (Array.isArray(b?.tripEvents)) {
    for (const evt of b.tripEvents) {
      try {
        const p = typeof evt.payloadJson === 'string' ? JSON.parse(evt.payloadJson) : evt.payloadJson;
        const pName = p?.fleetName || p?.selectedVehicleName || p?.vehicleName;
        if (pName && typeof pName === 'string' && pName.trim().length > 0) {
          return { display: normalizeFleetName(pName.trim()), category: p?.fleetId || b?.category || 'VEHICLE' };
        }
      } catch (_) {}
    }
  }

  // 3. Check notes or specialRequirements for [FLEET: ...]
  const combinedNotes = `${b?.notes || ''} ${b?.specialRequirements || ''}`;
  const fleetTagMatch = combinedNotes.match(/\[FLEET:\s*([^\]|;\n]+)\]/i);
  if (fleetTagMatch && fleetTagMatch[1]) {
    return { display: normalizeFleetName(fleetTagMatch[1].trim()), category: b?.category || 'VEHICLE' };
  }

  // 4. Resolve from fleetId or category
  let rawCat = (
    b?.fleetId ||
    b?.category ||
    b?.vehicleCategory ||
    b?.vehicle?.category ||
    b?.carType ||
    b?.fleetCategory?.name ||
    b?.fleetCategory ||
    ''
  ).toString().toUpperCase().trim();

  // Also check if any tripEvent payload has fleetId
  if (Array.isArray(b?.tripEvents)) {
    for (const evt of b.tripEvents) {
      try {
        const p = typeof evt.payloadJson === 'string' ? JSON.parse(evt.payloadJson) : evt.payloadJson;
        if (p?.fleetId) {
          rawCat = String(p.fleetId).toUpperCase().trim();
          break;
        }
      } catch (_) {}
    }
  }

  const model = (b?.vehicle?.model || b?.vehicleModel || b?.carModel || b?.vehicleName || '').toLowerCase();

  switch (rawCat) {
    case 'SWIFT_DZIRE':
    case 'DZIRE':
      return { display: 'Sedan – Swift Dzire', category: 'SWIFT_DZIRE' };

    case 'TOYOTA_ETIOS':
    case 'ETIOS':
      return { display: 'Sedan – Toyota Etios', category: 'TOYOTA_ETIOS' };

    case 'HATCHBACK':
    case 'COMPACT':
      return { display: 'Sedan – Compact', category: 'HATCHBACK' };

    case 'SUV_ERTIGA':
    case 'ERTIGA':
      return { display: 'SUV – Ertiga', category: 'SUV_ERTIGA' };

    case 'SUV_CARENS':
    case 'CARENS':
      return { display: 'SUV – Kia Carens', category: 'SUV_CARENS' };

    case 'SUV_INNOVA':
    case 'INNOVA':
      return { display: 'SUV – Toyota Innova', category: 'SUV_INNOVA' };

    case 'SUV_CRYSTA':
    case 'INNOVA_CRYSTA':
    case 'SUV_PREMIUM':
    case 'CRYSTA':
      return { display: 'SUV – Innova Crysta', category: 'SUV_CRYSTA' };

    case 'SEDAN':
      if (model.includes('etios') || model.includes('toyota')) {
        return { display: 'Sedan – Toyota Etios', category: 'TOYOTA_ETIOS' };
      }
      if (model.includes('dzire') || model.includes('swift')) {
        return { display: 'Sedan – Swift Dzire', category: 'SWIFT_DZIRE' };
      }
      return { display: 'Sedan – Swift Dzire', category: 'SEDAN' };

    case 'SUV':
      if (model.includes('carens') || model.includes('kia')) {
        return { display: 'SUV – Kia Carens', category: 'SUV_CARENS' };
      }
      if (model.includes('crysta')) {
        return { display: 'SUV – Innova Crysta', category: 'SUV_CRYSTA' };
      }
      if (model.includes('innova')) {
        return { display: 'SUV – Toyota Innova', category: 'SUV_INNOVA' };
      }
      return { display: 'SUV – Ertiga', category: 'SUV_ERTIGA' };

    case 'TEMPO_TRAVELER':
    case 'TEMPO_TRAVELLER':
    case 'TRAVELLER':
    case 'TEMPO':
      return { display: 'Tempo Traveller', category: 'TEMPO_TRAVELER' };

    case 'URBANIA':
    case 'FORCE_URBANIA':
      return { display: 'Force Urbania', category: 'URBANIA' };

    default:
      if (model && model.trim().length > 0) return { display: normalizeFleetName(model), category: rawCat || 'VEHICLE' };
      if (rawCat && rawCat.trim().length > 0) return { display: normalizeFleetName(rawCat.replace(/_/g, ' ')), category: rawCat };
      if (b?.vehicle?.plateNumber) return { display: `Vehicle (${b.vehicle.plateNumber})`, category: 'VEHICLE' };
      return { display: 'Sedan – Swift Dzire', category: 'SWIFT_DZIRE' };
  }
}

/**
 * Resolves the exact booking matching bookingId from /api/driver/status response.
 * When bookingId is provided, returns ONLY the matching booking (never another unrelated trip)
 * so multi-booking drivers are never accidentally redirected based on a different trip's status.
 */
export function findBookingInStatusResponse(statusRes: any, bookingId?: string | null): any | null {
  if (!statusRes || !statusRes.success) return null;
  const candidates: any[] = [
    ...(statusRes.activeBooking ? [statusRes.activeBooking] : []),
    ...(Array.isArray(statusRes.upcomingBookings) ? statusRes.upcomingBookings : []),
    ...(Array.isArray(statusRes.driver?.assignedBookings) ? statusRes.driver.assignedBookings : []),
    ...(Array.isArray(statusRes.assignedTrips) ? statusRes.assignedTrips : []),
    ...(Array.isArray(statusRes.assignedBookings) ? statusRes.assignedBookings : []),
  ].filter(Boolean);

  if (bookingId) {
    const target = String(bookingId).trim();
    return (
      candidates.find(
        (item) => item?.id === target || item?.humanReadableRef === target
      ) || null
    );
  }

  return statusRes.activeBooking || candidates[0] || null;
}


