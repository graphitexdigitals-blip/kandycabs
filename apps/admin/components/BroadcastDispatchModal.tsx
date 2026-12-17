'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { parseIntermediateStops, getBookingMetadata } from '@/lib/bookingHelpers';
import { calculateGeoDistanceKm } from '@/lib/locations';
import { geocodeOlaAddressAdmin } from '@/lib/olaMaps';
import { IconMapPin } from '@/components/Icons';
import { resolveImageUrl, handleAdminImageError } from '@/lib/resolveImageUrl';

interface DriverOption {
  id: string;
  onlineStatus: boolean;
  profilePhotoUrl?: string | null;
  verificationStatus?: string;
  licenseNumber?: string | null;
  licenseDocUrl?: string | null;
  rcDocUrl?: string | null;
  insuranceDocUrl?: string | null;
  panDocUrl?: string | null;
  aadhaarDocUrl?: string | null;
  user: { fullName: string; phone: string };
  vehicles: { category: string; plateNumber: string }[];
  currentLat?: number | null;
  currentLng?: number | null;
  lastPingAt?: string | null;
  assignedBookings?: any[];
  languages?: string[];
}

interface BroadcastDispatchModalProps {
  bookingId: string;
  bookingRef: string;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

export function BroadcastDispatchModal({
  bookingId,
  bookingRef,
  isOpen,
  onClose,
  onSuccess,
}: BroadcastDispatchModalProps) {
  const [onlineDrivers, setOnlineDrivers] = useState<DriverOption[]>([]);
  const [bookingData, setBookingData] = useState<any | null>(null);
  const [selectedDriverIds, setSelectedDriverIds] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ONLINE' | 'OFFLINE'>('ALL');
  const [radiusFilterKm, setRadiusFilterKm] = useState<number | null>(null);
  const [resolvedPickupCoords, setResolvedPickupCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [kycWarningDrivers, setKycWarningDrivers] = useState<DriverOption[] | null>(null);
  const [reassignReason, setReassignReason] = useState('Driver accepted but unable to continue the trip');

  useEffect(() => {
    if (isOpen) {
      setLoading(true);
      setError('');
      setSelectedDriverIds([]);
      setSearchQuery('');
      setStatusFilter('ALL');
      setRadiusFilterKm(null);
      setResolvedPickupCoords(null);
      setKycWarningDrivers(null);
      setBookingData(null);

      fetch(`/api/admin/bookings/${bookingId}`)
        .then((res) => res.json())
        .then((data) => {
          if (data?.booking) setBookingData(data.booking);
        })
        .catch(() => {});

      fetch('/api/admin/drivers/online')
        .then((res) => res.json())
        .then((data) => {
          if (data.success && Array.isArray(data.drivers)) {
            setOnlineDrivers(data.drivers);
          }
        })
        .catch(() => {
          setError('Failed to fetch drivers');
        })
        .finally(() => setLoading(false));
    }
  }, [isOpen, bookingId]);

  // Check if driver KYC is incomplete (unapproved status or missing key documents)
  const isDriverKycIncomplete = (driver: DriverOption) => {
    // 1. If verification status is explicitly not APPROVED
    if (!driver.verificationStatus || driver.verificationStatus !== 'APPROVED') {
      return true;
    }
    // 2. If any of the mandatory KYC documents are missing / empty / placeholder
    const isDocEmpty = (url?: string | null) => !url || url.trim() === '' || url.includes('placehold.co');
    if (
      isDocEmpty(driver.profilePhotoUrl) ||
      isDocEmpty(driver.licenseDocUrl) ||
      isDocEmpty(driver.rcDocUrl) ||
      isDocEmpty(driver.insuranceDocUrl) ||
      !driver.licenseNumber ||
      driver.licenseNumber.trim() === ''
    ) {
      return true;
    }
    // 3. If vehicle is missing or vehicle plate is missing
    if (!driver.vehicles || driver.vehicles.length === 0 || !driver.vehicles[0]?.plateNumber) {
      return true;
    }
    return false;
  };

  // Resolve pickup coordinates from bookingData (or geocode pickupAddress once as fallback)
  useEffect(() => {
    if (!bookingData) {
      setResolvedPickupCoords(null);
      return;
    }
    if (
      typeof bookingData.pickupLat === 'number' &&
      typeof bookingData.pickupLng === 'number' &&
      bookingData.pickupLat !== 0 &&
      bookingData.pickupLng !== 0
    ) {
      setResolvedPickupCoords({ lat: bookingData.pickupLat, lng: bookingData.pickupLng });
      return;
    }
    if (!bookingData.pickupAddress) {
      setResolvedPickupCoords(null);
      return;
    }
    let cancelled = false;
    geocodeOlaAddressAdmin(bookingData.pickupAddress)
      .then((geo) => {
        if (!cancelled && geo && typeof geo.lat === 'number' && typeof geo.lng === 'number') {
          setResolvedPickupCoords({ lat: geo.lat, lng: geo.lng });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [bookingData]);

  // Lightweight client-side Haversine distance from booking pickup to each active driver
  // Matches /live-map freshness: always include On-Trip/En-Route drivers; require fresh GPS ping (<= 5 min) for idle online drivers
  const driverDistanceMap = useMemo(() => {
    const map = new Map<string, number>();
    if (!resolvedPickupCoords) return map;
    const LIVE_GPS_STALE_MS = 5 * 60 * 1000;
    const now = Date.now();
    for (const d of onlineDrivers) {
      const hasLiveTrip = (d.assignedBookings || []).some(
        (b: any) =>
          b.status === 'TRIP_STARTED' ||
          b.status === 'IN_PROGRESS' ||
          b.status === 'DRIVER_EN_ROUTE'
      );
      if (!d.onlineStatus && !hasLiveTrip) continue;
      if (!hasLiveTrip) {
        const pingMs = d.lastPingAt ? new Date(d.lastPingAt).getTime() : NaN;
        if (!Number.isFinite(pingMs) || now - pingMs > LIVE_GPS_STALE_MS) continue;
      }
      if (
        typeof d.currentLat === 'number' &&
        typeof d.currentLng === 'number' &&
        d.currentLat !== 0 &&
        d.currentLng !== 0
      ) {
        const dist = calculateGeoDistanceKm(
          resolvedPickupCoords.lat,
          resolvedPickupCoords.lng,
          d.currentLat,
          d.currentLng
        );
        map.set(d.id, Math.round(dist * 10) / 10);
      }
    }
    return map;
  }, [onlineDrivers, resolvedPickupCoords]);

  // Drivers matching status + search (before radius filter) so radius pill counts stay accurate
  const baseFilteredDrivers = useMemo(() => {
    return onlineDrivers.filter((driver) => {
      // Status filter
      if (statusFilter === 'ONLINE' && !driver.onlineStatus) return false;
      if (statusFilter === 'OFFLINE' && driver.onlineStatus) return false;

      // Search query matching
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase().trim();
      const nameMatch = driver.user.fullName?.toLowerCase().includes(q);
      const phoneMatch = driver.user.phone?.toLowerCase().includes(q);
      const plateMatch = driver.vehicles?.some((v) => v.plateNumber?.toLowerCase().includes(q));
      const catMatch = driver.vehicles?.some((v) => v.category?.toLowerCase().includes(q));
      return nameMatch || phoneMatch || plateMatch || catMatch;
    });
  }, [onlineDrivers, statusFilter, searchQuery]);

  const radiusCounts = useMemo(() => {
    const counts = { r5: 0, r10: 0, r25: 0, r50: 0 };
    for (const d of baseFilteredDrivers) {
      const dist = driverDistanceMap.get(d.id);
      if (dist === undefined) continue;
      if (dist <= 5) counts.r5 += 1;
      if (dist <= 10) counts.r10 += 1;
      if (dist <= 25) counts.r25 += 1;
      if (dist <= 50) counts.r50 += 1;
    }
    return counts;
  }, [baseFilteredDrivers, driverDistanceMap]);

  // Filtered drivers based on search, status, and nearby radius — sorted nearest-first
  const filteredDrivers = useMemo(() => {
    const list =
      radiusFilterKm === null
        ? [...baseFilteredDrivers]
        : baseFilteredDrivers.filter((d) => {
            const dist = driverDistanceMap.get(d.id);
            return dist !== undefined && dist <= radiusFilterKm;
          });

    return list.sort((a, b) => {
      const da = driverDistanceMap.get(a.id);
      const db = driverDistanceMap.get(b.id);
      if (da !== undefined && db !== undefined) return da - db;
      if (da !== undefined) return -1;
      if (db !== undefined) return 1;
      return Number(b.onlineStatus) - Number(a.onlineStatus);
    });
  }, [baseFilteredDrivers, radiusFilterKm, driverDistanceMap]);

  if (!isOpen) return null;

  const isDriverAssignedToThisTrip = (driverId: string) => {
    if (!driverId) return false;
    if (bookingData?.assignedDriverId === driverId) return true;
    if (bookingData?.assignedDriver?.id === driverId) return true;
    const driver = onlineDrivers.find((d) => d.id === driverId);
    if (driver?.assignedBookings?.some((b: any) => b.id === bookingId)) return true;
    return false;
  };

  const isDriverAlreadyDispatched = (driverId: string) => {
    if (!driverId) return false;
    return Boolean(
      bookingData?.dispatches?.some(
        (d: any) => d.driverId === driverId && (d.status === 'PENDING' || d.status === 'ACCEPTED')
      )
    );
  };

  const toggleDriver = (id: string) => {
    if (isDriverAssignedToThisTrip(id)) {
      setError('Already same trip is assigned to same driver');
      return;
    }
    if (isDriverAlreadyDispatched(id)) {
      setError('Trip has already been dispatched to this driver and is awaiting their response.');
      return;
    }
    setError('');
    setSelectedDriverIds((prev) =>
      prev.includes(id) ? prev.filter((d) => d !== id) : [...prev, id]
    );
  };

  const selectAllFiltered = () => {
    const validFilteredIds = filteredDrivers
      .filter((d) => !isDriverAssignedToThisTrip(d.id) && !isDriverAlreadyDispatched(d.id))
      .map((d) => d.id);
    const allFilteredSelected =
      validFilteredIds.length > 0 &&
      validFilteredIds.every((id) => selectedDriverIds.includes(id));

    if (allFilteredSelected) {
      setSelectedDriverIds((prev) => prev.filter((id) => !validFilteredIds.includes(id)));
    } else {
      setSelectedDriverIds((prev) => Array.from(new Set([...prev, ...validFilteredIds])));
    }
  };

  const handleInitialDispatch = () => {
    if (selectedDriverIds.length === 0) {
      setError('Please select at least one driver');
      return;
    }

    const sameDriverId = selectedDriverIds.find((id) => isDriverAssignedToThisTrip(id));
    if (sameDriverId) {
      setError('Already same trip is assigned to same driver');
      return;
    }

    // Identify selected drivers with incomplete KYC
    const incompleteDrivers = selectedDriverIds
      .map((id) => onlineDrivers.find((d) => d.id === id))
      .filter((d): d is DriverOption => !!d && isDriverKycIncomplete(d));

    if (incompleteDrivers.length > 0) {
      setKycWarningDrivers(incompleteDrivers);
      return;
    }

    executeDispatch();
  };

  const executeDispatch = async () => {
    setSubmitting(true);
    setError('');

    try {
      const res = await fetch(`/api/admin/bookings/${bookingId}/dispatch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          driverIds: selectedDriverIds,
          reassignReason: reassignReason.trim() || 'Driver accepted but unable to continue the trip',
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to dispatch booking');
      }

      setKycWarningDrivers(null);
      onSuccess();
      onClose();
    } catch (err: any) {
      setError(err.message || 'Dispatch failed');
    } finally {
      setSubmitting(false);
    }
  };

  const onlineCount = onlineDrivers.filter((d) => d.onlineStatus).length;
  const offlineCount = onlineDrivers.length - onlineCount;
  const selectableFilteredDrivers = filteredDrivers.filter(
    (d) => !isDriverAssignedToThisTrip(d.id) && !isDriverAlreadyDispatched(d.id)
  );
  const isAllFilteredSelected =
    selectableFilteredDrivers.length > 0 &&
    selectableFilteredDrivers.every((d) => selectedDriverIds.includes(d.id));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
      <div className="relative w-full max-w-xl rounded-2xl bg-white p-6 shadow-2xl animate-fade-in flex flex-col max-h-[90vh] overflow-hidden">
        {/* KYC Warning Confirmation Overlay */}
        {kycWarningDrivers && (
          <div className="absolute inset-0 z-30 flex items-center justify-center bg-slate-900/60 p-5 backdrop-blur-xs animate-fade-in">
            <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl border border-amber-300 animate-scale-up">
              <div className="flex items-center gap-3 mb-3.5">
                <div className="w-10 h-10 rounded-full bg-amber-100 flex items-center justify-center text-amber-600 flex-shrink-0">
                  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                  </svg>
                </div>
                <div>
                  <h4 className="text-sm font-bold text-slate-900">KYC Verification Incomplete</h4>
                  <p className="text-[11px] text-slate-500">Dispatch Verification Alert</p>
                </div>
              </div>

              <div className="my-3 rounded-xl bg-amber-50/90 border border-amber-200 p-4">
                <p className="text-xs text-amber-950 font-medium leading-relaxed">
                  {kycWarningDrivers.length === 1 ? (
                    <>
                      <span className="font-bold text-amber-950 text-sm">
                        {kycWarningDrivers[0].user.fullName}
                      </span>{' '}
                      KYC is not complete. Would you like to broadcast dispatch?
                    </>
                  ) : (
                    <>
                      <span className="font-bold text-amber-950">
                        {kycWarningDrivers.map((d) => d.user.fullName).join(', ')}
                      </span>{' '}
                      KYC is not complete. Would you like to broadcast dispatch?
                    </>
                  )}
                </p>

                <div className="mt-3 pt-2.5 border-t border-amber-200/80 space-y-1.5 max-h-32 overflow-y-auto">
                  {kycWarningDrivers.map((d) => (
                    <div key={d.id} className="flex items-center justify-between text-xs text-amber-900">
                      <span className="font-semibold truncate mr-2">• {d.user.fullName} ({d.user.phone})</span>
                      <span className="bg-amber-200 text-amber-900 text-[10px] px-1.5 py-0.5 rounded font-bold flex-shrink-0">
                        {d.verificationStatus === 'PENDING' ? 'Pending Review' : 'KYC Incomplete'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex justify-end gap-2.5 mt-5 pt-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setKycWarningDrivers(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-800 rounded-xl hover:bg-slate-100 transition"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={executeDispatch}
                  className="px-5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold transition shadow-md shadow-amber-600/20 flex items-center gap-1.5"
                >
                  {submitting ? 'Broadcasting...' : 'Yes, Broadcast Dispatch'}
                </button>
              </div>
            </div>
          </div>
        )}
        {/* Modal Header */}
        <div className="pb-4 border-b border-slate-100">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                {bookingData?.assignedDriver ? 'Re-dispatch Ride (Reassign Driver)' : 'Broadcast Ride Dispatch'}
              </h3>
              <p className="text-xs text-slate-500">
                Booking Ref: <span className="font-semibold text-slate-800">{bookingRef}</span>
              </p>
            </div>
            <button
              onClick={onClose}
              className="text-slate-400 hover:text-slate-600 text-lg font-semibold w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center transition"
            >
              ✕
            </button>
          </div>

          {/* Route Summary with Multi-Drop support */}
          {bookingData && (
            <div className="mt-3 p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs space-y-1.5">
              <div className="flex items-center justify-between flex-wrap gap-1">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wide">
                  Trip Route ({bookingData.tripType || 'ONEWAY'})
                </span>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {getBookingMetadata(bookingData).hasCarrier && (
                    <span className="text-[10px] text-emerald-900 font-extrabold bg-emerald-100 border border-emerald-300 px-2 py-0.5 rounded-md flex items-center gap-1">
                      <span>Roof Carrier Requested</span>
                    </span>
                  )}
                  {getBookingMetadata(bookingData).hasPet && (
                    <span className="text-[10px] text-amber-900 font-extrabold bg-amber-100 border border-amber-300 px-2 py-0.5 rounded-md flex items-center gap-1">
                      <span>Pet Friendly (+₹{getBookingMetadata(bookingData).petFee || 500})</span>
                    </span>
                  )}
                  {getBookingMetadata(bookingData).isSeniorCitizen && (
                    <span className="text-[10px] text-orange-900 font-extrabold bg-orange-100 border border-orange-300 px-2 py-0.5 rounded-md flex items-center gap-1">
                      <span>Senior Citizen</span>
                    </span>
                  )}
                  {getBookingMetadata(bookingData).isBabyOnBoard && (
                    <span className="text-[10px] text-pink-900 font-extrabold bg-pink-100 border border-pink-300 px-2 py-0.5 rounded-md flex items-center gap-1">
                      <span>Baby on Board</span>
                    </span>
                  )}
                  {getBookingMetadata(bookingData).isPregnancyFriendly && (
                    <span className="text-[10px] text-purple-900 font-extrabold bg-purple-100 border border-purple-300 px-2 py-0.5 rounded-md flex items-center gap-1">
                      <span>Pregnancy Friendly</span>
                    </span>
                  )}
                  {getBookingMetadata(bookingData).isAccessibilityAssistance && (
                    <span className="text-[10px] text-blue-900 font-extrabold bg-blue-100 border border-blue-300 px-2 py-0.5 rounded-md flex items-center gap-1">
                      <span>Accessibility Assistance</span>
                    </span>
                  )}
                  {getBookingMetadata(bookingData).needReturnJourney && (
                    <span className="text-[10px] text-indigo-900 font-extrabold bg-indigo-100 border border-indigo-300 px-2 py-0.5 rounded-md flex items-center gap-1">
                      <span>Return Journey Later</span>
                    </span>
                  )}
                  {getBookingMetadata(bookingData).needAirportDrop && (
                    <span className="text-[10px] text-sky-900 font-extrabold bg-sky-100 border border-sky-300 px-2 py-0.5 rounded-md flex items-center gap-1">
                      <span>Airport Drop</span>
                    </span>
                  )}
                  {getBookingMetadata(bookingData).needAirportPickup && (
                    <span className="text-[10px] text-teal-900 font-extrabold bg-teal-100 border border-teal-300 px-2 py-0.5 rounded-md flex items-center gap-1">
                      <span>Airport Pickup</span>
                    </span>
                  )}
                  <span className="text-[10px] text-indigo-700 font-bold bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-md">
                    ~{bookingData.distanceKm} km
                  </span>
                </div>
              </div>

              <div className="text-slate-800 font-medium space-y-1">
                <div className="flex items-center gap-1.5 truncate">
                  <IconMapPin className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span className="truncate">{bookingData.pickupAddress}</span>
                </div>

                {/* Intermediate Stops */}
                {parseIntermediateStops(bookingData).length > 0 && (
                  <div className="pl-3.5 border-l-2 border-amber-300 ml-1.5 space-y-0.5 py-0.5">
                    {parseIntermediateStops(bookingData).map((stop, i) => (
                      <div key={i} className="flex items-center gap-1.5 text-amber-950 text-[11px]">
                        <span className="text-[9px] px-1.5 py-0.2 bg-amber-100 text-amber-900 border border-amber-300 rounded font-extrabold shrink-0">
                          Stop {i + 1}
                        </span>
                        <span className="truncate font-semibold">{stop}</span>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex items-center gap-1.5 truncate text-slate-600">
                  <IconMapPin className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                  <span className="truncate">{bookingData.dropAddress}</span>
                </div>
              </div>
            </div>
          )}
        </div>

        {error && (
          <div className="my-3 rounded-xl bg-rose-50 border-2 border-rose-300 p-3 text-xs text-rose-800 font-bold flex items-center justify-between gap-2 shadow-xs">
            <div className="flex items-center gap-2">
              <span className="text-amber-600 font-bold text-xs">!</span>
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={() => setError('')}
              className="text-rose-500 hover:text-rose-700 font-bold text-sm px-1"
            >
              ✕
            </button>
          </div>
        )}

        {/* Search Input & Status Filter Controls */}
        <div className="py-3 space-y-2.5">
          {/* Live Search Box */}
          <div className="relative">
            <span className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
              </svg>
            </span>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search driver by name, phone, plate, or vehicle..."
              className="w-full pl-9 pr-8 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 text-slate-800 placeholder-slate-400"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-600 text-xs font-bold"
              >
                ✕
              </button>
            )}
          </div>

          {/* Filter Pills & Select All Row */}
          <div className="flex items-center justify-between text-xs">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setStatusFilter('ALL')}
                className={`px-2.5 py-1 rounded-lg font-semibold text-[11px] transition ${
                  statusFilter === 'ALL'
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                All ({onlineDrivers.length})
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('ONLINE')}
                className={`px-2.5 py-1 rounded-lg font-semibold text-[11px] transition ${
                  statusFilter === 'ONLINE'
                    ? 'bg-emerald-600 text-white'
                    : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                }`}
              >
                ● Online ({onlineCount})
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('OFFLINE')}
                className={`px-2.5 py-1 rounded-lg font-semibold text-[11px] transition ${
                  statusFilter === 'OFFLINE'
                    ? 'bg-slate-700 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                ○ Offline ({offlineCount})
              </button>
            </div>

            <button
              type="button"
              onClick={selectAllFiltered}
              disabled={filteredDrivers.length === 0}
              className="text-xs text-indigo-600 font-semibold hover:text-indigo-800 disabled:opacity-40"
            >
              {isAllFilteredSelected ? 'Deselect All' : 'Select All'}
            </button>
          </div>

          {/* Nearby Radius Filter Row */}
          {resolvedPickupCoords && (
            <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
              <span className="text-[11px] font-bold text-slate-500 flex items-center gap-1 mr-0.5">
                <IconMapPin className="w-3.5 h-3.5 text-emerald-600" />
                Nearby:
              </span>
              {[
                { label: 'Any', value: null, count: null },
                { label: '≤ 5 km', value: 5, count: radiusCounts.r5 },
                { label: '≤ 10 km', value: 10, count: radiusCounts.r10 },
                { label: '≤ 25 km', value: 25, count: radiusCounts.r25 },
                { label: '≤ 50 km', value: 50, count: radiusCounts.r50 },
              ].map((opt) => {
                const active = radiusFilterKm === opt.value;
                return (
                  <button
                    key={opt.label}
                    type="button"
                    onClick={() => setRadiusFilterKm(opt.value)}
                    className={`px-2 py-0.5 rounded-lg font-semibold text-[11px] border transition ${
                      active
                        ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                        : 'bg-white text-slate-600 border-slate-200 hover:border-emerald-300 hover:text-emerald-700'
                    }`}
                  >
                    {opt.label}
                    {opt.count !== null ? ` (${opt.count})` : ''}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Drivers List */}
        <div className="flex-1 overflow-y-auto space-y-2 pr-1 min-h-[160px] max-h-80">
          {loading ? (
            <div className="py-12 text-center text-xs text-slate-500">
              <div className="w-5 h-5 border-2 border-slate-300 border-t-indigo-600 rounded-full animate-spin mx-auto mb-1.5" />
              <div>Loading registered drivers...</div>
            </div>
          ) : filteredDrivers.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500">
              {radiusFilterKm !== null
                ? `No drivers found within ${radiusFilterKm} km of pickup.`
                : searchQuery
                ? 'No drivers matching search query.'
                : 'No drivers found.'}
            </div>
          ) : (
            filteredDrivers.map((driver) => {
              const isSelected = selectedDriverIds.includes(driver.id);
              const vehicle = driver.vehicles[0];
              const distanceKm = driverDistanceMap.get(driver.id);

              const targetScheduledAt = bookingData?.scheduledAt;
              const isSameCalendarDay = (d1?: string | Date | null, d2?: string | Date | null) => {
                if (!d1 || !d2) return false;
                const a = new Date(d1);
                const b = new Date(d2);
                if (isNaN(a.getTime()) || isNaN(b.getTime())) return false;
                return (
                  a.getFullYear() === b.getFullYear() &&
                  a.getMonth() === b.getMonth() &&
                  a.getDate() === b.getDate()
                );
              };

              const activeBookingsOnDate = (driver.assignedBookings || []).filter((b: any) => {
                const isLiveTrip = b.status === 'TRIP_STARTED' || b.status === 'IN_PROGRESS';
                if (isLiveTrip) return true;
                if (!targetScheduledAt) {
                  return (
                    b.status === 'DRIVER_ACCEPTED' ||
                    b.status === 'DRIVER_EN_ROUTE' ||
                    b.status === 'ASSIGNED'
                  );
                }
                return (
                  (b.status === 'DRIVER_ACCEPTED' ||
                    b.status === 'DRIVER_EN_ROUTE' ||
                    b.status === 'ASSIGNED') &&
                  isSameCalendarDay(b.scheduledAt, targetScheduledAt)
                );
              });

              const isThisTripDriver = isDriverAssignedToThisTrip(driver.id);
              const isAlreadyDispatched = isDriverAlreadyDispatched(driver.id);
              const isOnTrip = !isThisTripDriver && !isAlreadyDispatched && activeBookingsOnDate.some(
                (b: any) => b.status === 'TRIP_STARTED' || b.status === 'IN_PROGRESS'
              );
              const isAssigned = !isThisTripDriver && !isAlreadyDispatched && !isOnTrip && activeBookingsOnDate.length > 0;

              return (
                <div
                  key={driver.id}
                  onClick={() => toggleDriver(driver.id)}
                  className={`flex items-center justify-between p-3 rounded-xl border transition ${
                    isThisTripDriver
                      ? 'border-rose-300 bg-rose-50/50 cursor-not-allowed opacity-90'
                      : isAlreadyDispatched
                      ? 'border-blue-200 bg-blue-50/40 cursor-not-allowed opacity-90'
                      : isSelected
                      ? 'border-indigo-500 bg-indigo-50/50 shadow-xs cursor-pointer'
                      : 'border-slate-200 hover:border-slate-300 bg-white cursor-pointer'
                  }`}
                >
                  <div className="flex items-center space-x-3 min-w-0">
                    {isAlreadyDispatched ? (
                      <div
                        className="w-4 h-4 flex items-center justify-center shrink-0"
                        title="Trip already dispatched to this driver"
                      >
                        <span className="w-2.5 h-2.5 rounded-full bg-blue-600 ring-4 ring-blue-100" />
                      </div>
                    ) : (
                      <input
                        type="checkbox"
                        checked={isSelected}
                        disabled={isThisTripDriver}
                        onChange={() => toggleDriver(driver.id)}
                        className="rounded text-indigo-600 focus:ring-indigo-500 h-4 w-4 disabled:opacity-40 cursor-pointer"
                      />
                    )}
                    <div className="w-9 h-9 rounded-full bg-slate-100 border border-slate-200 flex-shrink-0 overflow-hidden flex items-center justify-center">
                      {driver.profilePhotoUrl ? (
                        <img
                          src={resolveImageUrl(driver.profilePhotoUrl)}
                          alt={driver.user.fullName}
                          className="w-full h-full object-cover"
                          onError={(e) => handleAdminImageError(e, driver.profilePhotoUrl)}
                        />
                      ) : (
                        <svg className="w-5 h-5 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                        </svg>
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center flex-wrap gap-1.5">
                        <span className="text-sm font-bold text-slate-900 truncate">
                          {driver.user.fullName}
                        </span>
                        {isThisTripDriver ? (
                          <span className="text-[10px] bg-rose-100 text-rose-800 border border-rose-300 px-1.5 py-0.5 rounded font-bold">
                            Assigned to this trip
                          </span>
                        ) : isAlreadyDispatched ? (
                          <span className="text-[10px] bg-blue-100 text-blue-900 border border-blue-300 px-1.5 py-0.5 rounded font-black flex items-center gap-1">
                            <span className="w-1.5 h-1.5 rounded-full bg-blue-600 animate-pulse" />
                            <span>Already Dispatched</span>
                          </span>
                        ) : isOnTrip ? (
                          <span className="text-[10px] bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded font-bold">
                            On Trip
                          </span>
                        ) : isAssigned ? (
                          <span className="text-[10px] bg-sky-100 text-sky-800 px-1.5 py-0.5 rounded font-bold">
                            Assigned
                          </span>
                        ) : driver.onlineStatus ? (
                          <span className="text-[10px] bg-emerald-100 text-emerald-800 px-1.5 py-0.5 rounded font-bold">
                            ● Online
                          </span>
                        ) : (
                          <span className="text-[10px] bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded font-medium">
                            ○ Offline
                          </span>
                        )}
                        {isDriverKycIncomplete(driver) && (
                          <span className="text-[10px] bg-amber-50 text-amber-700 border border-amber-200 px-1.5 py-0.5 rounded font-semibold">
                            {driver.verificationStatus === 'PENDING' ? 'Pending Review' : 'KYC Incomplete'}
                          </span>
                        )}
                        {distanceKm !== undefined && (
                          <span
                            className={`text-[10px] px-1.5 py-0.5 rounded font-bold border inline-flex items-center gap-0.5 shrink-0 ${
                              distanceKm <= 5
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : distanceKm <= 15
                                ? 'bg-sky-50 text-sky-700 border-sky-200'
                                : 'bg-slate-100 text-slate-600 border-slate-200'
                            }`}
                          >
                            <IconMapPin className="w-2.5 h-2.5" />
                            {distanceKm} km
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 truncate">
                        {driver.user.phone} •{' '}
                        {vehicle
                          ? `${vehicle.category} (${vehicle.plateNumber || 'No Plate'})`
                          : 'No Vehicle Assigned'}
                      </p>
                      {Array.isArray(driver.languages) && driver.languages.length > 0 && (
                        <div className="flex items-center gap-1 flex-wrap mt-1">
                          <span className="text-[10px] text-slate-400 font-semibold">🗣️</span>
                          {driver.languages.map((l) => (
                            <span key={l} className="px-1.5 py-0.2 bg-blue-50 text-blue-700 border border-blue-200/80 rounded text-[9px] font-bold">
                              {l}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Modal Footer */}
        <div className="flex justify-between items-center pt-4 border-t border-slate-100 mt-2">
          <div className="text-xs text-slate-500">
            Selected: <span className="font-bold text-slate-800">{selectedDriverIds.length}</span> / {onlineDrivers.length}
          </div>
          <div className="flex space-x-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-800"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={submitting || selectedDriverIds.length === 0}
              onClick={handleInitialDispatch}
              className="px-5 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700 transition disabled:opacity-50 shadow-md shadow-indigo-500/20"
            >
              {submitting
                ? 'Broadcasting...'
                : bookingData?.assignedDriver
                ? `Re-dispatch to ${selectedDriverIds.length} Driver(s)`
                : `Broadcast to ${selectedDriverIds.length} Driver(s)`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
