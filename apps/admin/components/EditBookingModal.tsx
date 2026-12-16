'use client';

import React, { useState, useEffect, useCallback } from 'react';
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

type AdminTripTab = 'ONEWAY' | 'ROUND' | 'LOCAL' | 'AIRPORT' | 'CORPORATE' | 'TOUR';

export function EditBookingModal({ booking, onClose, onSuccess }: EditBookingModalProps) {
  const [uiTripTab, setUiTripTab] = useState<AdminTripTab>('ONEWAY');
  const [tripType, setTripType] = useState<TripType>(TripType.ONEWAY);
  const [pickupAddress, setPickupAddress] = useState('');
  const [pickupCoords, setPickupCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [dropAddress, setDropAddress] = useState('');
  const [dropCoords, setDropCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [viaStops, setViaStops] = useState<StopDraft[]>([]);
  const [pickupDate, setPickupDate] = useState('');
  const [pickupTime, setPickupTime] = useState('09:00');
  const [distanceKm, setDistanceKm] = useState('');
  const [estimatedFare, setEstimatedFare] = useState('');
  const [driverPayeeAmount, setDriverPayeeAmount] = useState('');
  const [notes, setNotes] = useState('');

  const [activeField, setActiveField] = useState<'pickup' | 'drop' | number | null>(null);
  const [suggestions, setSuggestions] = useState<OlaPlaceResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [recalculating, setRecalculating] = useState(false);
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

    if (booking.scheduledAt) {
      const d = new Date(booking.scheduledAt);
      if (!isNaN(d.getTime())) {
        const yyyy = d.getFullYear();
        const mm = String(d.getMonth() + 1).padStart(2, '0');
        const dd = String(d.getDate()).padStart(2, '0');
        const hh = String(d.getHours()).padStart(2, '0');
        const min = String(d.getMinutes()).padStart(2, '0');
        setPickupDate(`${yyyy}-${mm}-${dd}`);
        setPickupTime(`${hh}:${min}`);
      }
    }

    setDistanceKm(booking.distanceKm != null ? String(booking.distanceKm) : '');
    setEstimatedFare(booking.estimatedFare != null ? String(booking.estimatedFare) : '');
    setDriverPayeeAmount(booking.driverPayeeAmount != null ? String(booking.driverPayeeAmount) : '');

    setNotes(payload.notes || '');
    setErrorMsg('');
    setActiveField(null);
    setSuggestions([]);
  }, [booking]);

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

  const recalcRouteDistance = useCallback(
    async (
      pCoords: { lat: number; lng: number } | null,
      dCoords: { lat: number; lng: number } | null,
      stopsList: StopDraft[]
    ) => {
      if (!pCoords || !dCoords) return;
      setRecalculating(true);
      try {
        const resolvedWaypoints: Array<{ lat: number; lng: number }> = [];
        for (const s of stopsList) {
          if (typeof s.lat === 'number' && typeof s.lng === 'number' && s.lat !== 0 && s.lng !== 0) {
            resolvedWaypoints.push({ lat: s.lat, lng: s.lng });
          } else if (s.label.trim()) {
            const geo = await geocodeOlaAddressAdmin(s.label.trim());
            if (geo) resolvedWaypoints.push(geo);
          }
        }
        const km = await getOlaDirectionsDistanceAdmin(pCoords, dCoords, resolvedWaypoints);
        if (km && km > 0) {
          setDistanceKm(String(km));
        }
      } finally {
        setRecalculating(false);
      }
    },
    []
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
      if (nextP && dropCoords) recalcRouteDistance(nextP, dropCoords, viaStops);
    } else if (activeField === 'drop') {
      const nextD = lat && lng ? { lat, lng } : null;
      setDropAddress(place.label);
      setDropCoords(nextD);
      setActiveField(null);
      setSuggestions([]);
      if (pickupCoords && nextD) recalcRouteDistance(pickupCoords, nextD, viaStops);
    } else if (typeof activeField === 'number') {
      const nextStops = viaStops.map((s, idx) =>
        idx === activeField ? { label: place.label, lat, lng } : s
      );
      setViaStops(nextStops);
      setActiveField(null);
      setSuggestions([]);
      if (pickupCoords && dropCoords) recalcRouteDistance(pickupCoords, dropCoords, nextStops);
    }
  };

  const handleTabChange = (tab: AdminTripTab) => {
    setUiTripTab(tab);
    const mappedType: TripType =
      tab === 'ROUND' || tab === 'TOUR'
        ? TripType.ROUND
        : tab === 'LOCAL'
        ? TripType.LOCAL
        : tab === 'AIRPORT'
        ? TripType.AIRPORT
        : TripType.ONEWAY;
    setTripType(mappedType);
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
          ? dropAddress.trim() || `Local Rental (${parseFloat(distanceKm) <= 40 ? 4 : parseFloat(distanceKm) <= 80 ? 8 : 12} Hours)`
          : dropAddress.trim();

      const res = await fetch(`/api/admin/bookings/${booking.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tripType,
          bookingMode: uiTripTab,
          pickupAddress: pickupAddress.trim(),
          ...(pickupCoords ? { pickupLat: pickupCoords.lat, pickupLng: pickupCoords.lng } : {}),
          dropAddress: effectiveDropAddress,
          ...(dropCoords ? { dropLat: dropCoords.lat, dropLng: dropCoords.lng } : {}),
          viaStops: viaStops.filter((s) => s.label.trim().length > 0),
          scheduledAt: scheduledIso,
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
              Update route, intermediate stops, schedule, distance, or fare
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

          {/* Trip Type */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold text-slate-800 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
              <IconMapPin className="w-3.5 h-3.5 text-slate-500" />
              <span>Trip Route</span>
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

          {/* Pickup & Drop */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="relative">
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Pickup Address <span className="text-rose-500">*</span>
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

            <div className="relative">
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Drop Address {uiTripTab !== 'LOCAL' ? <span className="text-rose-500">*</span> : <span className="text-slate-400">(Optional)</span>}
              </label>
              <input
                type="text"
                required={uiTripTab !== 'LOCAL'}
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
          </div>

          {/* Intermediate Stops */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-slate-600">
                Intermediate Stops ({viaStops.length})
              </span>
              <button
                type="button"
                onClick={() => {
                  const nextIdx = viaStops.length;
                  setViaStops((prev) => [...prev, { label: '' }]);
                  setActiveField(nextIdx);
                }}
                className="px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200 text-[11px] font-bold transition cursor-pointer"
              >
                + Add Stop
              </button>
            </div>

            {viaStops.map((stop, sIdx) => (
              <div key={`edit-stop-${sIdx}`} className="relative">
                <div className="flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-amber-500 text-white text-[10px] font-extrabold flex items-center justify-center shrink-0">
                    {sIdx + 1}
                  </span>
                  <input
                    type="text"
                    placeholder={`Stop ${sIdx + 1} address...`}
                    value={stop.label}
                    onFocus={() => setActiveField(sIdx)}
                    onChange={(e) => {
                      const val = e.target.value;
                      setActiveField(sIdx);
                      setViaStops((prev) =>
                        prev.map((item, i) => (i === sIdx ? { label: val } : item))
                      );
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
                        recalcRouteDistance(pickupCoords, dropCoords, nextStops);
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

          {/* Schedule & Pricing */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1 flex items-center gap-1">
                <IconCalendar className="w-3 h-3" />
                <span>Date</span>
              </label>
              <input
                type="date"
                value={pickupDate}
                onChange={(e) => setPickupDate(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-medium"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1 flex items-center gap-1">
                <IconClock className="w-3 h-3" />
                <span>Time</span>
              </label>
              <input
                type="time"
                value={pickupTime}
                onChange={(e) => setPickupTime(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-medium"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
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
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Customer Fare (₹)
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
