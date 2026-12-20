'use client';

import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { BookingStatus, getSupabaseClient } from '@kandy-cabs/shared';
import { BroadcastDispatchModal } from '@/components/BroadcastDispatchModal';
import { OtpOverrideModal } from '@/components/OtpOverrideModal';
import { BookingDetailDrawer } from '@/components/BookingDetailDrawer';
import { CreateBookingModal } from '@/components/CreateBookingModal';
import { EditBookingModal } from '@/components/EditBookingModal';
import { AdminNavbar } from '@/components/AdminNavbar';
import { adminWsClient } from '@/lib/wsClient';
import { parseIntermediateStops, getBookingMetadata, getTripVerificationPhotos, getPhotoGpsLocations, getTripTimingMilestones, isBookingMissed, getDriverCompletionSummary } from '@/lib/bookingHelpers';
import { useResolvedPhotoAddresses, getResolvedPhotoAddress } from '@/lib/useResolvedPhotoLocations';
import { resolveImageUrl, handleAdminImageError } from '@/lib/resolveImageUrl';
import {
  IconMap,
  IconSearch,
  IconPinPickup,
  IconPinDropoff,
  IconCheck,
  IconCross,
  IconCash,
  IconPayments,
  IconPaw,
  IconPackage,
  IconPlane,
  IconBuilding,
  IconMail,
  IconPhone,
  IconRadio,
  IconImage,
  IconAlert,
  IconKey,
  IconUsers,
  IconBookings,
  IconCar,
  IconCheckCircle,
  IconSteeringWheel,
  IconUser,
  IconUserSolid,
  IconCalendar,
  IconChevronDown,
  IconX,
  IconClock,
  IconMapPin,
} from '@/components/Icons';

export const dynamic = 'force-dynamic';

const STATUS_FILTERS = [
  'ALL',
  BookingStatus.PENDING_ADMIN,
  BookingStatus.DISPATCHED,
  BookingStatus.DRIVER_ACCEPTED,
  'DECLINED',
  'MISSED',
  BookingStatus.DRIVER_EN_ROUTE,
  BookingStatus.TRIP_STARTED,
  BookingStatus.TRIP_COMPLETED,
  BookingStatus.CANCELLED,
];

