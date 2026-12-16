'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { TripType } from '@kandy-cabs/shared';
import { IconX, IconMapPin, IconCalendar, IconClock } from '@/components/Icons';
import {
  searchOlaPlacesAdmin,
  geocodeOlaAddressAdmin,
  getOlaDirectionsDistanceAdmin,
  OlaPlaceResult,
} from '@/lib/olaMaps';

interface StopDraft {
  label: string;
  lat?: number;
  lng?: number;
}

interface EditBookingModalProps {
  booking: any | null;
  onClose: () => void;
  onSuccess: () => void;
}

type AdminTripTab = 'ONEWAY' | 'ROUND' | 'LOCAL' | 'AIRPORT' | 'CORPORATE' | 'TOUR';

function parseInitialStops(booking: any): StopDraft[] {
  const createdEvt = Array.isArray(booking?.tripEvents)
    ? booking.tripEvents.find((e: any) => e.type === 'BOOKING_CREATED')
    : null;
  const raw =
    booking?.viaStops ||
    booking?.stops ||
    createdEvt?.payloadJson?.viaStops ||
    createdEvt?.payloadJson?.stops ||
    [];
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item: any) => {
      if (typeof item === 'string') return { label: item.trim() };
      if (item && typeof item === 'object') {
        return {
          label: String(item.label || item.address || item.name || '').trim(),
          lat: typeof item.lat === 'number' ? item.lat : undefined,
          lng: typeof item.lng === 'number' ? item.lng : undefined,
        };
      }
      return { label: '' };
    })
    .filter((s) => s.label.length > 0);
}

function mapTabToTripType(tab: AdminTripTab): TripType {
  if (tab === 'ROUND' || tab === 'TOUR') return TripType.ROUND;
  if (tab === 'LOCAL') return TripType.LOCAL;
  if (tab === 'AIRPORT') return TripType.AIRPORT;
  return TripType.ONEWAY;
}

function addDaysIso(isoDate: string, days: number): string {
  if (!isoDate) return '';
  const d = new Date(`${isoDate}T00:00:00`);
  if (isNaN(d.getTime())) return isoDate;
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function EditBookingModal({ booking, onClose, onSuccess }: EditBookingModalProps) {
  const [uiTripTab, setUiTripTab] = useState<AdminTripTab>('ONEWAY');
  const [tripType, setTripType] = useState<TripType>(TripType.ONEWAY);
  const [localRentalHours, setLocalRentalHours] = useState<4 | 8 | 12>(8);
  const [pickupAddress, setPickupAddress] = useState('');
  const [pickupCoords, setPickupCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [dropAddress, setDropAddress] = useState('');
  const [dropCoords, setDropCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [viaStops, setViaStops] = useState<StopDraft[]>([]);
  const [pickupDate, setPickupDate] = useState('');
  const [pickupTime, setPickupTime] = useState('09:00');
  const [returnDate, setReturnDate] = useState('');
  const [returnTime, setReturnTime] = useState('18:00');
  const [corporateMode, setCorporateMode] = useState<'ONCE' | 'DAILY'>('ONCE');
  const [corporateToDate, setCorporateToDate] = useState('');
  const [corporateExcludedDates, setCorporateExcludedDates] = useState<string[]>([]);
  const [corporateExtraTimes, setCorporateExtraTimes] = useState<string[]>([]);
  const [distanceKm, setDistanceKm] = useState('');
  const [estimatedFare, setEstimatedFare] = useState('');
  const [driverPayeeAmount, setDriverPayeeAmount] = useState('');
  const [notes, setNotes] = useState('');

  const [activeField, setActiveField] = useState<'pickup' | 'drop' | number | null>(null);
  const [suggestions, setSuggestions] = useState<OlaPlaceResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [recalculating, setRecalculating] = useState(false);
  const [quoting, setQuoting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!booking) return;
    const createdEvt = Array.isArray(booking.tripEvents)
      ? booking.tripEvents.find((e: any) => e.type === 'BOOKING_CREATED')
      : null;
    const payload = createdEvt?.payloadJson || {};
    const rawType = (booking.tripType as TripType) || TripType.ONEWAY;
    setTripType(rawType);

    if (payload.bookingMode === 'CORPORATE' || payload.corporateMode) {
      setUiTripTab('CORPORATE');
    } else if (payload.bookingMode === 'TOUR' || rawType === TripType.PACKAGE) {
      setUiTripTab('TOUR');
    } else if (rawType === TripType.ROUND) {
      setUiTripTab('ROUND');
    } else if (rawType === TripType.LOCAL) {
      setUiTripTab('LOCAL');
    } else if (rawType === TripType.AIRPORT) {
      setUiTripTab('AIRPORT');
    } else {
      setUiTripTab('ONEWAY');
    }

    const pkgHrs = Number(payload.packageHours || payload.localHours || 0);
    if (pkgHrs === 4 || pkgHrs === 8 || pkgHrs === 12) {
      setLocalRentalHours(pkgHrs);
    } else if (rawType === TripType.LOCAL) {
      const dist = Number(booking.distanceKm || 80);
      setLocalRentalHours(dist <= 40 ? 4 : dist <= 80 ? 8 : 12);
    } else {
      setLocalRentalHours(8);
    }

    setPickupAddress(booking.pickupAddress || '');
    setPickupCoords(
      typeof booking.pickupLat === 'number' && typeof booking.pickupLng === 'number'
        ? { lat: booking.pickupLat, lng: booking.pickupLng }
        : null
    );
    setDropAddress(booking.dropAddress || '');
    setDropCoords(
      typeof booking.dropLat === 'number' && typeof booking.dropLng === 'number'
        ? { lat: booking.dropLat, lng: booking.dropLng }
        : null
    );
    setViaStops(parseInitialStops(booking));

    let initDateStr = '';
    if (booking.scheduledAt) {
      const d = new Date(booking.scheduledAt);
      if (!isNaN(d.getTime())) {
        const yyyy = d.getFullYear();
        const mm = String(d.getMonth() + 1).padStart(2, '0');
        const dd = String(d.getDate()).padStart(2, '0');
        const hh = String(d.getHours()).padStart(2, '0');
        const min = String(d.getMinutes()).padStart(2, '0');
        initDateStr = `${yyyy}-${mm}-${dd}`;
        setPickupDate(initDateStr);
        setPickupTime(`${hh}:${min}`);
      }
    }

    setReturnDate(payload.returnDate || addDaysIso(initDateStr, 1));
    setReturnTime(payload.returnTime || '18:00');
    setCorporateMode(payload.corporateMode === 'DAILY' ? 'DAILY' : 'ONCE');
    setCorporateToDate(payload.corporateToDate || addDaysIso(initDateStr, 7));
    setCorporateExcludedDates(Array.isArray(payload.corporateExcludedDates) ? payload.corporateExcludedDates : []);
    if (Array.isArray(payload.corporatePickupTimes) && payload.corporatePickupTimes.length > 1) {
      setCorporateExtraTimes(payload.corporatePickupTimes.slice(1));
    } else {
      setCorporateExtraTimes([]);
    }

    setDistanceKm(booking.distanceKm != null ? String(booking.distanceKm) : '');
    setEstimatedFare(booking.estimatedFare != null ? String(booking.estimatedFare) : '');
    setDriverPayeeAmount(booking.driverPayeeAmount != null ? String(booking.driverPayeeAmount) : '');
    setNotes(payload.notes || '');
    setErrorMsg('');
    setActiveField(null);
    setSuggestions([]);
  }, [booking]);

  // Corporate Daily date range calculation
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

  useEffect(() => {
    if (activeField === null) {
      setSuggestions([]);
      setSearching(false);
      return;
    }
    const query =
      activeField === 'pickup'
        ? pickupAddress
        : activeField === 'drop'
        ? dropAddress
        : viaStops[activeField]?.label || '';

    if (query.trim().length < 2) {
      setSuggestions([]);
      setSearching(false);
      return;
    }

    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const results = await searchOlaPlacesAdmin(query.trim(), { lat: 12.9141, lng: 74.856 });
        setSuggestions(results);
      } finally {
        setSearching(false);
      }
    }, 320);
    return () => clearTimeout(timer);
  }, [activeField, pickupAddress, dropAddress, viaStops]);

  const resolveCategory = useCallback(() => {
    const createdEvt = Array.isArray(booking?.tripEvents)
      ? booking.tripEvents.find((e: any) => e.type === 'BOOKING_CREATED')
      : null;
    return (
      createdEvt?.payloadJson?.fleetId ||
      createdEvt?.payloadJson?.category ||
      booking?.vehicle?.category ||
      'TOYOTA_ETIOS'
    );
  }, [booking]);

  const refreshLiveQuote = useCallback(
    async (opts: {
      tab: AdminTripTab;
      pkgHours: 4 | 8 | 12;
      pCoords: { lat: number; lng: number } | null;
      dCoords: { lat: number; lng: number } | null;
      stopsList: StopDraft[];
      retDate?: string;
    }) => {
      if (!booking) return;
      const mappedType = mapTabToTripType(opts.tab);
      const calcDays =
        (opts.tab === 'ROUND' || opts.tab === 'TOUR') && opts.retDate && pickupDate
          ? Math.max(1, Math.ceil((new Date(opts.retDate).getTime() - new Date(pickupDate).getTime()) / 86400000) + 1)
          : 1;

      setQuoting(true);
      try {
        const res = await fetch('/api/customer/quote', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            pickupAddress: pickupAddress.trim() || booking.pickupAddress,
            pickupLat: opts.pCoords?.lat ?? booking.pickupLat ?? 12.9141,
            pickupLng: opts.pCoords?.lng ?? booking.pickupLng ?? 74.856,
            dropAddress:
              opts.tab === 'LOCAL'
                ? `Local Rental (${opts.pkgHours} Hrs / ${opts.pkgHours * 10} km)`
                : dropAddress.trim() || booking.dropAddress,
            dropLat: opts.tab === 'LOCAL' ? (opts.pCoords?.lat ?? booking.pickupLat ?? 12.9141) : (opts.dCoords?.lat ?? booking.dropLat ?? 12.9141),
            dropLng: opts.tab === 'LOCAL' ? (opts.pCoords?.lng ?? booking.pickupLng ?? 74.856) : (opts.dCoords?.lng ?? booking.dropLng ?? 74.856),
            viaStops: opts.tab === 'LOCAL' ? [] : opts.stopsList,
            tripType: mappedType,
            scheduledAt: pickupDate ? `${pickupDate}T${pickupTime || '09:00'}:00` : booking.scheduledAt,
            durationDays: calcDays,
            packageHours: opts.pkgHours,
            category: resolveCategory(),
          }),
        });
        if (!res.ok) return;
        const data = await res.json();
        const cat = resolveCategory();
        const quote =
          data?.quotesByCategory?.[cat] ||
          (Array.isArray(data?.quotes) ? data.quotes[0] : null);
        if (quote?.pricing) {
          const fare = Math.round(Number(quote.pricing.totalFare || 0));
          const payee = Math.round(Number(quote.pricing.driverPayeeAmount || fare * 0.77));
          if (fare > 0) setEstimatedFare(String(fare));
          if (payee > 0) setDriverPayeeAmount(String(payee));
          if (opts.tab === 'LOCAL') {
            setDistanceKm(String(quote.pricing.billableDistanceKm || opts.pkgHours * 10));
          } else if (typeof data.distanceKm === 'number' && data.distanceKm > 0) {
            setDistanceKm(String(data.distanceKm));
          }
        }
      } catch {
        // Admin can still type distance/fare manually
      } finally {
        setQuoting(false);
      }
    },
    [booking, pickupAddress, dropAddress, pickupDate, pickupTime, resolveCategory]
  );

  const recalcRouteAndFare = useCallback(
    async (opts: {
      tab: AdminTripTab;
      pkgHours: 4 | 8 | 12;
      pCoords: { lat: number; lng: number } | null;
      dCoords: { lat: number; lng: number } | null;
      stopsList: StopDraft[];
      retDate?: string;
    }) => {
      if (opts.tab === 'LOCAL') {
        setDistanceKm(String(opts.pkgHours * 10));
        await refreshLiveQuote(opts);
        return;
      }

      if (opts.pCoords && opts.dCoords) {
        setRecalculating(true);
        try {
          const resolvedWaypoints: Array<{ lat: number; lng: number }> = [];
          for (const s of opts.stopsList) {
            if (typeof s.lat === 'number' && typeof s.lng === 'number' && s.lat !== 0 && s.lng !== 0) {
              resolvedWaypoints.push({ lat: s.lat, lng: s.lng });
            } else if (s.label.trim()) {
              const geo = await geocodeOlaAddressAdmin(s.label.trim());
              if (geo) resolvedWaypoints.push(geo);
            }
          }
          const isRound = opts.tab === 'ROUND' || opts.tab === 'TOUR';
          const oneWayKm = await getOlaDirectionsDistanceAdmin(opts.pCoords, opts.dCoords, resolvedWaypoints);
          if (oneWayKm && oneWayKm > 0) {
            if (isRound) {
              const returnKm =
                resolvedWaypoints.length > 0
                  ? (await getOlaDirectionsDistanceAdmin(opts.dCoords, opts.pCoords)) ?? oneWayKm
                  : oneWayKm;
              setDistanceKm(String(Math.round((oneWayKm + returnKm) * 10) / 10));
            } else {
              setDistanceKm(String(Math.round(oneWayKm * 10) / 10));
            }
          }
        } finally {
          setRecalculating(false);
        }
      }

      await refreshLiveQuote(opts);
    },
    [refreshLiveQuote]
  );

  const handleSelectSuggestion = async (place: OlaPlaceResult) => {
    let lat = place.lat;
    let lng = place.lng;
    if (!lat || !lng) {
      const geo = await geocodeOlaAddressAdmin(place.sublabel || place.label);
      if (geo) {
        lat = geo.lat;
        lng = geo.lng;
      }
    }

    if (activeField === 'pickup') {
      const nextP = lat && lng ? { lat, lng } : null;
      setPickupAddress(place.label);
      setPickupCoords(nextP);
      setActiveField(null);
      setSuggestions([]);
      recalcRouteAndFare({ tab: uiTripTab, pkgHours: localRentalHours, pCoords: nextP, dCoords: dropCoords, stopsList: viaStops, retDate: returnDate });
    } else if (activeField === 'drop') {
      const nextD = lat && lng ? { lat, lng } : null;
      setDropAddress(place.label);
      setDropCoords(nextD);
      setActiveField(null);
      setSuggestions([]);
      recalcRouteAndFare({ tab: uiTripTab, pkgHours: localRentalHours, pCoords: pickupCoords, dCoords: nextD, stopsList: viaStops, retDate: returnDate });
    } else if (typeof activeField === 'number') {
      const nextStops = viaStops.map((s, idx) =>
        idx === activeField ? { label: place.label, lat, lng } : s
      );
      setViaStops(nextStops);
      setActiveField(null);
      setSuggestions([]);
      recalcRouteAndFare({ tab: uiTripTab, pkgHours: localRentalHours, pCoords: pickupCoords, dCoords: dropCoords, stopsList: nextStops, retDate: returnDate });
    }
  };

  const handleTabChange = (tab: AdminTripTab) => {
    setUiTripTab(tab);
    setTripType(mapTabToTripType(tab));
    recalcRouteAndFare({
      tab,
      pkgHours: localRentalHours,
      pCoords: pickupCoords,
      dCoords: dropCoords,
      stopsList: viaStops,
      retDate: returnDate,
    });
  };

  const handleLocalPackageChange = (hrs: 4 | 8 | 12) => {
    setLocalRentalHours(hrs);
    setDistanceKm(String(hrs * 10));
    refreshLiveQuote({
      tab: 'LOCAL',
      pkgHours: hrs,
      pCoords: pickupCoords,
      dCoords: dropCoords,
      stopsList: [],
    });
  };

  const handleSwapLocations = () => {
    const nextPickupAddr = dropAddress;
    const nextDropAddr = pickupAddress;
    const nextP = dropCoords;
    const nextD = pickupCoords;
    setPickupAddress(nextPickupAddr);
    setDropAddress(nextDropAddr);
    setPickupCoords(nextP);
    setDropCoords(nextD);
    if (nextP && nextD) {
      recalcRouteAndFare({ tab: uiTripTab, pkgHours: localRentalHours, pCoords: nextP, dCoords: nextD, stopsList: viaStops, retDate: returnDate });
    }
  };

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

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!booking) return;
    if (!pickupAddress.trim() || (uiTripTab !== 'LOCAL' && !dropAddress.trim())) {
      setErrorMsg(
        uiTripTab === 'LOCAL'
          ? 'Pickup address is required.'
          : 'Pickup and drop addresses are required.'
      );
      return;
    }
    setSaving(true);
    setErrorMsg('');

    try {
      const scheduledIso =
        pickupDate && pickupTime
          ? new Date(`${pickupDate}T${pickupTime}:00`).toISOString()
          : booking.scheduledAt;

      const effectiveDropAddress =
        uiTripTab === 'LOCAL'
          ? `Local Rental (${localRentalHours} Hours / ${localRentalHours * 10} km)`
          : dropAddress.trim();

      const res = await fetch(`/api/admin/bookings/${booking.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tripType,
          bookingMode: uiTripTab,
          packageHours: uiTripTab === 'LOCAL' ? localRentalHours : undefined,
          pickupAddress: pickupAddress.trim(),
          ...(pickupCoords ? { pickupLat: pickupCoords.lat, pickupLng: pickupCoords.lng } : {}),
          dropAddress: effectiveDropAddress,
          ...(uiTripTab === 'LOCAL'
            ? pickupCoords
              ? { dropLat: pickupCoords.lat, dropLng: pickupCoords.lng }
              : {}
            : dropCoords
            ? { dropLat: dropCoords.lat, dropLng: dropCoords.lng }
            : {}),
          viaStops: uiTripTab === 'LOCAL' ? [] : viaStops.filter((s) => s.label.trim().length > 0),
          scheduledAt: scheduledIso,
          returnDate: uiTripTab === 'ROUND' || uiTripTab === 'TOUR' ? returnDate : undefined,
          returnTime: uiTripTab === 'ROUND' || uiTripTab === 'TOUR' ? returnTime : undefined,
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
          distanceKm: parseFloat(distanceKm) || undefined,
          estimatedFare: parseFloat(estimatedFare) || undefined,
          driverPayeeAmount: driverPayeeAmount !== '' ? parseFloat(driverPayeeAmount) : undefined,
          notes,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to update trip');
      }
      onSuccess();
      onClose();
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to save changes');
    } finally {
      setSaving(false);
    }
  };

  if (!booking) return null;

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
      <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full border border-slate-200 overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between shrink-0">
          <div>
            <h2 className="text-base font-bold">Edit Trip — {booking.humanReadableRef}</h2>
            <p className="text-xs text-slate-300">
              Update trip type, route, schedule, distance, or fare
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-300 hover:text-white p-1.5 rounded-lg hover:bg-slate-800 transition cursor-pointer"
          >
            <IconX className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="p-5 overflow-y-auto space-y-4 text-xs text-slate-700">
          {errorMsg && (
            <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl font-semibold">
              {errorMsg}
            </div>
          )}

          {/* Trip Type Tabs (All 6 customer trip types) */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold text-slate-800 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
              <IconMapPin className="w-3.5 h-3.5 text-slate-500" />
              <span>Trip Route & Schedule</span>
            </span>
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
                  onClick={() => handleTabChange(t.id)}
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

          {/* Pickup & Drop */}
          <div className={uiTripTab === 'LOCAL' ? '' : 'grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr] gap-2 items-end'}>
            <div className="relative">
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Pickup Address / Landmark <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={pickupAddress}
                onFocus={() => setActiveField('pickup')}
                onChange={(e) => {
                  setPickupAddress(e.target.value);
                  setPickupCoords(null);
                  setActiveField('pickup');
                }}
                className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-medium focus:ring-2 focus:ring-amber-500 focus:outline-hidden"
              />
              {activeField === 'pickup' && (suggestions.length > 0 || searching) && (
                <div className="absolute left-0 right-0 top-full mt-1 bg-white border border-slate-200 rounded-xl shadow-2xl max-h-48 overflow-y-auto z-50 divide-y divide-slate-100">
                  {searching && suggestions.length === 0 && (
                    <div className="px-3 py-2 text-[11px] text-slate-400">Searching Ola Maps...</div>
                  )}
                  {suggestions.map((loc, idx) => (
                    <button
                      key={`edit-p-${idx}`}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        handleSelectSuggestion(loc);
                      }}
                      className="w-full text-left px-3 py-2 hover:bg-amber-50/60 transition flex items-center justify-between cursor-pointer"
                    >
                      <div className="min-w-0 pr-2">
                        <div className="font-semibold text-slate-800 text-xs truncate">{loc.label}</div>
                        {loc.sublabel && <div className="text-[10px] text-slate-400 truncate">{loc.sublabel}</div>}
                      </div>
                      <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full border shrink-0 bg-sky-50 text-sky-700 border-sky-200">
                        Ola Maps
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {uiTripTab !== 'LOCAL' && (
              <div className="flex justify-center sm:pb-0.5">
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

            {uiTripTab !== 'LOCAL' && (
              <div className="relative">
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Drop Address / City <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={dropAddress}
                  onFocus={() => setActiveField('drop')}
                  onChange={(e) => {
                    setDropAddress(e.target.value);
                    setDropCoords(null);
                    setActiveField('drop');
                  }}
                  className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-medium focus:ring-2 focus:ring-amber-500 focus:outline-hidden"
                />
                {activeField === 'drop' && (suggestions.length > 0 || searching) && (
                  <div className="absolute left-0 right-0 top-full mt-1 bg-white border border-slate-200 rounded-xl shadow-2xl max-h-48 overflow-y-auto z-50 divide-y divide-slate-100">
                    {searching && suggestions.length === 0 && (
                      <div className="px-3 py-2 text-[11px] text-slate-400">Searching Ola Maps...</div>
                    )}
                    {suggestions.map((loc, idx) => (
                      <button
                        key={`edit-d-${idx}`}
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          handleSelectSuggestion(loc);
                        }}
                        className="w-full text-left px-3 py-2 hover:bg-amber-50/60 transition flex items-center justify-between cursor-pointer"
                      >
                        <div className="min-w-0 pr-2">
                          <div className="font-semibold text-slate-800 text-xs truncate">{loc.label}</div>
                          {loc.sublabel && <div className="text-[10px] text-slate-400 truncate">{loc.sublabel}</div>}
                        </div>
                        <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full border shrink-0 bg-sky-50 text-sky-700 border-sky-200">
                          Ola Maps
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Local Rental Package Selector */}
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
                      onClick={() => handleLocalPackageChange(hrs)}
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

          {/* Intermediate Stops (hidden for Local Rental) */}
          {uiTripTab !== 'LOCAL' && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-slate-600">
                  Intermediate Stops ({viaStops.length})
                </span>
                <button
                  type="button"
                  disabled={viaStops.length > 0 && !viaStops[viaStops.length - 1]?.label?.trim()}
                  onClick={() => {
                    const idx = viaStops.length;
                    setViaStops((prev) => [...prev, { label: '' }]);
                    setActiveField(idx);
                    setSuggestions([]);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 disabled:opacity-45 text-amber-700 border border-amber-200 text-[11px] font-bold transition cursor-pointer"
                >
                  + Add Stop
                </button>
              </div>

              {viaStops.map((stop, sIdx) => (
                <div key={`edit-stop-${sIdx}`} className="relative">
                  <div className="flex items-center gap-2">
                    <span className="w-5 h-5 rounded-full bg-amber-100 text-amber-700 font-bold text-[10px] flex items-center justify-center shrink-0">
                      {sIdx + 1}
                    </span>
                    <input
                      type="text"
                      value={stop.label}
                      placeholder={`Stop ${sIdx + 1} city or address`}
                      onFocus={() => setActiveField(sIdx)}
                      onChange={(e) => {
                        const val = e.target.value;
                        setViaStops((prev) => prev.map((st, idx) => (idx === sIdx ? { label: val } : st)));
                        setActiveField(sIdx);
                      }}
                      className="flex-1 px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-medium focus:ring-2 focus:ring-amber-500 focus:outline-hidden"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const nextStops = viaStops.filter((_, i) => i !== sIdx);
                        setViaStops(nextStops);
                        setActiveField(null);
                        if (pickupCoords && dropCoords) {
                          recalcRouteAndFare({ tab: uiTripTab, pkgHours: localRentalHours, pCoords: pickupCoords, dCoords: dropCoords, stopsList: nextStops, retDate: returnDate });
                        }
                      }}
                      className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 transition cursor-pointer"
                      title="Remove stop"
                    >
                      <IconX className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {activeField === sIdx && (suggestions.length > 0 || searching) && (
                    <div className="absolute left-7 right-8 top-full mt-1 bg-white border border-slate-200 rounded-xl shadow-2xl max-h-44 overflow-y-auto z-50 divide-y divide-slate-100">
                      {searching && suggestions.length === 0 && (
                        <div className="px-3 py-2 text-[11px] text-slate-400">Searching Ola Maps...</div>
                      )}
                      {suggestions.map((loc, rIdx) => (
                        <button
                          key={`edit-stop-res-${sIdx}-${rIdx}`}
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            handleSelectSuggestion(loc);
                          }}
                          className="w-full text-left px-3 py-2 hover:bg-amber-50/60 transition flex items-center justify-between cursor-pointer"
                        >
                          <div className="min-w-0 pr-2">
                            <div className="font-semibold text-slate-800 text-xs truncate">{loc.label}</div>
                            {loc.sublabel && <div className="text-[10px] text-slate-400 truncate">{loc.sublabel}</div>}
                          </div>
                          <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full border shrink-0 bg-sky-50 text-sky-700 border-sky-200">
                            Ola Maps
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Corporate Daily Rides Schedule OR Standard Schedule */}
          {uiTripTab === 'CORPORATE' && corporateMode === 'DAILY' ? (
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold text-orange-600 flex items-center space-x-1.5">
                  <IconCalendar className="w-3.5 h-3.5" />
                  <span>Daily Rides Schedule</span>
                </span>
                <span className="px-2.5 py-0.5 rounded-full bg-slate-900 text-white text-[10px] font-bold">
                  {corporateTotalRides} {corporateTotalRides === 1 ? 'Ride' : 'Rides'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">From Date</label>
                  <input
                    type="date"
                    required
                    value={pickupDate}
                    onChange={(e) => {
                      setPickupDate(e.target.value);
                      if (corporateToDate && e.target.value > corporateToDate) setCorporateToDate(e.target.value);
                    }}
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-medium"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">To Date</label>
                  <input
                    type="date"
                    required
                    min={pickupDate}
                    value={corporateToDate}
                    onChange={(e) => setCorporateToDate(e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-medium"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                    Distance (KM) {recalculating ? '(...)' : ''}
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    value={distanceKm}
                    onChange={(e) => setDistanceKm(e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-medium"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                    Customer Fare (₹) {quoting ? '...' : ''}
                  </label>
                  <input
                    type="number"
                    step="1"
                    value={estimatedFare}
                    onChange={(e) => setEstimatedFare(e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-medium"
                  />
                </div>
              </div>

              {corporateDateRange.length > 0 && (
                <div className="border border-slate-200 rounded-xl p-2.5 space-y-2 bg-white">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-slate-800">
                      Included Dates ({corporateIncludedDates.length}) — tap date to exclude
                    </span>
                    <button
                      type="button"
                      onClick={handleToggleExcludeWeekends}
                      className="px-2 py-0.5 rounded-lg bg-slate-50 hover:bg-slate-100 border border-slate-300 text-[10px] font-bold text-slate-700 cursor-pointer"
                    >
                      {corporateDateRange.filter((d) => d.isWeekend).every((d) => corporateExcludedDates.includes(d.iso)) &&
                      corporateDateRange.some((d) => d.isWeekend)
                        ? 'Include Weekends'
                        : 'Exclude Weekends'}
                    </button>
                  </div>
                  <div className="grid grid-cols-4 sm:grid-cols-7 gap-1.5 max-h-32 overflow-y-auto">
                    {corporateDateRange.map((d) => {
                      const isExcluded = corporateExcludedDates.includes(d.iso);
                      return (
                        <button
                          key={d.iso}
                          type="button"
                          onClick={() => toggleCorporateExcludeDate(d.iso)}
                          className={`p-1.5 rounded-lg border text-center transition cursor-pointer ${
                            isExcluded ? 'bg-slate-100 border-slate-200 opacity-55' : 'bg-white border-slate-300'
                          }`}
                        >
                          <div className="text-[9px] font-bold text-slate-500">{d.dayName}</div>
                          <div className={`text-xs font-extrabold ${isExcluded ? 'line-through text-slate-400' : 'text-slate-900'}`}>
                            {d.dayNum} {d.monthShort}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="space-y-2 pt-1 border-t border-slate-200">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold text-slate-600 uppercase">
                    Daily Pickup Times ({allCorporatePickupTimes.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => setCorporateExtraTimes((prev) => [...prev, '18:00'])}
                    className="px-2 py-0.5 rounded-full bg-slate-900 text-white text-[10px] font-bold cursor-pointer"
                  >
                    + Add Pickup Time
                  </button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  <div className="flex items-center justify-between bg-white border border-slate-200 rounded-lg px-2.5 py-1.5">
                    <div>
                      <div className="text-[9px] font-bold text-slate-500">Primary Pickup</div>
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
                      key={`edit-daily-tm-${tIdx}`}
                      className="flex items-center justify-between bg-white border border-slate-200 rounded-lg px-2.5 py-1.5"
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
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1 flex items-center gap-1">
                    <IconCalendar className="w-3 h-3" />
                    <span>{uiTripTab === 'ROUND' || uiTripTab === 'TOUR' ? 'Departure Date' : 'Date'}</span>
                  </label>
                  <input
                    type="date"
                    value={pickupDate}
                    onChange={(e) => setPickupDate(e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-medium"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-[11px] font-semibold text-slate-600 flex items-center gap-1">
                      <IconClock className="w-3 h-3" />
                      <span>
                        {uiTripTab === 'ROUND' || uiTripTab === 'TOUR'
                          ? 'Departure Time'
                          : uiTripTab === 'CORPORATE'
                          ? 'Primary Time'
                          : 'Time'}
                      </span>
                    </label>
                    {uiTripTab === 'CORPORATE' && (
                      <button
                        type="button"
                        onClick={() => setCorporateExtraTimes((prev) => [...prev, '18:00'])}
                        className="px-1.5 py-0.5 rounded-full bg-slate-900 text-white text-[9px] font-bold cursor-pointer"
                      >
                        + Time
                      </button>
                    )}
                  </div>
                  <input
                    type="time"
                    value={pickupTime}
                    onChange={(e) => setPickupTime(e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-medium"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-[11px] font-semibold text-slate-600">
                      Distance (KM) {recalculating ? '(...)' : ''}
                    </label>
                    {uiTripTab === 'LOCAL' && (
                      <span className="text-[9px] font-bold text-emerald-700 bg-emerald-50 px-1.5 rounded border border-emerald-200">
                        {localRentalHours}h Pkg
                      </span>
                    )}
                  </div>
                  <input
                    type="number"
                    step="0.1"
                    value={distanceKm}
                    onChange={(e) => setDistanceKm(e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-medium"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Customer Fare (₹) {quoting ? '...' : ''}
                  </label>
                  <input
                    type="number"
                    step="1"
                    value={estimatedFare}
                    onChange={(e) => setEstimatedFare(e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-medium"
                  />
                </div>
              </div>

              {(uiTripTab === 'ROUND' || uiTripTab === 'TOUR') && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 border-t border-slate-100">
                  <div>
                    <label className="block text-[11px] font-semibold text-amber-700 mb-1">
                      Return Date <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="date"
                      required
                      min={pickupDate}
                      value={returnDate}
                      onChange={(e) => {
                        setReturnDate(e.target.value);
                        refreshLiveQuote({
                          tab: uiTripTab,
                          pkgHours: localRentalHours,
                          pCoords: pickupCoords,
                          dCoords: dropCoords,
                          stopsList: viaStops,
                          retDate: e.target.value,
                        });
                      }}
                      className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-medium"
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
                      className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-medium"
                    />
                  </div>
                </div>
              )}

              {uiTripTab === 'CORPORATE' && corporateExtraTimes.length > 0 && (
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5 space-y-2">
                  <span className="text-[10px] font-bold text-slate-600 uppercase">
                    Additional Pickup Times ({corporateExtraTimes.length + 1} Total Rides)
                  </span>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {corporateExtraTimes.map((tm, tIdx) => (
                      <div
                        key={`edit-once-tm-${tIdx}`}
                        className="flex items-center justify-between bg-white border border-slate-200 rounded-lg px-2.5 py-1.5"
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
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Driver Payee Amount (₹)
              </label>
              <input
                type="number"
                step="1"
                value={driverPayeeAmount}
                onChange={(e) => setDriverPayeeAmount(e.target.value)}
                placeholder="Optional"
                className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-medium"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Trip Notes
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Optional driver/customer notes"
                className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-medium"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 font-semibold hover:bg-slate-50 transition cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold transition cursor-pointer disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