export default function AdminBookingsPage() {
  const router = useRouter();
  const [bookings, setBookings] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [isCreateBookingOpen, setIsCreateBookingOpen] = useState(false);
  const [editingBooking, setEditingBooking] = useState<any | null>(null);

  // Date Filter State
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [datePreset, setDatePreset] = useState('ALL');
  const [isDateDropdownOpen, setIsDateDropdownOpen] = useState(false);
  const dateDropdownRef = useRef<HTMLDivElement>(null);

  // Convert any Date to YYYY-MM-DD strictly in Indian Standard Time (IST)
  const toIstIsoDate = (d: Date = new Date()) => {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(d);
  };

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dateDropdownRef.current && !dateDropdownRef.current.contains(event.target as Node)) {
        setIsDateDropdownOpen(false);
      }
    };
    if (isDateDropdownOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isDateDropdownOpen]);

  const handleSelectPreset = (preset: string) => {
    setDatePreset(preset);
    const now = new Date();
    if (preset === 'ALL') {
      setStartDate('');
      setEndDate('');
    } else if (preset === 'TODAY') {
      const todayStr = toIstIsoDate(now);
      setStartDate(todayStr);
      setEndDate(todayStr);
    } else if (preset === 'TOMORROW') {
      const tomorrow = new Date(now);
      tomorrow.setDate(tomorrow.getDate() + 1);
      const tomStr = toIstIsoDate(tomorrow);
      setStartDate(tomStr);
      setEndDate(tomStr);
    } else if (preset === 'YESTERDAY') {
      const yesterday = new Date(now);
      yesterday.setDate(yesterday.getDate() - 1);
      const yStr = toIstIsoDate(yesterday);
      setStartDate(yStr);
      setEndDate(yStr);
    } else if (preset === 'THIS_WEEK') {
      const weekAgo = new Date(now);
      weekAgo.setDate(weekAgo.getDate() - 7);
      setStartDate(toIstIsoDate(weekAgo));
      setEndDate(toIstIsoDate(now));
    } else if (preset === 'THIS_MONTH') {
      const istStr = toIstIsoDate(now);
      const [year, month] = istStr.split('-');
      setStartDate(`${year}-${month}-01`);
      setEndDate(istStr);
    }
    setIsDateDropdownOpen(false);
    setPage(1);
  };

  const handleClearDateFilter = () => {
    setDatePreset('ALL');
    setStartDate('');
    setEndDate('');
    setIsDateDropdownOpen(false);
    setPage(1);
  };

  const getDateButtonLabel = () => {
    if (!startDate && !endDate) return 'Select Date';
    if (datePreset === 'TODAY') return 'Today';
    if (datePreset === 'TOMORROW') return 'Tomorrow';
    if (datePreset === 'YESTERDAY') return 'Yesterday';
    if (datePreset === 'THIS_WEEK') return 'Last 7 Days';
    if (datePreset === 'THIS_MONTH') return 'This Month';
    if (startDate && endDate && startDate === endDate) {
      const [y, m, d] = startDate.split('-').map(Number);
      const dateObj = new Date(y, m - 1, d);
      return dateObj.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
    }
    if (startDate && endDate) {
      const [y1, m1, d1] = startDate.split('-').map(Number);
      const [y2, m2, d2] = endDate.split('-').map(Number);
      const date1 = new Date(y1, m1 - 1, d1);
      const date2 = new Date(y2, m2 - 1, d2);
      return `${date1.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} - ${date2.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`;
    }
    if (startDate) {
      const [y, m, d] = startDate.split('-').map(Number);
      const dateObj = new Date(y, m - 1, d);
      return `From ${dateObj.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`;
    }
    return 'Select Date';
  };
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ totalCount: 0, totalPages: 1, limit: 25, page: 1 });
  const [isReconnecting, setIsReconnecting] = useState(false);
  const [realtimeActive, setRealtimeActive] = useState(false);

  // Modals & Drawer State
  const [selectedBookingId, setSelectedBookingId] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const getStatusFilterLabel = (s: string) => {
    switch (s) {
      case 'ALL':
        return 'ALL';
      case 'DECLINED':
        return 'DECLINED';
      case 'MISSED':
        return 'MISSED';
      case BookingStatus.PENDING_ADMIN:
        return 'PENDING';
      case BookingStatus.DISPATCHED:
        return 'DISPATCHED';
      case BookingStatus.DRIVER_ACCEPTED:
        return 'ACCEPTED';
      case BookingStatus.DRIVER_EN_ROUTE:
        return 'EN ROUTE';
      case BookingStatus.TRIP_STARTED:
        return 'ON TRIP';
      case BookingStatus.TRIP_COMPLETED:
        return 'COMPLETED';
      case BookingStatus.CANCELLED:
        return 'CANCELLED';
      default:
        return s.replace(/_/g, ' ');
    }
  };

  const [dispatchModalOpen, setDispatchModalOpen] = useState(false);
  const [dispatchBooking, setDispatchBooking] = useState<{ id: string; ref: string } | null>(null);

  const [otpModalOpen, setOtpModalOpen] = useState(false);
  const [otpBooking, setOtpBooking] = useState<{ id: string; ref: string } | null>(null);

  // Quick View All Images Gallery Modal State
  const [galleryBooking, setGalleryBooking] = useState<any | null>(null);
  const [previewImage, setPreviewImage] = useState<{ url: string; title: string } | null>(null);
  const galleryPhotoGps = useMemo(() => getPhotoGpsLocations(galleryBooking), [galleryBooking]);
  const galleryResolvedAddrs = useResolvedPhotoAddresses([
    ...galleryPhotoGps.inspection,
    galleryPhotoGps.startOdometer,
    galleryPhotoGps.finalOdometer,
  ]);

  // Accordion state for mobile/tablet bookings
  const [expandedMobileCards, setExpandedMobileCards] = useState<Record<string, boolean>>({});
  const toggleMobileExpand = (id: string) => {
    setExpandedMobileCards((prev) => ({
      ...prev,
      [id]: !prev[id],
    }));
  };

  const handleDirectAcceptCancellation = async (bId: string) => {
    if (!confirm('Are you sure you want to accept this driver cancellation request? The driver will be unassigned and the ride will become available for re-dispatch.')) return;
    try {
      const res = await fetch(`/api/admin/bookings/${bId}/accept-cancellation`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const data = await res.json();
      if (res.ok && data.success) {
        alert(data.message || 'Driver cancellation accepted.');
        fetchBookings(true);
      } else {
        alert(data.message || 'Failed to accept driver cancellation');
      }
    } catch (err: any) {
      alert('Error: ' + (err.message || 'Network error'));
    }
  };

  const [debouncedSearch, setDebouncedSearch] = useState('');
  const inFlightRef = useRef(false);
  const abortControllerRef = useRef<AbortController | null>(null);

  // Debounce search input by 300ms
  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 300);
    return () => clearTimeout(handler);
  }, [search]);

  const fetchBookings = useCallback(
    async (isBackground: boolean = false) => {
      // If user triggers an active action (filter, page, search), abort previous in-flight request so button clicks are never dropped
      if (!isBackground && abortControllerRef.current) {
        abortControllerRef.current.abort();
      } else if (isBackground && inFlightRef.current) {
        return; // Background poll can safely wait if another fetch is in flight
      }

      inFlightRef.current = true;
      const controller = new AbortController();
      abortControllerRef.current = controller;

      if (!isBackground) {
        setLoading(true);
      }

      try {
        const queryParams = new URLSearchParams({
          page: String(page),
          limit: '25',
          status: statusFilter,
          ...(startDate ? { startDate } : {}),
          ...(endDate ? { endDate } : {}),
          ...(debouncedSearch ? { search: debouncedSearch } : {}),
        });

        const res = await fetch(`/api/admin/bookings?${queryParams}`, {
          cache: 'no-store',
          signal: controller.signal,
        });

        if (res.status === 401) {
          router.push('/login');
          return;
        }

        if (res.ok) {
          const data = await res.json();
          setBookings(data.bookings || []);
          if (data.pagination) {
            setPagination(data.pagination);
          }
          setIsReconnecting(false);
        } else {
          if (!isBackground) setIsReconnecting(true);
        }
      } catch (err: any) {
        if (err.name === 'AbortError') {
          // Normal user abort when rapidly clicking filters or pages
          return;
        }
        console.error('Fetch bookings error:', err);
        if (!isBackground) setIsReconnecting(true);
      } finally {
        inFlightRef.current = false;
        if (!isBackground) setLoading(false);
      }
    },
    [page, statusFilter, startDate, endDate, debouncedSearch, router]
  );

  // Initial fetch and on filter/page change
  useEffect(() => {
    fetchBookings();
  }, [fetchBookings]);

  // Primary: Backend WebSocket (/ws) push on BOOKING_CHANGED / alerts
  // Fallback: Low-frequency 60s resync only when WS is disconnected
  useEffect(() => {
    let fallbackPollInterval: NodeJS.Timeout | null = null;
    let debounceTimer: NodeJS.Timeout | null = null;

    const triggerRefresh = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        debounceTimer = null;
        fetchBookings(true);
      }, 300);
    };

    const clearPoll = () => {
      if (fallbackPollInterval) {
        clearInterval(fallbackPollInterval);
        fallbackPollInterval = null;
      }
    };

    const startDisconnectedFallback = () => {
      clearPoll();
      fallbackPollInterval = setInterval(() => {
        if (!adminWsClient.connected && typeof document !== 'undefined' && document.visibilityState === 'visible') {
          fetchBookings(true);
        }
      }, 30000);
    };

    const unsubStatus = adminWsClient.onStatusChange((connected) => {
      setRealtimeActive(connected);
      setIsReconnecting(!connected);
      if (connected) {
        clearPoll();
      } else {
        startDisconnectedFallback();
      }
    });

    const unsubBooking = adminWsClient.on('BOOKING_CHANGED', triggerRefresh);
    const unsubCancel = adminWsClient.on('CANCELLATION_ALERT', triggerRefresh);
    const unsubTripUpd = adminWsClient.on('TRIP_UPDATE_ALERT', triggerRefresh);

    if (!adminWsClient.connected) {
      startDisconnectedFallback();
    }

    return () => {
      unsubStatus();
      unsubBooking();
      unsubCancel();
      unsubTripUpd();
      if (debounceTimer) clearTimeout(debounceTimer);
      clearPoll();
    };
  }, [fetchBookings]);

  // Helper to detect if a booking is currently in a driver declined state awaiting re-dispatch
  const isDeclinedBooking = useCallback((b: any) => {
    if (!b) return false;
    if (b.status === BookingStatus.TRIP_COMPLETED || b.status === BookingStatus.TRIP_STARTED || b.status === BookingStatus.CANCELLED) {
      return false;
    }
    const latestDeclined = b.tripEvents?.find((e: any) => e.type === 'DRIVER_DECLINED' || e.type === 'DRIVER_DECLINED_DISPATCH');
    if (!latestDeclined) return false;
    if (b.assignedDriverId && (b.status === BookingStatus.DRIVER_ACCEPTED || b.status === BookingStatus.DRIVER_EN_ROUTE || b.status === BookingStatus.TRIP_STARTED)) {
      return false;
    }
    const latestCancelReq = b.tripEvents?.find((e: any) => e.type === 'CUSTOMER_CANCEL_REQUESTED');
    if (latestCancelReq && new Date(latestCancelReq.createdAt) > new Date(latestDeclined.createdAt)) {
      return false;
    }
    return !b.assignedDriverId && (b.status === BookingStatus.DISPATCHED || b.status === BookingStatus.PENDING_ADMIN);
  }, []);

  // Instant client-side filtering for 0ms UI response while server query syncs
  const displayedBookings = React.useMemo(() => {
    if (!bookings || bookings.length === 0) return [];
    return bookings.filter((b) => {
      const isMissed = isBookingMissed(b);
      const isDeclined = isDeclinedBooking(b);

      if (statusFilter !== 'ALL') {
        if (statusFilter === 'MISSED') {
          if (!isMissed) return false;
        } else if (statusFilter === 'DECLINED') {
          if (!isDeclined) return false;
        } else if (statusFilter === BookingStatus.PENDING_ADMIN || statusFilter === 'PENDING') {
          // In PENDING, ONLY show genuine pending (NOT missed, NOT declined)
          if (b.status !== BookingStatus.PENDING_ADMIN || isMissed || isDeclined) return false;
        } else if (statusFilter === BookingStatus.DISPATCHED) {
          // In DISPATCHED, ONLY show active dispatches (NOT missed, NOT declined)
          if (b.status !== BookingStatus.DISPATCHED || isMissed || isDeclined) return false;
        } else if (statusFilter === BookingStatus.DRIVER_ACCEPTED || statusFilter === 'ACCEPTED') {
          // In ACCEPTED, ONLY show accepted (NOT missed)
          if (b.status !== BookingStatus.DRIVER_ACCEPTED || isMissed) return false;
        } else if (b.status !== statusFilter) {
          return false;
        }
      }

      // Filter by Scheduled Pickup Date range (IST-aware)
      if (startDate || endDate) {
        if (!b.scheduledAt) return false;
        const bDate = new Date(b.scheduledAt);
        if (isNaN(bDate.getTime())) return false;
        if (startDate) {
          const start = new Date(`${startDate}T00:00:00.000+05:30`);
          if (bDate < start) return false;
        }
        if (endDate) {
          const end = new Date(`${endDate}T23:59:59.999+05:30`);
          if (bDate > end) return false;
        }
      }

      if (search.trim()) {
        const q = search.toLowerCase().trim();
        const refMatch = b.humanReadableRef?.toLowerCase().includes(q);
        const custMatch =
          b.customer?.user?.fullName?.toLowerCase().includes(q) ||
          b.customer?.user?.phone?.includes(q);
        const addrMatch =
          b.pickupAddress?.toLowerCase().includes(q) ||
          b.dropAddress?.toLowerCase().includes(q) ||
          b.actualPickupAddress?.toLowerCase().includes(q) ||
          b.actualDropAddress?.toLowerCase().includes(q);
        const stops = parseIntermediateStops(b);
        const stopsMatch = stops.some((s: string) => s.toLowerCase().includes(q));
        return refMatch || custMatch || addrMatch || stopsMatch;
      }
      return true;
    });
  }, [bookings, statusFilter, startDate, endDate, search, isDeclinedBooking]);

  const handleOpenDrawer = (id: string) => {
    setSelectedBookingId(id);
    setDrawerOpen(true);
  };

  const handleOpenDispatch = (id: string, ref: string) => {
    setDispatchBooking({ id, ref });
    setDispatchModalOpen(true);
  };

  const handleOpenOtpOverride = (id: string, ref: string) => {
    setOtpBooking({ id, ref });
    setOtpModalOpen(true);
  };

  const handleApproveFleet = async (id: string, ref: string) => {
    if (!window.confirm(`Are you sure you want to approve fleet availability for booking ${ref}? The customer will be notified to pay their advance.`)) {
      return;
    }
    try {
      const res = await fetch(`/api/admin/bookings/${id}/approve-fleet`, {
        method: 'POST',
      });
      const data = await res.json();
      if (data.success) {
        alert(data.message || 'Fleet availability approved successfully!');
        fetchBookings();
      } else {
        alert(data.message || 'Failed to approve fleet availability');
      }
    } catch (e: any) {
      alert(e.message || 'Network error');
    }
  };

  const formatBookingDateTime = (dateStr: string | Date | undefined) => {
    if (!dateStr) return '';
    try {
      let str = typeof dateStr === 'string' ? dateStr : (dateStr instanceof Date ? dateStr.toISOString() : String(dateStr));
      str = str.replace(/^00(\d{2})/, (_, yy) => `20${yy}`);
      str = str.replace(/^(\d{1,3})-/, (_, y) => `${String(Number(y) < 100 ? 2000 + Number(y) : Number(y)).padStart(4, '0')}-`);
      const d = new Date(str);
      if (isNaN(d.getTime())) return '';
      if (d.getFullYear() < 100) d.setFullYear(2000 + d.getFullYear());
      const day = String(d.getDate()).padStart(2, '0');
      const month = String(d.getMonth() + 1).padStart(2, '0');
      const year = d.getFullYear();
      const hours = String(d.getHours()).padStart(2, '0');
      const minutes = String(d.getMinutes()).padStart(2, '0');
      return `${day}/${month}/${year} ${hours}:${minutes}`;
    } catch {
      return '';
    }
  };

  const getStatusDisplay = (status: BookingStatus | string) => {
    switch (status) {
      case BookingStatus.TRIP_COMPLETED:
        return {
          label: 'Trip Completed',
          badgeClass: 'bg-[#f0f4f9] text-slate-800 border-slate-200/80',
          icon: (
            <div className="w-4 h-4 rounded-full bg-slate-900 flex items-center justify-center text-white shrink-0">
              <svg className="w-2.5 h-2.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
              </svg>
            </div>
          ),
        };
      case BookingStatus.TRIP_STARTED:
      case BookingStatus.DRIVER_EN_ROUTE:
      case 'ON_TRIP':
      case 'ON TRIP':
        return {
          label: 'Trip Started',
          badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
          icon: <IconCar className="w-3.5 h-3.5 text-emerald-700 shrink-0" />,
        };
      case BookingStatus.DRIVER_ACCEPTED:
        return {
          label: 'Driver Accepted',
          badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-200',
          icon: <IconCheckCircle className="w-3.5 h-3.5 text-indigo-600 shrink-0" />,
        };
      case BookingStatus.DISPATCHED:
        return {
          label: 'Dispatched',
          badgeClass: 'bg-blue-50 text-blue-800 border-blue-200',
          icon: <IconRadio className="w-3.5 h-3.5 text-blue-600 shrink-0" />,
        };
      case BookingStatus.PENDING_ADMIN:
        return {
          label: 'Pending Admin',
          badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
          icon: <IconAlert className="w-3.5 h-3.5 text-amber-600 shrink-0" />,
        };
      case BookingStatus.CANCELLED:
        return {
          label: 'Cancelled',
          badgeClass: 'bg-rose-50 text-rose-800 border-rose-200',
          icon: <IconCross className="w-3.5 h-3.5 text-rose-600 shrink-0" />,
        };
      default:
        return {
          label: String(status).replace(/_/g, ' '),
          badgeClass: 'bg-slate-100 text-slate-800 border-slate-200',
          icon: <IconAlert className="w-3.5 h-3.5 text-slate-600 shrink-0" />,
        };
    }
  };

  const getStatusBadgeClass = (status: BookingStatus) => {
    return getStatusDisplay(status).badgeClass;
  };

  const getStatusLabel = (status: BookingStatus | string) => {
    return getStatusDisplay(status).label;
  };

  return (
    <div className="min-h-screen bg-[#f4f7fc] flex flex-col font-sans">
      <AdminNavbar />
      <div className="w-full px-4 sm:px-6 lg:pl-6 lg:pr-72 py-4 sm:py-5 space-y-4 flex-1">
        {/* Top Navbar / Navigation */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5 sm:gap-3 bg-white px-4 py-3 sm:px-5 sm:py-3.5 rounded-xl shadow-xs border border-slate-200">
          <div>
            <div className="flex items-center space-x-2.5 sm:space-x-3 flex-wrap">
              <h1 className="text-base sm:text-lg md:text-xl font-bold text-slate-900 tracking-tight">Kandy Cabs Operations</h1>
              {isReconnecting ? (
                <span className="flex items-center space-x-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-800 animate-pulse">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                  <span>Reconnecting... (20s polling active)</span>
                </span>
              ) : realtimeActive ? (
                <span className="flex items-center space-x-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 text-emerald-800">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping" />
                  <span>Realtime Connected</span>
                </span>
              ) : null}
            </div>
            <p className="text-[11px] sm:text-xs text-slate-500 mt-0.5 sm:mt-1">
              Live Fleet Bookings & Operations Command Center
            </p>
          </div>

          <div className="flex items-center space-x-2.5">
            <button
              type="button"
              onClick={() => setIsCreateBookingOpen(true)}
              className="px-3.5 py-2 bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-white text-xs font-bold rounded-xl transition shadow-xs flex items-center space-x-1.5 cursor-pointer active:scale-95"
            >
              <span className="text-sm font-extrabold leading-none">+</span>
              <span>Book Trip for Customer</span>
            </button>
            <Link
              href="/live-map"
              prefetch={true}
              className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl transition shadow-xs flex items-center space-x-2"
            >
              <IconMap className="w-3.5 h-3.5 text-indigo-100" />
              <span>Open Live Fleet Map</span>
            </Link>
          </div>
        </div>

        {/* Pending Driver Override Alert Banner */}
        {displayedBookings.some(
          (b) =>
            b.tripEvents?.some((e: any) => e.type === 'OVERRIDE_REQUESTED') &&
            (b.status === BookingStatus.DRIVER_ACCEPTED || b.status === BookingStatus.DRIVER_EN_ROUTE)
        ) && (
          <div className="bg-gradient-to-r from-amber-500 to-orange-500 text-white p-4 sm:p-5 rounded-2xl shadow-md flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 border border-amber-400">
            <div className="flex items-center space-x-3">
              <IconAlert className="w-6 h-6 text-white shrink-0" />
              <div>
                <h3 className="font-extrabold text-sm tracking-tight text-white">
                  Driver Requested Admin Authorization to Start Trip
                </h3>
                <p className="text-xs text-amber-100 mt-0.5">
                  Customer phone is unreachable or out of battery. Admin authorization is requested to bypass OTP and start the ride.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {displayedBookings
                .filter(
                  (b) =>
                    b.tripEvents?.some((e: any) => e.type === 'OVERRIDE_REQUESTED') &&
                    (b.status === BookingStatus.DRIVER_ACCEPTED || b.status === BookingStatus.DRIVER_EN_ROUTE)
                )
                .map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => handleOpenOtpOverride(b.id, b.humanReadableRef)}
                    className="px-3.5 py-2 bg-slate-900 hover:bg-black text-white text-xs font-extrabold rounded-xl shadow-xs transition flex items-center space-x-1.5"
                  >
                    <IconKey className="w-3.5 h-3.5 text-amber-400" />
                    <span>Authorize {b.humanReadableRef}</span>
                  </button>
                ))}
            </div>
          </div>
        )}

        {/* Filters & Search */}
        <div className="bg-white p-3 sm:p-4 rounded-xl sm:rounded-2xl shadow-xs border border-slate-200 flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3 sm:gap-4">
          {/* Status Pills */}
          <div className="flex flex-wrap items-center gap-1 sm:gap-1.5 flex-1 min-w-0">
            {STATUS_FILTERS.map((s) => {
              const isActive = statusFilter === s;
              let btnClass = isActive
                ? 'bg-slate-900 text-white shadow-xs'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200';

              if (s === 'DECLINED') {
                btnClass = isActive
                  ? 'bg-rose-600 text-white shadow-xs'
                  : 'bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200/80';
              } else if (s === 'MISSED') {
                btnClass = isActive
                  ? 'bg-amber-600 text-white shadow-xs'
                  : 'bg-amber-50 text-amber-800 hover:bg-amber-100 border border-amber-200/80';
              }

              return (
                <button
                  key={s}
                  type="button"
                  onClick={() => {
                    setStatusFilter(s);
                    setPage(1);
                  }}
                  className={`px-2.5 py-1 sm:px-3 sm:py-1.5 rounded-lg text-[11px] sm:text-xs font-bold transition active:scale-95 whitespace-nowrap ${btnClass}`}
                >
                  {getStatusFilterLabel(s)}
                </button>
              );
            })}
          </div>

          {/* Right Controls: Date Filter Dropdown & Search Bar */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 sm:gap-2.5 shrink-0">
            {/* Select Date Dropdown Button */}
            <div className="relative" ref={dateDropdownRef}>
              <div className="flex items-center gap-1 sm:gap-1.5">
                <button
                  type="button"
                  onClick={() => setIsDateDropdownOpen((prev) => !prev)}
                  className={`px-3 py-1.5 sm:py-2 bg-white hover:bg-slate-50 border rounded-xl text-xs font-semibold flex items-center justify-between sm:justify-start gap-2 shadow-2xs transition cursor-pointer w-full sm:w-auto ${
                    startDate ? 'border-[#F95700] bg-orange-50/60 text-[#0F172A] font-bold' : 'border-[#E2E8F0] text-slate-700'
                  }`}
                >
                  <div className="flex items-center gap-1.5">
                    <IconCalendar className={`w-3.5 h-3.5 ${startDate ? 'text-[#F95700]' : 'text-slate-500'}`} />
                    <span className="truncate max-w-[130px] sm:max-w-none">{getDateButtonLabel()}</span>
                  </div>
                  <IconChevronDown
                    className={`w-3.5 h-3.5 text-slate-400 transition-transform duration-150 ${
                      isDateDropdownOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {/* Reset button when date filter is active */}
                {startDate && (
                  <button
                    type="button"
                    onClick={handleClearDateFilter}
                    className="w-7 h-7 rounded-xl bg-slate-100 hover:bg-rose-50 hover:text-rose-600 text-slate-500 flex items-center justify-center text-xs transition cursor-pointer border border-slate-200 shadow-2xs shrink-0"
                    title="Reset date filter to All Dates"
                  >
                    ✕
                  </button>
                )}
              </div>

              {/* Date Filter Dropdown Popup */}
              {isDateDropdownOpen && (
                <div className="absolute right-0 sm:right-0 top-full mt-1.5 w-[280px] sm:w-80 bg-white rounded-xl sm:rounded-2xl shadow-xl border border-slate-200/90 p-2.5 sm:p-3.5 z-50 animate-in fade-in zoom-in-95 duration-100">
                  <div className="flex items-center justify-between pb-1.5 border-b border-slate-100 text-[11px] sm:text-xs">
                    <span className="font-extrabold text-slate-900 tracking-tight">Filter Bookings by Date</span>
                    {startDate && (
                      <button
                        type="button"
                        onClick={handleClearDateFilter}
                        className="text-[10px] sm:text-[11px] font-bold text-rose-600 hover:text-rose-800 transition cursor-pointer"
                      >
                        Clear
                      </button>
                    )}
                  </div>

                  {/* Preset Quick Filters */}
                  <div className="py-1.5">
                    <div className="text-[9px] font-bold uppercase tracking-wider text-slate-400 mb-1 px-0.5">
                      Quick Presets
                    </div>
                    <div className="grid grid-cols-2 gap-1">
                      <button
                        type="button"
                        onClick={() => handleSelectPreset('ALL')}
                        className={`px-2 py-1 rounded-md sm:rounded-lg text-[11px] sm:text-xs font-semibold text-left transition cursor-pointer ${
                          datePreset === 'ALL' && !startDate
                            ? 'bg-slate-900 text-white font-bold'
                            : 'hover:bg-slate-100 text-slate-700 bg-slate-50'
                        }`}
                      >
                        All Dates
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSelectPreset('TODAY')}
                        className={`px-2 py-1 rounded-md sm:rounded-lg text-[11px] sm:text-xs font-semibold text-left transition cursor-pointer ${
                          datePreset === 'TODAY'
                            ? 'bg-slate-900 text-white font-bold'
                            : 'hover:bg-slate-100 text-slate-700 bg-slate-50'
                        }`}
                      >
                        Today
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSelectPreset('TOMORROW')}
                        className={`px-2 py-1 rounded-md sm:rounded-lg text-[11px] sm:text-xs font-semibold text-left transition cursor-pointer ${
                          datePreset === 'TOMORROW'
                            ? 'bg-slate-900 text-white font-bold'
                            : 'hover:bg-slate-100 text-slate-700 bg-slate-50'
                        }`}
                      >
                        Tomorrow
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSelectPreset('YESTERDAY')}
                        className={`px-2 py-1 rounded-md sm:rounded-lg text-[11px] sm:text-xs font-semibold text-left transition cursor-pointer ${
                          datePreset === 'YESTERDAY'
                            ? 'bg-slate-900 text-white font-bold'
                            : 'hover:bg-slate-100 text-slate-700 bg-slate-50'
                        }`}
                      >
                        Yesterday
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSelectPreset('THIS_WEEK')}
                        className={`px-2 py-1 rounded-md sm:rounded-lg text-[11px] sm:text-xs font-semibold text-left transition cursor-pointer ${
                          datePreset === 'THIS_WEEK'
                            ? 'bg-slate-900 text-white font-bold'
                            : 'hover:bg-slate-100 text-slate-700 bg-slate-50'
                        }`}
                      >
                        Last 7 Days
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSelectPreset('THIS_MONTH')}
                        className={`px-2 py-1 rounded-md sm:rounded-lg text-[11px] sm:text-xs font-semibold text-left transition cursor-pointer ${
                          datePreset === 'THIS_MONTH'
                            ? 'bg-slate-900 text-white font-bold'
                            : 'hover:bg-slate-100 text-slate-700 bg-slate-50'
                        }`}
                      >
                        This Month
                      </button>
                    </div>
                  </div>

                  {/* Custom Date Range */}
                  <div className="border-t border-slate-100 pt-1.5">
                    <div className="text-[9px] font-bold uppercase tracking-wider text-slate-400 mb-1 px-0.5">
                      Custom Date Range
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 text-xs">
                      <div>
                        <label className="text-[10px] text-slate-500 font-medium block mb-0.5">From Date</label>
                        <input
                          type="date"
                          value={startDate}
                          onChange={(e) => {
                            setDatePreset('CUSTOM');
                            setStartDate(e.target.value);
                          }}
                          className="w-full bg-slate-50 border border-slate-200 rounded-md sm:rounded-lg py-1 px-1.5 text-[11px] text-slate-800 focus:bg-white focus:outline-none focus:ring-1 focus:ring-amber-500"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-slate-500 font-medium block mb-0.5">To Date</label>
                        <input
                          type="date"
                          value={endDate}
                          onChange={(e) => {
                            setDatePreset('CUSTOM');
                            setEndDate(e.target.value);
                          }}
                          className="w-full bg-slate-50 border border-slate-200 rounded-md sm:rounded-lg py-1 px-1.5 text-[11px] text-slate-800 focus:bg-white focus:outline-none focus:ring-1 focus:ring-amber-500"
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 mt-2 pt-1.5 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={handleClearDateFilter}
                        className="text-[11px] text-slate-600 hover:text-slate-900 font-semibold px-1.5 py-0.5 rounded transition cursor-pointer"
                      >
                        Reset All
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIsDateDropdownOpen(false);
                          setPage(1);
                        }}
                        className="px-3 py-1 bg-amber-500 hover:bg-amber-600 text-white text-[11px] font-bold rounded-md sm:rounded-lg transition shadow-2xs cursor-pointer"
                      >
                        Apply Filter
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Search Bar (never shrinks or overlaps) */}
            <div className="relative w-full sm:w-56 md:w-64 lg:w-72 shrink-0">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                <IconSearch className="w-4 h-4" />
              </div>
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search"
                className="w-full pl-9.5 pr-3 py-1.5 sm:py-2 text-xs rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-amber-500 bg-white"
                style={{ paddingLeft: '2.35rem' }}
              />
            </div>
          </div>
        </div>

        {/* Bookings Card List */}
        <div className="space-y-3 relative">
          {loading && (
            <div className="h-1 bg-amber-100 overflow-hidden rounded-full">
              <div className="h-full bg-amber-500 animate-pulse w-full" />
            </div>
          )}

          {loading && bookings.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-slate-500 shadow-2xs">
              <div className="flex flex-col items-center justify-center space-y-2">
                <div className="w-6 h-6 border-2 border-amber-500 border-t-transparent rounded-full animate-spin" />
                <span className="text-sm font-medium">Loading bookings...</span>
              </div>
            </div>
          ) : displayedBookings.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-slate-400 shadow-2xs text-sm">
              No matching bookings found for the selected filter.
            </div>
          ) : (
            displayedBookings.map((b) => {
              const meta = getBookingMetadata(b);
              const petTypeStr = meta.petType ? String(meta.petType) : '';
              const petLabel = petTypeStr ? (petTypeStr.charAt(0).toUpperCase() + petTypeStr.slice(1).toLowerCase()) : '';
              const viaStops = parseIntermediateStops(b);
              const hasOverrideRequest =
                b.tripEvents?.some((e: any) => e.type === 'OVERRIDE_REQUESTED') &&
                (b.status === BookingStatus.DRIVER_ACCEPTED || b.status === BookingStatus.DRIVER_EN_ROUTE);
              const latestCancelReq = b.tripEvents?.find((e: any) => e.type === 'DRIVER_CANCEL_REQUESTED');
              const latestCancelApp = b.tripEvents?.find((e: any) => e.type === 'DRIVER_CANCEL_APPROVED');
              const latestDeclined = b.tripEvents?.find((e: any) => e.type === 'DRIVER_DECLINED');
              const hasAcceptedEvt = b.tripEvents?.some((e: any) => e.type === 'DRIVER_ACCEPTED');
              const isActuallyAccepted =
                Boolean(hasAcceptedEvt) ||
                b.status === BookingStatus.DRIVER_ACCEPTED ||
                b.status === BookingStatus.DRIVER_EN_ROUTE ||
                b.status === BookingStatus.TRIP_STARTED;

              const hasPendingCancel =
                Boolean(latestCancelReq) &&
                isActuallyAccepted &&
                b.assignedDriverId != null &&
                (!latestCancelApp || new Date(latestCancelReq.createdAt) > new Date(latestCancelApp.createdAt)) &&
                (!latestDeclined || new Date(latestCancelReq.createdAt) > new Date(latestDeclined.createdAt));

              const isDeclinedAwaitingRedispatch =
                Boolean(latestDeclined) &&
                !hasPendingCancel &&
                !b.assignedDriverId &&
                (b.status === BookingStatus.DISPATCHED || b.status === BookingStatus.PENDING_ADMIN);

              const statusDisplay = hasPendingCancel
                ? {
                    label: 'Cancel Requested',
                    badgeClass: 'bg-rose-50 text-rose-700 border-rose-300 font-bold',
                    icon: <IconAlert className="w-3.5 h-3.5 text-rose-600 shrink-0" />,
                  }
                : isDeclinedAwaitingRedispatch
                ? {
                    label: 'Driver Declined',
                    badgeClass: 'bg-rose-50 text-rose-700 border-rose-300 font-bold',
                    icon: <IconCross className="w-3.5 h-3.5 text-rose-600 shrink-0" />,
                  }
                : isBookingMissed(b)
                ? {
                    label: 'Missed Trip',
                    badgeClass: 'bg-amber-100 text-amber-900 border-amber-300 font-bold',
                    icon: <IconAlert className="w-3.5 h-3.5 text-amber-700 shrink-0" />,
                  }
                : getStatusDisplay(b.status);

              const completeEvt = b.tripEvents?.find((e: any) => e.type === 'TRIP_COMPLETED');
              const paymentMethod = completeEvt?.payloadJson?.paymentMethod;
              const isUpi = paymentMethod === 'UPI_QR';

              const driverFullName = b.assignedDriver?.user?.fullName || '';
              const cleanDriverName = driverFullName.replace(/\s*\([^)]*\)/g, '').trim();
              const isExpanded = !!expandedMobileCards[b.id];

              const renderActionBtn = () => {
                if (b.status === BookingStatus.TRIP_COMPLETED) {
                  return (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleOpenDrawer(b.id);
                      }}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold transition cursor-pointer shadow-2xs ${
                        isUpi
                          ? 'border border-sky-600 text-sky-800 bg-sky-50/50 hover:bg-sky-100/60'
                          : 'border border-slate-800 text-slate-900 hover:bg-slate-50'
                      }`}
                    >
                      {isUpi ? <IconPayments className="w-3.5 h-3.5 text-sky-600" /> : <IconCash className="w-3.5 h-3.5 text-slate-700" />}
                      <span>{isUpi ? 'Admin UPI QR' : 'Cash Collected'}</span>
                    </button>
                  );
                }
                if (b.tripEvents?.some((e: any) => e.type === 'FLEET_APPROVAL_REQUESTED' || e.payloadJson?.requiresFleetApproval) && !b.tripEvents?.some((e: any) => e.type === 'FLEET_APPROVED')) {
                  return (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleApproveFleet(b.id, b.humanReadableRef);
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 transition shadow-2xs"
                      title="Approve fleet availability for customer payment"
                    >
                      <span>Approve Fleet</span>
                    </button>
                  );
                }
                if (hasOverrideRequest) {
                  return (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleOpenOtpOverride(b.id, b.humanReadableRef);
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-bold text-white bg-amber-500 hover:bg-amber-600 transition shadow-2xs animate-pulse"
                      title="Authorize trip start"
                    >
                      <IconKey className="w-3 h-3 text-white" />
                      <span>Authorize Start</span>
                    </button>
                  );
                }
                if (b.status === BookingStatus.PENDING_ADMIN) {
                  const isDeclined = Boolean(latestDeclined);
                  return (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleOpenDispatch(b.id, b.humanReadableRef);
                      }}
                      className={
                        isDeclined
                          ? "inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-bold text-amber-900 bg-amber-100 hover:bg-amber-200 border border-amber-300 transition shadow-2xs"
                          : "inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 transition shadow-2xs"
                      }
                    >
                      <span>{isDeclined ? 'Re-dispatch' : 'Dispatch'}</span>
                    </button>
                  );
                }
                if (b.status === BookingStatus.DISPATCHED) {
                  return (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleOpenDispatch(b.id, b.humanReadableRef);
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-bold text-amber-900 bg-amber-100 hover:bg-amber-200 border border-amber-300 transition shadow-2xs"
                    >
                      <span>Re-dispatch</span>
                    </button>
                  );
                }
                if (b.status === BookingStatus.DRIVER_ACCEPTED || b.status === BookingStatus.DRIVER_EN_ROUTE) {
                  return (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleOpenDispatch(b.id, b.humanReadableRef);
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-bold text-amber-900 bg-amber-100 hover:bg-amber-200 border border-amber-300 transition shadow-2xs"
                      title="Driver accepted but unable to continue? Re-dispatch to another driver"
                    >
                      <span>Re-dispatch</span>
                    </button>
                  );
                }
                return (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleOpenDrawer(b.id);
                    }}
                    className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full text-xs font-semibold text-slate-700 border border-slate-300 hover:bg-slate-50 transition"
                  >
                    <span>View Details</span>
                  </button>
                );
              };

              const renderDriverContent = () => {
                if (hasPendingCancel) {
                  const driverName = b.assignedDriver?.user?.fullName || latestCancelReq?.payloadJson?.driverName || cleanDriverName || 'Driver Partner';
                  const driverPhone = b.assignedDriver?.user?.phone || latestCancelReq?.payloadJson?.driverPhone || '';
                  return (
                    <div className="space-y-1">
                      <span className="font-bold text-slate-900 text-sm block truncate" title={driverName}>
                        {driverName}
                      </span>
                      {driverPhone ? (
                        <span className="text-xs text-slate-500 font-mono block">{driverPhone}</span>
                      ) : null}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDirectAcceptCancellation(b.id);
                        }}
                        className="mt-1 w-full px-2.5 py-1.5 bg-rose-600 hover:bg-rose-700 active:bg-rose-800 text-white text-[11px] font-black rounded-md shadow-xs transition flex items-center justify-center gap-1.5"
                        title={latestCancelReq?.payloadJson?.reason ? `Cancellation Reason: ${latestCancelReq.payloadJson.reason}` : undefined}
                      >
                        <IconCheck className="w-3.5 h-3.5 text-white" />
                        <span>Accept Cancellation</span>
                      </button>
                    </div>
                  );
                }

                if (b.assignedDriver) {
                  return (
                    <div className="space-y-0.5">
                      <span className="font-bold text-slate-900 text-sm block truncate" title={cleanDriverName || driverFullName}>
                        {cleanDriverName || driverFullName}
                      </span>
                      <span className="text-xs text-slate-700 font-medium block">
                        (Test Driver)
                      </span>
                      <span className="text-xs text-slate-500 font-mono block">
                        {b.assignedDriver.user?.phone}
                      </span>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 mt-1">
                        <span>✓ In Driver Wallet</span>
                      </span>
                    </div>
                  );
                }
                if (b.status === BookingStatus.DISPATCHED || b.status === BookingStatus.PENDING_ADMIN) {
                  const latestDeclined = b.tripEvents?.find((e: any) => e.type === 'DRIVER_DECLINED');
                  if (latestDeclined) {
                    const driverName = latestDeclined.payloadJson?.driverName || 'Driver';
                    return (
                      <div className="space-y-1">
                        <span className="text-rose-600 font-bold text-xs flex items-center gap-1">
                          <IconCross className="w-3.5 h-3.5 text-rose-500" />
                          <span>Declined by {driverName}</span>
                        </span>
                        <span className="text-[11px] text-amber-700 font-semibold block">Needs Re-dispatch</span>
                      </div>
                    );
                  }
                  if (b.status === BookingStatus.DISPATCHED) {
                    const activeDispatches = b.dispatches?.filter((d: any) => d.status === 'PENDING' || d.status === 'ACCEPTED') || [];
                    const displayDispatches = activeDispatches.length > 0 ? activeDispatches : (b.dispatches || []);
                    const driverNames = Array.from(
                      new Set(
                        displayDispatches
                          .map((d: any) => d.driver?.user?.fullName)
                          .filter(Boolean)
                      )
                    );

                    return (
                      <div className="space-y-1">
                        <span className="text-blue-600 font-bold text-xs flex items-center gap-1">
                          <IconRadio className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                          <span>Dispatched ({displayDispatches.length})</span>
                        </span>
                        {driverNames.length > 0 ? (
                          <div className="space-y-0.5">
                            <div className="flex flex-wrap gap-1">
                              {driverNames.map((name: any, idx: number) => (
                                <span
                                  key={idx}
                                  className="inline-flex items-center px-1.5 py-0.5 rounded text-[10.5px] font-black bg-blue-50 text-blue-800 border border-blue-200"
                                  title={`Dispatched to ${name}`}
                                >
                                  {name}
                                </span>
                              ))}
                            </div>
                            <span className="text-[10px] text-slate-400 italic block">
                              Awaiting driver response
                            </span>
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400 italic block">Awaiting driver response</span>
                        )}
                      </div>
                    );
                  }
                }
                return (
                  <div className="space-y-1">
                    <span className="text-slate-400 italic text-xs block">Unassigned</span>
                  </div>
                );
              };

              const renderFareContent = (isMobileLayout: boolean = false) => {
                const comp = getDriverCompletionSummary(b);
                const extraAddons = comp.totalExtras;
                const customerFare = comp.exactGrandTotal;
                const savedVendorCost = b.driverPayeeAmount !== null && b.driverPayeeAmount !== undefined ? Number(b.driverPayeeAmount) : null;
                const savedBata = Number(b.driverAllowance || 0);
                const distanceKm = Number(b.distanceKm || 0);
                const autoVendorCost = distanceKm > 0 ? Math.round(distanceKm * 10 + Number(b.driverAllowance ?? 300)) : null;
                const vendorCost = savedVendorCost !== null ? savedVendorCost + savedBata : autoVendorCost;
                const netMargin = vendorCost !== null ? customerFare - vendorCost : null;
                const completionPayToneClass =
                  comp.paymentTone === 'emerald'
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : comp.paymentTone === 'sky'
                    ? 'bg-sky-50 text-sky-800 border-sky-200'
                    : 'bg-amber-50 text-amber-800 border-amber-200';

                return (
                  <div className={`flex flex-col ${isMobileLayout ? 'items-end text-right' : 'xl:items-end xl:text-right'}`}>
                    <span className="font-extrabold text-slate-900 text-lg sm:text-xl tracking-tight block">
                      ₹{customerFare.toFixed(2)}
                    </span>
                    <span className="text-[10px] font-bold text-slate-400 block -mt-0.5">
                      Customer Pays
                    </span>

                    {comp.isCompleted && (comp.startOdometer !== null || comp.finalOdometer !== null) && (
                      <span className="text-[10px] font-mono font-semibold text-slate-700 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200 mt-0.5 inline-block">
                        Odo: {comp.startOdometer ?? '—'} → {comp.finalOdometer ?? '—'} km
                        {comp.actualDistanceKm !== null ? ` (${comp.actualDistanceKm} km)` : ''}
                      </span>
                    )}

                    {comp.isCompleted && (comp.extraKmCharge > 0 || comp.extraHourCharge > 0) && (
                      <span className="text-[10px] font-bold text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded border border-indigo-200 mt-0.5 inline-block">
                        {comp.extraKmCharge > 0 ? `+${comp.extraKm} Extra km (₹${comp.extraKmCharge})` : ''}
                        {comp.extraKmCharge > 0 && comp.extraHourCharge > 0 ? ' • ' : ''}
                        {comp.extraHourCharge > 0 ? `+${comp.extraHours} Extra hr (₹${comp.extraHourCharge})` : ''}
                      </span>
                    )}

                    {extraAddons > 0 && (
                      <div className={`mt-0.5 flex flex-col gap-0.5 ${isMobileLayout ? 'items-end' : 'xl:items-end'}`}>
                        <span
                          title={comp.expenseItems.map((e) => `${e.label}: ₹${e.amount}`).join(' • ') || undefined}
                          className="text-[10px] font-bold text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200 inline-block"
                        >
                          incl. +₹{extraAddons.toLocaleString('en-IN')} Driver Extras
                        </span>
                        {comp.expenseItems.length > 0 && (
                          <span className="text-[10px] font-semibold text-slate-600 max-w-[210px] leading-snug">
                            {comp.expenseItems.map((e) => `${e.shortLabel}: ₹${e.amount}`).join(' • ')}
                          </span>
                        )}
                      </div>
                    )}

                    {/* Driver Cost & Net Profit Margin Badge */}
                    {vendorCost !== null ? (
                      <div className="mt-1 space-y-0.5">
                        <span className="text-[11px] font-extrabold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded border border-indigo-200 inline-block">
                          Driver: ₹{vendorCost.toLocaleString('en-IN')}{savedVendorCost === null ? ' (Est)' : ''}
                        </span>
                        {netMargin !== null && (
                          <span className={`text-[10.5px] font-black block ${netMargin >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                            Profit: {netMargin >= 0 ? '+' : ''}₹{netMargin.toLocaleString('en-IN')}
                          </span>
                        )}
                      </div>
                    ) : (
                      <span className="text-[10.5px] text-slate-400 italic block mt-0.5">
                        Driver amount pending
                      </span>
                    )}

                    {b.advancePaymentStatus === 'PAID' ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200 mt-1">
                        Adv: ₹{Number(b.advanceAmount || 0).toFixed(2)} (Advance Paid ✓)
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 bg-amber-50 px-2 py-0.5 rounded border border-amber-200 mt-1">
                        Adv: ₹{Number(b.advanceAmount || 0).toFixed(2)} (Advance Pending)
                      </span>
                    )}

                    {comp.isCompleted && (
                      <span className={`inline-flex items-center gap-1 text-[10.5px] font-extrabold px-2 py-0.5 rounded border mt-1 ${completionPayToneClass}`}>
                        {comp.paymentBadgeShort}
                      </span>
                    )}

                    {/* Primary Action Button */}
                    <div className="mt-1.5">
                      {renderActionBtn()}
                    </div>

                    {/* Secondary Controls (Photos & Details) */}
                    <div className="flex items-center gap-3 mt-2 text-xs font-medium">
                      {(Array.isArray(b.vehicleInspectionPhotos) && b.vehicleInspectionPhotos.filter(Boolean).length > 0 || b.driverSelfie || b.startingOdometerImagePath || b.finalOdometerImagePath) && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setGalleryBooking(b);
                          }}
                          className="text-sky-700 hover:text-sky-900 inline-flex items-center gap-1 text-[11px]"
                          title="View vehicle inspection photos & odometer"
                        >
                          <IconImage className="w-3 h-3 text-sky-600" />
                          <span>Photos</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditingBooking(b);
                        }}
                        className="text-amber-700 hover:text-amber-900 inline-flex items-center gap-1 text-[11px] font-semibold cursor-pointer"
                        title="Edit trip route, stops, schedule or fare"
                      >
                        <span>Edit</span>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleOpenDrawer(b.id);
                        }}
                        className="text-slate-500 hover:text-slate-900 inline-flex items-center gap-0.5 text-[11px]"
                      >
                        <span>Details</span>
                        <span>→</span>
                      </button>
                    </div>
                  </div>
                );
              };

              return (
                <div
                  key={b.id}
                  className={`bg-white rounded-2xl border border-slate-200/90 shadow-2xs hover:shadow-xs transition duration-150 p-3 sm:p-3.5 flex flex-col xl:flex-row xl:items-stretch xl:justify-between gap-3 xl:gap-3.5 ${
                    hasOverrideRequest ? 'ring-2 ring-amber-400 bg-amber-50/20' : ''
                  }`}
                >
                  {/* Column 1: Ref & Date */}
                  <div className="w-full xl:w-36 shrink-0 flex flex-col justify-center space-y-0.5">
                    <span className="font-bold text-slate-900 text-sm tracking-tight block">
                      {b.humanReadableRef}
                    </span>
                    <div className="flex items-center gap-1.5 text-xs text-amber-900 font-bold" title="Scheduled Pickup Timing">
                      <IconCalendar className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                      <span>{formatBookingDateTime(b.scheduledAt || b.createdAt)}</span>
                    </div>
                    {b.createdAt && (
                      <span className="text-[10px] text-slate-400 font-medium block">
                        Booked: {formatBookingDateTime(b.createdAt)}
                      </span>
                    )}
                  </div>

                  {/* Column 2: Customer */}
                  <div className="w-full xl:w-36 shrink-0 flex flex-col justify-center">
                    <span className="font-bold text-slate-900 text-sm block truncate" title={meta.passengerName || b.customer?.user?.fullName || 'Customer'}>
                      {meta.passengerName || b.customer?.user?.fullName || 'Customer'}
                    </span>
                    {(() => {
                      const passengerPhone = meta.passengerPhone ? String(meta.passengerPhone).trim() : '';
                      const accountPhone = b.customer?.user?.phone ? String(b.customer.user.phone).trim() : '';
                      const custPhone = passengerPhone || accountPhone;
                      const phonesDiffer =
                        passengerPhone &&
                        accountPhone &&
                        passengerPhone.replace(/\D/g, '').slice(-10) !== accountPhone.replace(/\D/g, '').slice(-10);
                      return (
                        <div className="mt-0.5">
                          {custPhone ? (
                            <a
                              href={`tel:${custPhone}`}
                              onClick={(e) => e.stopPropagation()}
                              className="text-xs text-slate-700 hover:text-slate-950 font-mono font-semibold inline-flex items-center gap-1 group"
                              title={`Call Passenger: ${custPhone}`}
                            >
                              <IconPhone className="w-3 h-3 text-emerald-600 shrink-0 group-hover:text-emerald-700" />
                              <span className="group-hover:underline">{custPhone}</span>
                            </a>
                          ) : (
                            <span className="text-xs text-slate-400 font-mono block">No Phone</span>
                          )}
                          {phonesDiffer && (
                            <span className="text-[10px] text-slate-400 font-mono block truncate" title={`Account Phone: ${accountPhone}`}>
                              Acct: {accountPhone}
                            </span>
                          )}
                          <div className="mt-0.5">
                            {b.customerPhoneReleased ? (
                              <span className="text-[9.5px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200 inline-block" title="Phone is released to driver">
                                Driver: Visible
                              </span>
                            ) : (
                              <span className="text-[9.5px] font-bold text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200 inline-block" title="Phone is hidden from driver until released">
                                Driver: Hidden
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })()}
                    {meta.alternateEmail && (
                      <span className="text-[10px] text-sky-700 block truncate font-medium flex items-center gap-1 mt-0.5" title={meta.alternateEmail}>
                        <IconMail className="w-3 h-3 text-sky-600 shrink-0" />
                        <span className="truncate">{meta.alternateEmail}</span>
                      </span>
                    )}
                    {meta.gstin && (
                      <span className="text-[10px] text-indigo-700 block font-mono font-semibold flex items-center gap-1 mt-0.5" title={`GST: ${meta.gstin}`}>
                        <IconBuilding className="w-3 h-3 text-indigo-600 shrink-0" />
                        <span>GST: {meta.gstin}</span>
                      </span>
                    )}
                  </div>

                  {/* Column 3: Route */}
                  <div className="w-full xl:flex-1 min-w-0 space-y-1.5 xl:pr-1 flex flex-col justify-center">
                    {/* Pickup */}
                    <div className="flex items-center gap-2 text-xs text-slate-700">
                      <IconMapPin className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span className="truncate font-medium text-slate-800 flex-1 min-w-0" title={b.actualPickupAddress || b.pickupAddress}>
                        {b.actualPickupAddress || b.pickupAddress}
                      </span>
                    </div>

                    {/* Via stops if any */}
                    {viaStops.length > 0 && (
                      <div className="pl-4 border-l border-dashed border-amber-300 ml-1 space-y-0.5 my-1">
                        {viaStops.map((stop: string, idx: number) => (
                          <div key={idx} className="flex items-center gap-1 text-[11px] text-amber-900 font-medium truncate" title={`Stop ${idx + 1}: ${stop}`}>
                            <span className="text-[9px] px-1 rounded bg-amber-100 font-bold shrink-0">Via {idx + 1}</span>
                            <span className="truncate">{stop}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Dropoff (hidden for LOCAL / LOCAL_RENTAL packages) */}
                    {b.tripType !== 'LOCAL' && b.tripType !== 'LOCAL_RENTAL' && (
                      <div className="flex items-center gap-2 text-xs text-slate-700">
                        <IconMapPin className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                        <span className="truncate font-medium text-slate-800 flex-1 min-w-0" title={b.actualDropAddress || b.dropAddress}>
                          {b.actualDropAddress || b.dropAddress}
                        </span>
                      </div>
                    )}

                    {/* Route Pills */}
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      {b.tripType === 'LOCAL' || b.tripType === 'LOCAL_RENTAL' ? (() => {
                        const pkgHrsMatch = String(b.dropAddress || '').match(/(\d+)\s*(?:hr|hrs|hour|hours)/i);
                        const pkgHours = meta.packageHours || (pkgHrsMatch ? pkgHrsMatch[1] : null);
                        const pkgLabel = pkgHours ? `Local Rental • ${pkgHours} Hours Package` : 'Local Rental';
                        return (
                          <>
                            <span className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full text-xs font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200">
                              <IconCar className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                              <span>{pkgLabel}</span>
                            </span>
                            {b.distanceKm ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-700">
                                <span>{b.distanceKm} km</span>
                              </span>
                            ) : null}
                          </>
                        );
                      })() : (
                        <span className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-700">
                          <IconCar className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                          <span>{b.distanceKm ? `${b.distanceKm} km` : b.tripType}</span>
                        </span>
                      )}

                      {meta.hasPet && (
                        <span className="inline-flex items-center gap-1 px-3 py-0.5 rounded-full text-xs font-medium bg-[#fff3e8] text-[#c25e00] border border-[#fde2cb]">
                          <IconPaw className="w-3.5 h-3.5 text-[#c25e00] shrink-0" />
                          <span>Pet Friendly (+₹{meta.petFee || 500})</span>
                        </span>
                      )}
                      {meta.hasCarrier && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-emerald-50 text-emerald-800 border border-emerald-200">
                          <IconPackage className="w-3 h-3 text-emerald-600 shrink-0" />
                          <span>Roof Carrier</span>
                        </span>
                      )}
                      {meta.flightNumber && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-sky-50 text-sky-800 border border-sky-200">
                          <IconPlane className="w-3 h-3 text-sky-600 shrink-0" />
                          <span>{meta.flightNumber}</span>
                        </span>
                      )}
                      {meta.isSeniorCitizen && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-orange-50 text-orange-800 border border-orange-200">
                          <span>Senior Citizen</span>
                        </span>
                      )}
                      {meta.isBabyOnBoard && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-pink-50 text-pink-800 border border-pink-200">
                          <span>Baby on Board</span>
                        </span>
                      )}
                      {meta.isPregnancyFriendly && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-purple-50 text-purple-800 border border-purple-200">
                          <span>Pregnancy Friendly</span>
                        </span>
                      )}
                      {meta.isAccessibilityAssistance && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-50 text-blue-800 border border-blue-200">
                          <span>Accessibility</span>
                        </span>
                      )}
                      {meta.needReturnJourney && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-indigo-50 text-indigo-800 border border-indigo-200">
                          <span>Return Journey</span>
                        </span>
                      )}
                      {meta.needAirportDrop && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-sky-50 text-sky-800 border border-sky-200">
                          <span>Airport Drop</span>
                        </span>
                      )}
                      {meta.needAirportPickup && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-teal-50 text-teal-800 border border-teal-200">
                          <span>Airport Pickup</span>
                        </span>
                      )}
                    </div>

                    {/* Trip Milestones Quick Timing Strip */}
                    {(() => {
                      const t = getTripTimingMilestones(b);
                      const hasAnyTiming =
                        t.photosTime ||
                        t.arrivedPickupTime ||
                        t.startedTime ||
                        t.completedTime ||
                        t.waitingMinutes > 0 ||
                        (t.totalAccumulatedSeconds && t.totalAccumulatedSeconds > 0) ||
                        t.isWaitingActive;
                      if (!hasAnyTiming) return null;
                      const timingItems: React.ReactNode[] = [];

                      if (t.photosTime) {
                        timingItems.push(
                          <span key="photos" className="inline-flex items-center gap-1 font-mono text-slate-600">
                            <span className="text-slate-500">Photos:</span>
                            <strong className="text-slate-900 font-bold">{t.photosTime}</strong>
                          </span>
                        );
                      }

                      if (t.arrivedPickupTime) {
                        timingItems.push(
                          <span key="arrived" className="inline-flex items-center gap-1 font-mono text-blue-700">
                            <span className="text-blue-600">Arrived:</span>
                            <strong className="text-blue-950 font-bold">{t.arrivedPickupTime}</strong>
                          </span>
                        );
                      }

                      if (t.waitingMinutes > 0 || (t.totalAccumulatedSeconds && t.totalAccumulatedSeconds > 0) || t.isWaitingActive) {
                        timingItems.push(
                          <span key="waiting" className="inline-flex items-center gap-1 font-mono text-amber-800">
                            <span className="text-amber-700">{t.isWaitingActive ? 'Waiting Now:' : 'Waited:'}</span>
                            <strong className="text-amber-950 font-bold">
                              {t.waitingMinutes > 0 ? `${t.waitingMinutes}m` : `${t.totalAccumulatedSeconds || 0}s`}
                            </strong>
                            {t.waitingTimeWindow && (
                              <span className="text-[10px] text-amber-700 font-normal">({t.waitingTimeWindow})</span>
                            )}
                          </span>
                        );
                      }

                      if (t.startedTime) {
                        timingItems.push(
                          <span key="started" className="inline-flex items-center gap-1 font-mono text-indigo-700">
                            <span className="text-indigo-600">Started:</span>
                            <strong className="text-indigo-950 font-bold">{t.startedTime}</strong>
                          </span>
                        );
                      }

                      if (t.completedTime) {
                        timingItems.push(
                          <span key="completed" className="inline-flex items-center gap-1 font-mono text-emerald-700">
                            <span className="text-emerald-600">Drop:</span>
                            <strong className="text-emerald-950 font-bold">{t.completedTime}</strong>
                          </span>
                        );
                      }

                      if (t.totalTripDuration) {
                        timingItems.push(
                          <span key="duration" className="inline-flex items-center gap-1 font-medium text-slate-600">
                            <span className="text-slate-500">Total:</span>
                            <strong className="text-slate-900 font-bold">{t.totalTripDuration}</strong>
                          </span>
                        );
                      }

                      if (timingItems.length === 0) return null;

                      return (
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-2 pt-2 border-t border-slate-100 text-[11px]">
                          <span className="text-[10px] font-bold uppercase text-slate-400 tracking-wider">
                            Timings:
                          </span>
                          {timingItems.map((item, idx) => (
                            <React.Fragment key={idx}>
                              {idx > 0 && <span className="text-slate-300 font-light select-none">|</span>}
                              {item}
                            </React.Fragment>
                          ))}
                        </div>
                      );
                    })()}
                  </div>

                  {/* Mobile/Tablet Status & View Details Row */}
                  <div className="flex items-center justify-between gap-2 pt-1 xl:hidden">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border ${statusDisplay.badgeClass}`}>
                        {statusDisplay.icon}
                        <span>{statusDisplay.label}</span>
                      </span>
                      {latestDeclined && (b.status === BookingStatus.DISPATCHED || b.status === BookingStatus.PENDING_ADMIN) && !b.assignedDriver && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-300 text-center animate-pulse">
                          Driver Declined
                        </span>
                      )}
                      {hasPendingCancel && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-100 text-amber-900 border border-amber-300 animate-pulse text-center">
                          Cancel Requested
                        </span>
                      )}
                      {b.tripEvents?.some((e: any) => e.type === 'FLEET_APPROVAL_REQUESTED' || e.payloadJson?.requiresFleetApproval) && !b.tripEvents?.some((e: any) => e.type === 'FLEET_APPROVED') && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300 animate-pulse text-center">
                          Fleet Check Required
                        </span>
                      )}
                      {b.tripEvents?.some((e: any) => e.type === 'FLEET_APPROVED') && b.advancePaymentStatus === 'PENDING' && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-900 border border-emerald-300 text-center">
                          Fleet Approved
                        </span>
                      )}
                      {hasOverrideRequest && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300 animate-pulse text-center">
                          Override Requested
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleMobileExpand(b.id);
                      }}
                      className="text-xs font-bold text-slate-700 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 px-3 py-1.5 rounded-full inline-flex items-center gap-1 transition shrink-0"
                    >
                      <span>{isExpanded ? 'Hide Details' : 'View Details'}</span>
                      <svg className={`w-3.5 h-3.5 transition-transform duration-200 ${isExpanded ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                      </svg>
                    </button>
                  </div>

                  {/* Column 4: Status (Desktop only) */}
                  <div className="hidden xl:flex xl:w-auto shrink-0 flex-col items-center justify-center px-1">
                    <span className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-semibold border ${statusDisplay.badgeClass}`}>
                      {statusDisplay.icon}
                      <span>{statusDisplay.label}</span>
                    </span>

                    {/* Special status warnings/alerts */}
                    {latestDeclined && (b.status === BookingStatus.DISPATCHED || b.status === BookingStatus.PENDING_ADMIN) && !b.assignedDriver && (
                      <span className="mt-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-300 text-center animate-pulse">
                        Driver Declined
                      </span>
                    )}
                    {hasPendingCancel && (
                      <span className="mt-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-100 text-amber-900 border border-amber-300 animate-pulse text-center">
                        Cancel Requested
                      </span>
                    )}
                    {b.tripEvents?.some((e: any) => e.type === 'FLEET_APPROVAL_REQUESTED' || e.payloadJson?.requiresFleetApproval) && !b.tripEvents?.some((e: any) => e.type === 'FLEET_APPROVED') && (
                      <span className="mt-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300 animate-pulse text-center">
                        Fleet Check Required
                      </span>
                    )}
                    {b.tripEvents?.some((e: any) => e.type === 'FLEET_APPROVED') && b.advancePaymentStatus === 'PENDING' && (
                      <span className="mt-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-900 border border-emerald-300 text-center">
                        Fleet Approved
                      </span>
                    )}
                    {hasOverrideRequest && (
                      <span className="mt-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300 animate-pulse text-center">
                        Override Requested
                      </span>
                    )}
                  </div>

                  {/* Mobile/Tablet Expanded Bottom Row */}
                  {isExpanded && (
                    <div className="xl:hidden border-t border-slate-100 pt-3 flex items-start justify-between gap-3">
                      <div className="flex-1 min-w-0">
                        {renderDriverContent()}
                      </div>
                      <div className="shrink-0">
                        {renderFareContent(true)}
                      </div>
                    </div>
                  )}

                  {/* Column 5: Assigned Driver (Desktop Only) */}
                  <div className="hidden xl:flex w-full xl:w-40 shrink-0 xl:border-l xl:border-slate-200 xl:pl-4 justify-center flex-col">
                    {renderDriverContent()}
                  </div>

                  {/* Column 6: Fare, Vendor Cost & Actions (Desktop Only) */}
                  <div className="hidden xl:flex w-full xl:w-44 shrink-0 xl:border-l xl:border-slate-200 xl:pl-4 justify-center xl:items-end xl:text-right flex-col">
                    {renderFareContent(false)}
                  </div>
                </div>
              );
            })
          )}

          {/* Pagination Controls */}
          {pagination.totalPages > 1 && (
            <div className="bg-white rounded-2xl border border-slate-200/90 p-4 shadow-2xs flex items-center justify-between mt-3">
              <span className="text-xs text-slate-500 font-medium">
                Showing page {pagination.page} of {pagination.totalPages} ({pagination.totalCount} total bookings)
              </span>
              <div className="flex space-x-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                  className="px-3.5 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 transition"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={page >= pagination.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                  className="px-3.5 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 transition"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Quick View All Images Gallery Modal */}
      {galleryBooking && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 animate-fade-in"
          onClick={() => setGalleryBooking(null)}
        >
          <div
            className="bg-white rounded-2xl max-w-4xl w-full max-h-[92vh] flex flex-col overflow-hidden shadow-2xl border border-slate-200 relative"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="relative px-3.5 py-3 sm:px-5 sm:py-4 border-b border-slate-800 bg-slate-900 text-white pr-12 sm:pr-14">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <IconImage className="w-4 h-4 text-indigo-400 shrink-0" />
                <h3 className="font-extrabold text-xs sm:text-base tracking-tight text-white">
                  Ride Evidence & Inspection Photos
                </h3>
                <span className="px-2 py-0.5 rounded-md bg-indigo-500/30 border border-indigo-400/50 text-indigo-200 font-mono font-bold text-[11px] sm:text-xs whitespace-nowrap">
                  {galleryBooking.humanReadableRef}
                </span>
              </div>
              <p className="text-[10px] sm:text-xs text-slate-400 mt-1 truncate">
                Customer: {galleryBooking.customer?.user?.fullName || 'Customer'} • Driver: {galleryBooking.assignedDriver?.user?.fullName || 'Unassigned'}
              </p>
              {/* Close bar / button pinned at top right */}
              <button
                type="button"
                onClick={() => setGalleryBooking(null)}
                className="absolute top-2.5 right-2.5 sm:top-3.5 sm:right-3.5 w-8 h-8 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white flex items-center justify-center transition shadow-xs focus:outline-none"
                title="Close"
                aria-label="Close modal"
              >
                <IconX className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-3 sm:p-5 overflow-y-auto space-y-4 sm:space-y-5 flex-1">
              {/* Trip Timings & Execution Milestones */}
              {(() => {
                const timings = getTripTimingMilestones(galleryBooking);
                return (
                  <div className="space-y-2 sm:space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5">
                        <IconClock className="w-4 h-4 text-slate-600" />
                        <h4 className="text-[11px] sm:text-xs font-black uppercase tracking-wider text-slate-800">
                          Trip Timings & Execution Milestones
                        </h4>
                      </div>
                      {timings.totalTripDuration && (
                        <span className="text-[10px] sm:text-[11px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded">
                          Total Duration: {timings.totalTripDuration}
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 sm:gap-2.5">
                      {timings.milestones.map((m) => (
                        <div
                          key={m.id}
                          className="bg-white border border-slate-200 rounded-lg p-2 sm:p-2.5 flex flex-col justify-between shadow-2xs"
                        >
                          <div>
                            <span className="text-[11px] font-bold text-slate-900 block leading-tight">
                              {m.label}
                            </span>
                            <span className="text-[9px] text-slate-500 truncate block mt-0.5">
                              {m.sub}
                            </span>
                          </div>

                          <div className="mt-2.5 pt-1.5 border-t border-slate-100 flex items-end justify-between gap-1">
                            <div>
                              <span className="text-xs sm:text-sm font-black font-mono text-slate-900 block">
                                {m.timeStr || '--:--'}
                              </span>
                              {m.extraInfo && (
                                <span className="text-[9px] text-slate-600 font-medium truncate block mt-0.5">
                                  {m.extraInfo}
                                </span>
                              )}
                            </div>

                            {/* Status Icon Arranged Below */}
                            {m.status === 'COMPLETED' ? (
                              <span
                                className="w-5 h-5 rounded-full bg-emerald-100 text-emerald-700 border border-emerald-300 flex items-center justify-center shrink-0 shadow-2xs mb-0.5"
                                title="Completed"
                              >
                                <svg className="w-3 h-3 stroke-[3]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
                                  <polyline points="20 6 9 17 4 12" />
                                </svg>
                              </span>
                            ) : m.status === 'IN_PROGRESS' ? (
                              <span
                                className="w-5 h-5 rounded-full bg-blue-100 text-blue-700 border border-blue-300 flex items-center justify-center shrink-0 shadow-2xs mb-0.5"
                                title="In Progress"
                              >
                                <svg className="w-3 h-3 stroke-[2.5] animate-spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
                                  <path d="M21 12a9 9 0 1 1-6.219-8.56" />
                                </svg>
                              </span>
                            ) : (
                              <span
                                className="w-5 h-5 rounded-full bg-slate-100 text-slate-400 border border-slate-200 flex items-center justify-center shrink-0 mb-0.5"
                                title="Pending"
                              >
                                <span className="w-1.5 h-1.5 rounded-full bg-slate-300" />
                              </span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}

              {/* 1. Pre-Trip Verification & Vehicle Condition (4 Photos) */}
              {(() => {
                const verificationData = getTripVerificationPhotos(galleryBooking);
                const photoGps = galleryPhotoGps;
                return (
                  <div className="space-y-2 sm:space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center space-x-1.5">
                        <IconCar className="w-4 h-4 text-indigo-600 shrink-0" />
                        <h4 className="text-[11px] sm:text-xs font-black uppercase text-slate-800 tracking-wider">
                          Pre-Trip Verification & Vehicle Condition ({verificationData.totalCount} Photos)
                        </h4>
                      </div>
                      <span className="text-[10px] sm:text-[11px] font-bold text-slate-500 whitespace-nowrap">
                        {verificationData.uploadedCount} of {verificationData.totalCount} Uploaded
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-2.5">
                      {verificationData.photos.map((item, idx) => {
                        const photoUrl = item.url;
                        const gps = photoGps.inspection[idx] || null;
                        return (
                          <div
                            key={item.key}
                            className="bg-slate-50 border border-slate-200 rounded-xl p-2 sm:p-2.5 flex flex-col items-center text-center shadow-2xs"
                          >
                            <span className="text-[11px] sm:text-xs font-bold text-slate-800 leading-tight">{item.label}</span>
                            <span className="text-[9px] sm:text-[10px] text-slate-500 mb-1.5 truncate max-w-full">{item.sub}</span>
                            {photoUrl ? (
                              <>
                                <div
                                  onClick={() =>
                                    setPreviewImage({
                                      url: resolveImageUrl(photoUrl),
                                      title: `${galleryBooking.humanReadableRef} — ${item.label}`,
                                    })
                                  }
                                  className="w-full h-24 sm:h-32 bg-slate-200 rounded-lg border border-emerald-300 overflow-hidden cursor-pointer relative group shadow-inner"
                                >
                                  <img
                                    src={resolveImageUrl(photoUrl)}
                                    alt={item.label}
                                    className="w-full h-full object-cover group-hover:scale-105 transition"
                                    onError={(e) => handleAdminImageError(e, photoUrl)}
                                  />
                                  <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition text-white text-[11px] font-bold">
                                    Click to Zoom
                                  </div>
                                  <div className="absolute bottom-1 right-1 bg-emerald-600/90 text-white text-[9px] font-bold px-1.5 py-0.5 rounded shadow-xs">
                                    ✓ Verified
                                  </div>
                                </div>
                                {gps && (() => {
                                  const resolvedLoc = getResolvedPhotoAddress(gps, galleryResolvedAddrs);
                                  return (
                                    <a
                                      href={gps.mapsUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      title={`Open exact GPS location on Google Maps (${resolvedLoc} • ${gps.label})`}
                                      className="mt-1.5 w-full flex items-center justify-center gap-1 px-1.5 py-1 rounded-md bg-blue-50 hover:bg-blue-100 border border-blue-200 text-[9px] sm:text-[10px] font-semibold text-blue-700 transition truncate"
                                    >
                                      <span className="shrink-0">📍</span>
                                      <span className="truncate">{resolvedLoc}{gps.time ? ` • ${gps.time}` : ''}</span>
                                    </a>
                                  );
                                })()}
                              </>
                            ) : (
                              <div className="w-full h-24 sm:h-32 bg-slate-100 rounded-lg border border-dashed border-slate-300 flex flex-col items-center justify-center text-[11px] text-slate-400 p-2">
                                <IconImage className="w-5 h-5 text-slate-300 mb-1" />
                                <span>Not Captured</span>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              {/* 2. Odometer Readings & Verification */}
              {(() => {
                const photoGps = galleryPhotoGps;
                return (
              <div className="space-y-2.5 sm:space-y-3 pt-3 sm:pt-4 border-t border-slate-200">
                <div className="flex items-center space-x-1.5">
                  <IconClock className="w-4 h-4 text-indigo-600 shrink-0" />
                  <h4 className="text-[11px] sm:text-xs font-black uppercase text-slate-800 tracking-wider">
                    Odometer Verification Evidence
                  </h4>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-4">
                  {/* Starting Odometer */}
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5 sm:p-3.5 shadow-2xs">
                    <div className="flex justify-between items-center mb-1.5">
                      <span className="text-xs font-bold text-slate-700">Starting Odometer</span>
                      <span className="text-xs sm:text-sm font-mono font-black text-emerald-700">
                        {galleryBooking.startingOdometer ? `${galleryBooking.startingOdometer} KM` : 'N/A'}
                      </span>
                    </div>
                    {galleryBooking.startingOdometerImagePath ? (
                      <>
                        <div
                          onClick={() =>
                            setPreviewImage({
                              url: resolveImageUrl(galleryBooking.startingOdometerImagePath),
                              title: `${galleryBooking.humanReadableRef} — Starting Odometer (${galleryBooking.startingOdometer || 'N/A'} KM)`,
                            })
                          }
                          className="w-full h-28 sm:h-40 bg-slate-200 rounded-lg border border-slate-300 overflow-hidden cursor-pointer relative group shadow-inner"
                        >
                          <img
                            src={resolveImageUrl(galleryBooking.startingOdometerImagePath)}
                            alt="Starting Odometer"
                            className="w-full h-full object-cover group-hover:scale-105 transition"
                            onError={(e) => handleAdminImageError(e, galleryBooking.startingOdometerImagePath)}
                          />
                          <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition text-white text-xs font-bold">
                            Click to Zoom
                          </div>
                        </div>
                        {photoGps.startOdometer && (() => {
                          const resolvedLoc = getResolvedPhotoAddress(photoGps.startOdometer, galleryResolvedAddrs);
                          return (
                            <a
                              href={photoGps.startOdometer.mapsUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              title={`Open exact GPS location on Google Maps (${resolvedLoc} • ${photoGps.startOdometer.label})`}
                              className="mt-2 flex items-center gap-1.5 px-2 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-[10px] sm:text-[11px] font-semibold text-emerald-800 transition"
                            >
                              <span className="shrink-0">📍</span>
                              <span className="truncate">
                                {resolvedLoc}
                                {photoGps.startOdometer.time ? ` • ${photoGps.startOdometer.time}` : ''}
                              </span>
                            </a>
                          );
                        })()}
                      </>
                    ) : (
                      <div className="w-full h-20 sm:h-28 bg-slate-100 rounded-lg border border-dashed border-slate-300 flex items-center justify-center text-xs text-slate-400">
                        No Starting Photo Uploaded
                      </div>
                    )}
                  </div>

                  {/* Final Odometer */}
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5 sm:p-3.5 shadow-2xs">
                    <div className="flex justify-between items-center mb-1.5">
                      <span className="text-xs font-bold text-slate-700">Final Odometer</span>
                      <span className="text-xs sm:text-sm font-mono font-black text-indigo-700">
                        {galleryBooking.finalOdometer ? `${galleryBooking.finalOdometer} KM` : 'N/A'}
                      </span>
                    </div>
                    {galleryBooking.finalOdometerImagePath ? (
                      <>
                        <div
                          onClick={() =>
                            setPreviewImage({
                              url: resolveImageUrl(galleryBooking.finalOdometerImagePath),
                              title: `${galleryBooking.humanReadableRef} — Final Odometer (${galleryBooking.finalOdometer || 'N/A'} KM)`,
                            })
                          }
                          className="w-full h-28 sm:h-40 bg-slate-200 rounded-lg border border-slate-300 overflow-hidden cursor-pointer relative group shadow-inner"
                        >
                          <img
                            src={resolveImageUrl(galleryBooking.finalOdometerImagePath)}
                            alt="Final Odometer"
                            className="w-full h-full object-cover group-hover:scale-105 transition"
                            onError={(e) => handleAdminImageError(e, galleryBooking.finalOdometerImagePath)}
                          />
                          <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition text-white text-xs font-bold">
                            Click to Zoom
                          </div>
                        </div>
                        {photoGps.finalOdometer && (() => {
                          const resolvedLoc = getResolvedPhotoAddress(photoGps.finalOdometer, galleryResolvedAddrs);
                          return (
                            <a
                              href={photoGps.finalOdometer.mapsUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              title={`Open exact GPS location on Google Maps (${resolvedLoc} • ${photoGps.finalOdometer.label})`}
                              className="mt-2 flex items-center gap-1.5 px-2 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-[10px] sm:text-[11px] font-semibold text-indigo-800 transition"
                            >
                              <span className="shrink-0">📍</span>
                              <span className="truncate">
                                {resolvedLoc}
                                {photoGps.finalOdometer.time ? ` • ${photoGps.finalOdometer.time}` : ''}
                              </span>
                            </a>
                          );
                        })()}
                      </>
                    ) : (
                      <div className="w-full h-20 sm:h-28 bg-slate-100 rounded-lg border border-dashed border-slate-300 flex items-center justify-center text-xs text-slate-400">
                        No Final Photo Uploaded
                      </div>
                    )}
                  </div>
                </div>
              </div>
                );
              })()}

              {/* Driver Trip Completion, Additional Expenses & Payment Summary */}
              {(() => {
                const comp = getDriverCompletionSummary(galleryBooking);
                if (!comp.isCompleted) return null;
                const badgeCls =
                  comp.paymentTone === 'emerald'
                    ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                    : comp.paymentTone === 'sky'
                    ? 'bg-sky-100 text-sky-900 border-sky-300'
                    : 'bg-amber-100 text-amber-900 border-amber-300';

                return (
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 sm:p-4 space-y-2.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200">
                      <span className="font-extrabold text-slate-900 uppercase tracking-wider text-[11px]">
                        Trip Completion, Expenses & Payment Summary
                      </span>
                      <span className={`px-2 py-0.5 rounded-md border text-[10.5px] font-black uppercase ${badgeCls}`}>
                        {comp.paymentBadgeLabel}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                      <div className="bg-white rounded-lg p-2 border border-slate-200">
                        <span className="text-[10px] text-slate-500 font-semibold block">Actual Distance</span>
                        <span className="font-mono font-bold text-slate-900">
                          {comp.actualDistanceKm !== null ? `${comp.actualDistanceKm} KM` : 'N/A'}
                        </span>
                      </div>
                      <div className="bg-white rounded-lg p-2 border border-slate-200">
                        <span className="text-[10px] text-slate-500 font-semibold block">Waiting Time</span>
                        <span className="font-mono font-bold text-slate-900">
                          {comp.waitingMinutes > 0 ? `${comp.waitingMinutes} mins` : '0 mins'}
                        </span>
                      </div>
                      <div className="bg-white rounded-lg p-2 border border-slate-200">
                        <span className="text-[10px] text-slate-500 font-semibold block">Driver Extras</span>
                        <span className="font-mono font-bold text-amber-800">
                          +₹{comp.totalExtras.toFixed(2)}
                        </span>
                      </div>
                      <div className="bg-white rounded-lg p-2 border border-slate-200">
                        <span className="text-[10px] text-slate-500 font-semibold block">Final Trip Total</span>
                        <span className="font-mono font-extrabold text-slate-900">
                          ₹{comp.exactGrandTotal.toFixed(2)}
                        </span>
                      </div>
                    </div>

                    {comp.expenseItems.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {comp.expenseItems.map((item) => (
                          <span
                            key={item.key}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white border border-slate-200 text-[11px] font-semibold text-slate-800"
                          >
                            <span>{item.label}:</span>
                            <span className="font-mono font-bold text-amber-800">₹{item.amount.toFixed(2)}</span>
                          </span>
                        ))}
                      </div>
                    ) : (
                      <span className="text-[11px] text-slate-500 block">
                        No additional toll, airport, parking, or permit charges entered.
                      </span>
                    )}
                  </div>
                );
              })()}
            </div>

            {/* Modal Footer - Arranged neatly below all content */}
            <div className="px-3 py-2.5 sm:px-5 sm:py-3.5 border-t border-slate-200 bg-slate-50 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2">
              <span className="text-[10px] sm:text-xs text-slate-500 text-center sm:text-left">
                All photos are timestamped and geotagged for audit security.
              </span>
              <button
                type="button"
                onClick={() => {
                  const id = galleryBooking.id;
                  setGalleryBooking(null);
                  handleOpenDrawer(id);
                }}
                className="w-full sm:w-auto px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-xl shadow-xs transition text-center whitespace-nowrap"
              >
                Open Full Ride Details
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Fullscreen Photo Lightbox Modal */}
      {previewImage && (
        <div
          className="fixed inset-0 z-[70] bg-black/85 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 animate-fade-in"
          onClick={() => setPreviewImage(null)}
        >
          <div
            className="bg-slate-900 border border-slate-700 rounded-2xl max-w-3xl w-full overflow-hidden shadow-2xl relative"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="relative px-3.5 py-3 sm:px-4 sm:py-3 border-b border-slate-800 flex items-center text-white pr-12">
              <IconImage className="w-4 h-4 text-indigo-400 shrink-0 mr-2" />
              <span className="font-bold text-xs sm:text-sm truncate">{previewImage.title}</span>
              <button
                type="button"
                onClick={() => setPreviewImage(null)}
                className="absolute top-2.5 right-2.5 w-7 h-7 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white flex items-center justify-center transition"
                title="Close"
                aria-label="Close preview"
              >
                <IconX className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="p-2 sm:p-4 bg-black flex items-center justify-center max-h-[80vh]">
              <img
                src={previewImage.url}
                alt={previewImage.title}
                className="max-h-[75vh] w-auto max-w-full object-contain rounded-lg"
                onError={(e) => handleAdminImageError(e, previewImage.url)}
              />
            </div>
          </div>
        </div>
      )}

      {/* Modals & Slide-out Drawers */}
      <CreateBookingModal
        isOpen={isCreateBookingOpen}
        onClose={() => setIsCreateBookingOpen(false)}
        onSuccess={() => {
          setIsCreateBookingOpen(false);
          fetchBookings();
        }}
      />

      <BookingDetailDrawer
        bookingId={selectedBookingId}
        isOpen={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        onOpenDispatch={(id, ref) => handleOpenDispatch(id, ref)}
        onOpenOtpOverride={(id, ref) => handleOpenOtpOverride(id, ref)}
        onRefresh={fetchBookings}
      />

      {dispatchBooking && (
        <BroadcastDispatchModal
          bookingId={dispatchBooking.id}
          bookingRef={dispatchBooking.ref}
          isOpen={dispatchModalOpen}
          onClose={() => {
            setDispatchModalOpen(false);
            setDispatchBooking(null);
          }}
          onSuccess={fetchBookings}
        />
      )}

      {editingBooking && (
        <EditBookingModal
          booking={editingBooking}
          onClose={() => setEditingBooking(null)}
          onSuccess={fetchBookings}
        />
      )}

      {otpBooking && (
        <OtpOverrideModal
          bookingId={otpBooking.id}
          bookingRef={otpBooking.ref}
          isOpen={otpModalOpen}
          onClose={() => {
            setOtpModalOpen(false);
            setOtpBooking(null);
          }}
          onSuccess={fetchBookings}
        />
      )}
    </div>
  );
}
