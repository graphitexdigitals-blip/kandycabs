'use client';

import React, { useState, useEffect, useRef, useMemo } from 'react';
import dynamic from 'next/dynamic';
import { BookingStatus, PaymentStatus, calculateTripChauffeurAllowance } from '@kandy-cabs/shared';
import { adminWsClient } from '@/lib/wsClient';
import { reverseGeocodeLocation } from '@/lib/geocoding';
import { useResolvedPhotoAddresses, getResolvedPhotoAddress } from '@/lib/useResolvedPhotoLocations';
import { calculateGeoDistanceKm } from '@/lib/locations';
import {
  parseIntermediateStops,
  getBookingMetadata,
  getTripVerificationPhotos,
  getPhotoGpsLocations,
  getTripTimingMilestones,
  formatPickupDateTime,
  isBookingMissed,
  getDriverCompletionSummary,
} from '@/lib/bookingHelpers';
import { resolveImageUrl, handleAdminImageError } from '@/lib/resolveImageUrl';
import {
  IconX,
  IconMap,
  IconPinPickup,
  IconBuilding,
  IconUsers,
  IconPackage,
  IconPaw,
  IconPlane,
  IconMail,
  IconRadio,
  IconKey,
  IconImage,
  IconCash,
  IconPayments,
  IconAlert,
  IconCar,
  IconCalendar,
  IconMapPin,
  IconClock,
} from '@/components/Icons';

const BookingRouteMap = dynamic(() => import('./BookingRouteMap'), {
  ssr: false,
  loading: () => (
    <div className="p-4 rounded-xl border border-slate-200 bg-white text-xs text-slate-500 text-center">
      Loading trip route map...
    </div>
  ),
});

interface BookingDetailDrawerProps {
  bookingId: string | null;
  isOpen: boolean;
  onClose: () => void;
  onOpenDispatch: (bookingId: string, bookingRef: string) => void;
  onOpenOtpOverride: (bookingId: string, bookingRef: string) => void;
  onRefresh: () => void;
}

export function BookingDetailDrawer({
  bookingId,
  isOpen,
  onClose,
  onOpenDispatch,
  onOpenOtpOverride,
  onRefresh,
}: BookingDetailDrawerProps) {
  const [data, setData] = useState<any>(null);
  const [trackingPoints, setTrackingPoints] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [togglingPhone, setTogglingPhone] = useState(false);
  const [isPhoneReleased, setIsPhoneReleased] = useState<boolean>(false);
  const [driverLocationName, setDriverLocationName] = useState<string>('');
  const [driverAllowanceVal, setDriverAllowanceVal] = useState<string>('0');
  const [driverPayeeVal, setDriverPayeeVal] = useState<string>('0');
  const [driverPayStatus, setDriverPayStatus] = useState<string>('PENDING');
  const [kmRateVal, setKmRateVal] = useState<string>('13');
  const [packageBaseVal, setPackageBaseVal] = useState<string>('1000');
  const [extraKmRateVal, setExtraKmRateVal] = useState<string>('15');
  const [extraHrRateVal, setExtraHrRateVal] = useState<string>('150');
  const [nightChargeVal, setNightChargeVal] = useState<string>('0');
  const [driverPayError, setDriverPayError] = useState<string | null>(null);
  const [driverPayNotice, setDriverPayNotice] = useState<string | null>(null);
  const [postWithdrawalPrompt, setPostWithdrawalPrompt] = useState<{
    message: string;
    proposedDelta: number;
    projectedRawWithdrawableBalance: number;
  } | null>(null);
  const [savingDriverPay, setSavingDriverPay] = useState<boolean>(false);
  const [approvingFleet, setApprovingFleet] = useState<boolean>(false);
  const [cancellingBooking, setCancellingBooking] = useState<boolean>(false);
  const [acceptingCancellation, setAcceptingCancellation] = useState<boolean>(false);
  const [previewImage, setPreviewImage] = useState<{ url: string; title: string } | null>(null);
  const [togglingPayLater, setTogglingPayLater] = useState<boolean>(false);
  const [showRecordPaymentModal, setShowRecordPaymentModal] = useState<boolean>(false);
  const [recordPaymentMethod, setRecordPaymentMethod] = useState<'UPI_QR' | 'CASH' | 'NET_BANKING'>('UPI_QR');
  const [recordPaymentTxnRef, setRecordPaymentTxnRef] = useState<string>('');
  const [recordPaymentNotes, setRecordPaymentNotes] = useState<string>('');
  const [recordingPayment, setRecordingPayment] = useState<boolean>(false);
  const [showDrawerRefundModal, setShowDrawerRefundModal] = useState<boolean>(false);
  const [drawerRefundAmount, setDrawerRefundAmount] = useState<string>('');
  const [drawerRefundMethod, setDrawerRefundMethod] = useState<string>('UPI');
  const [drawerRefundTxnRef, setDrawerRefundTxnRef] = useState<string>('');
  const [drawerRefundNotes, setDrawerRefundNotes] = useState<string>('');
  const [processingDrawerRefund, setProcessingDrawerRefund] = useState<boolean>(false);
  const [waivingDrawerFee, setWaivingDrawerFee] = useState<boolean>(false);
  const isTogglingPhoneRef = useRef<boolean>(false);
  const lastPhoneToggledAtRef = useRef<number>(0);

  const handleAcceptDriverCancellation = async (bId: string) => {
    if (!confirm('Are you sure you want to accept this driver cancellation request? The driver will be unassigned and the ride will become available for re-dispatch.')) return;
    setAcceptingCancellation(true);
    try {
      const res = await fetch(`/api/admin/bookings/${bId}/accept-cancellation`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const resData = await res.json();
      if (res.ok && resData.success) {
        alert(resData.message || 'Driver cancellation accepted successfully.');
        fetchDetail(bId);
        onRefresh();
      } else {
        alert(resData.message || 'Failed to accept driver cancellation');
      }
    } catch (err: any) {
      alert('Error accepting cancellation: ' + (err.message || 'Network error'));
    } finally {
      setAcceptingCancellation(false);
    }
  };

  const fetchDetail = async (id: string) => {
    setLoading(true);
    try {
      const [resDetail, resTrack] = await Promise.all([
        fetch(`/api/admin/bookings/${id}?_t=${Date.now()}`, { cache: 'no-store' }),
        fetch(`/api/admin/bookings/${id}/tracking?_t=${Date.now()}`, { cache: 'no-store' }),
      ]);

      if (resDetail.ok) {
        const json = await resDetail.json();
        setData(json);
        const b = json.booking;
        const tariff = json.driverTariff;
        const logs = Array.isArray(json.auditLogs) ? json.auditLogs : [];
        const hasAdminPayoutEdit = logs.some(
          (l: any) =>
            l.action === 'ADMIN_UPDATE_DRIVER_PAYMENT' ||
            l.action === 'ADMIN_POST_WITHDRAWAL_ADJUSTMENT'
        );

        if (b) {
          setIsPhoneReleased(Boolean(b.customerPhoneReleased));
          setDriverPayError(null);
          setPostWithdrawalPrompt(null);

          // Always populate editable Pricing & Tariffs rate fields from live Pricing & Tariffs
          if (tariff) {
            setKmRateVal(String(tariff.driverBaseRatePerKm ?? 13));
            setPackageBaseVal(String(tariff.driverPackageBasePrice ?? 1000));
            setExtraKmRateVal(String(tariff.driverExtraKmRate ?? 15));
            setExtraHrRateVal(String(tariff.driverExtraHourRate ?? 150));
            setNightChargeVal(String(tariff.appliedNightCharge ?? 0));
          } else {
            setKmRateVal('13');
            setExtraKmRateVal('15');
            setExtraHrRateVal('150');
            setNightChargeVal('0');
          }

          let bata = 0;
          if (b.driverAllowance !== undefined && b.driverAllowance !== null && !isNaN(Number(b.driverAllowance))) {
            bata = Number(b.driverAllowance);
          } else if (tariff) {
            bata = Number(tariff.computedDriverAllowance || 0);
          } else {
            const policy = calculateTripChauffeurAllowance({
              tripType: b.tripType,
              category: b.vehicle?.category || 'SEDAN',
              scheduledAt: b.scheduledAt,
              durationDays: b.durationDays || 1,
            });
            bata = policy.totalAllowance;
          }
          setDriverAllowanceVal(String(bata));

          const distance = Number(b.distanceKm) || 0;
          const fallbackComputed = Math.round(distance * 13);
          const autoTariffVendor = tariff ? Number(tariff.computedVendorCost || 0) : fallbackComputed;
          const hasSavedVendor =
            b.driverPayeeAmount !== undefined &&
            b.driverPayeeAmount !== null &&
            (hasAdminPayoutEdit || Number(b.driverPayeeAmount) > 0);
          const initialVendor = hasSavedVendor ? Number(b.driverPayeeAmount) : autoTariffVendor;

          setDriverPayeeVal(String(initialVendor));
          setDriverPayStatus(b.driverPaymentStatus || 'PENDING');
        }
        const drv = json.booking?.assignedDriver;
        if (drv?.currentLat && drv?.currentLng) {
          reverseGeocodeLocation(drv.currentLat, drv.currentLng).then(setDriverLocationName);
        }
      }
      if (resTrack.ok) {
        const jsonTrack = await resTrack.json();
        setTrackingPoints(jsonTrack.points || []);
      }
    } catch (err) {
      console.error('Failed to load booking details:', err);
    } finally {
      setLoading(false);
    }
  };

  const [updatingAdvance, setUpdatingAdvance] = useState(false);

  const handleUpdateAdvanceStatus = async (status: 'PAID' | 'PENDING') => {
    if (!booking) return;
    setUpdatingAdvance(true);
    try {
      const res = await fetch(`/api/admin/bookings/${booking.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ advancePaymentStatus: status }),
      });
      if (res.ok) {
        await fetchDetail(booking.id);
        onRefresh();
      }
    } catch (err) {
      console.error('Failed to update advance payment status:', err);
    } finally {
      setUpdatingAdvance(false);
    }
  };

  const computeVendorFromRates = (overrides?: {
    pkgBase?: string;
    kmRate?: string;
    extraKmRate?: string;
    extraHrRate?: string;
    nightCharge?: string;
  }) => {
    const tariff = data?.driverTariff;
    const isLocalTrip = Boolean(tariff?.isLocal || String(booking?.tripType || '').toUpperCase() === 'LOCAL');
    const pkgBaseNum = Math.max(0, parseFloat(overrides?.pkgBase ?? packageBaseVal) || 0);
    const kmRateNum = Math.max(0, parseFloat(overrides?.kmRate ?? kmRateVal) || 0);
    const exKmRateNum = Math.max(0, parseFloat(overrides?.extraKmRate ?? extraKmRateVal) || 0);
    const exHrRateNum = Math.max(0, parseFloat(overrides?.extraHrRate ?? extraHrRateVal) || 0);
    const nightNum = Math.max(0, parseFloat(overrides?.nightCharge ?? nightChargeVal) || 0);

    const extraKm = Number(tariff?.extraKm || 0);
    const extraHrs = Number(tariff?.extraHours || 0);

    if (isLocalTrip) {
      return Math.round(pkgBaseNum + extraKm * exKmRateNum + extraHrs * exHrRateNum + nightNum);
    }
    const baseKm =
      extraKm > 0
        ? Number(tariff?.includedKm || 0)
        : Number(tariff?.billableKm || booking?.distanceKm || 0);
    return Math.round(baseKm * kmRateNum + extraKm * exKmRateNum + nightNum);
  };

  const handleApplyLiveTariff = () => {
    const tariff = data?.driverTariff;
    if (!tariff) return;
    setKmRateVal(String(tariff.driverBaseRatePerKm ?? 13));
    setPackageBaseVal(String(tariff.driverPackageBasePrice ?? 1000));
    setExtraKmRateVal(String(tariff.driverExtraKmRate ?? 15));
    setExtraHrRateVal(String(tariff.driverExtraHourRate ?? 150));
    setNightChargeVal(String(tariff.appliedNightCharge ?? 0));
    setDriverAllowanceVal(String(tariff.computedDriverAllowance ?? 0));
    setDriverPayeeVal(String(tariff.computedVendorCost ?? 0));
    setDriverPayError(null);
    setPostWithdrawalPrompt(null);
    setDriverPayNotice(
      `Loaded from Pricing & Tariffs: Vendor ₹${tariff.computedVendorCost} + Bata ₹${tariff.computedDriverAllowance} = ₹${tariff.computedTotalDriverEarning}`
    );
  };

  const handleSaveDriverPayment = async (allowPostWithdrawalAdjustment = false) => {
    if (!booking) return;
    setSavingDriverPay(true);
    setDriverPayError(null);
    setDriverPayNotice(null);
    try {
      const nextVendor = Math.max(0, parseFloat(driverPayeeVal) || 0);
      const nextBata = Math.max(0, parseFloat(driverAllowanceVal) || 0);
      const res = await fetch(`/api/admin/bookings/${booking.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          driverAllowance: nextBata,
          driverPayeeAmount: nextVendor,
          driverPaymentStatus: driverPayStatus,
          allowPostWithdrawalAdjustment,
        }),
      });
      const resJson = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (resJson?.code === 'FULL_AMOUNT_WITHDRAWN') {
          setDriverPayError(resJson.message || 'Full amount already withdrawn by driver — unable to update.');
          setPostWithdrawalPrompt({
            message: resJson.message,
            proposedDelta: Number(resJson.proposedDelta || 0),
            projectedRawWithdrawableBalance: Number(resJson.projectedRawWithdrawableBalance || 0),
          });
        } else {
          setDriverPayError(resJson?.message || 'Failed to update driver payout details');
        }
        return;
      }

      setPostWithdrawalPrompt(null);
      const delta = Number(resJson?.payoutDelta || 0);
      const walletAfter = resJson?.walletState;
      if (allowPostWithdrawalAdjustment && delta !== 0 && walletAfter) {
        const bal = Number(walletAfter.rawWithdrawableBalance ?? 0);
        setDriverPayNotice(
          delta > 0
            ? `Updated: +₹${delta.toLocaleString('en-IN')} added to Driver Wallet & My Trips (Wallet: ₹${bal.toLocaleString('en-IN')}).`
            : `Updated: ₹${Math.abs(delta).toLocaleString('en-IN')} deducted in Driver Wallet & My Trips (Wallet: ${
                bal < 0 ? `-₹${Math.abs(bal).toLocaleString('en-IN')}` : `₹${bal.toLocaleString('en-IN')}`
              }).`
        );
      } else {
        setDriverPayNotice('Driver payout updated and synced to Driver Wallet & My Trips.');
      }

      await fetchDetail(booking.id);
      onRefresh();
    } catch (err: any) {
      console.error('Failed to update driver payment details:', err);
      setDriverPayError(err?.message || 'Network error while updating driver payout');
    } finally {
      setSavingDriverPay(false);
    }
  };

  const handleApproveFleet = async () => {
    if (!booking) return;
    if (!window.confirm(`Approve fleet availability for booking ${booking.humanReadableRef}? Customer will be notified to pay their advance.`)) {
      return;
    }
    setApprovingFleet(true);
    try {
      const res = await fetch(`/api/admin/bookings/${booking.id}/approve-fleet`, {
        method: 'POST',
      });
      const data = await res.json();
      if (data.success) {
        alert(data.message || 'Fleet availability approved successfully!');
        fetchDetail(booking.id);
        onRefresh();
      } else {
        alert(data.message || 'Failed to approve fleet availability');
      }
    } catch (e: any) {
      alert(e.message || 'Network error');
    } finally {
      setApprovingFleet(false);
    }
  };

  useEffect(() => {
    if (isOpen && bookingId) {
      fetchDetail(bookingId);
      const unsubBooking = adminWsClient.subscribeBooking(bookingId);
      const unsubLoc = adminWsClient.on('DRIVER_LOCATION', (loc: any) => {
        if (!loc || (loc.bookingId && loc.bookingId !== bookingId)) return;
        if (typeof loc.lat !== 'number' || typeof loc.lng !== 'number') return;
        setTrackingPoints((prev) => [
          {
            id: `ws-${loc.timestamp || Date.now()}`,
            lat: loc.lat,
            lng: loc.lng,
            recordedAt: new Date(loc.timestamp || Date.now()).toISOString(),
          },
          ...prev.slice(0, 29),
        ]);
      });
      const unsubStatus = adminWsClient.on('BOOKING_STATUS', (ev: any) => {
        if (ev?.bookingId === bookingId) {
          fetchDetail(bookingId);
        }
      });
      return () => {
        unsubBooking();
        unsubLoc();
        unsubStatus();
      };
    } else {
      setData(null);
      setTrackingPoints([]);
    }
  }, [isOpen, bookingId]);

  const booking = data?.booking;
  const chauffeurCalc = useMemo(() => {
    if (!booking) return null;
    return calculateTripChauffeurAllowance({
      tripType: booking.tripType,
      category: booking.vehicle?.category || 'SEDAN',
      scheduledAt: booking.scheduledAt,
      durationDays: booking.durationDays || 1,
    });
  }, [booking]);

  const isPayLater = useMemo(() => {
    if (!booking) return false;
    if (booking.isPayLater || booking.customerPaysLater) return true;
    if (Array.isArray(booking.tripEvents)) {
      const payLaterEvent = booking.tripEvents.find(
        (e: any) => e.type === 'CUSTOMER_PAY_LATER' || e.type === 'CUSTOMER_PAY_LATER_REVERTED'
      );
      if (payLaterEvent) {
        return payLaterEvent.type === 'CUSTOMER_PAY_LATER';
      }
    }
    return false;
  }, [booking]);

  const [nearbyActiveDrivers, setNearbyActiveDrivers] = useState<any[]>([]);

  // On-demand single fetch of online drivers when opening a non-completed booking (zero polling)
  useEffect(() => {
    if (!isOpen || !booking?.id) {
      setNearbyActiveDrivers([]);
      return;
    }
    const isTerminal =
      booking.status === BookingStatus.TRIP_COMPLETED || booking.status === BookingStatus.CANCELLED;
    if (isTerminal || typeof booking.pickupLat !== 'number' || typeof booking.pickupLng !== 'number') {
      setNearbyActiveDrivers([]);
      return;
    }
    let cancelled = false;
    fetch('/api/admin/drivers/online?onlineOnly=true')
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (!cancelled && json && Array.isArray(json.drivers)) {
          setNearbyActiveDrivers(json.drivers);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isOpen, booking?.id, booking?.status, booking?.pickupLat, booking?.pickupLng]);

  const drawerNearbyStats = useMemo(() => {
    if (!isOpen || typeof booking?.pickupLat !== 'number' || typeof booking?.pickupLng !== 'number') return null;
    const isTerminal =
      booking.status === BookingStatus.TRIP_COMPLETED || booking.status === BookingStatus.CANCELLED;
    if (isTerminal) return null;
    const FRESH_MS = 5 * 60 * 1000;
    const now = Date.now();
    const list = nearbyActiveDrivers
      .filter((d: any) => {
        if (!d?.onlineStatus) return false;
        if (typeof d.currentLat !== 'number' || typeof d.currentLng !== 'number') return false;
        if (!d.lastPingAt) return false;
        const ts = new Date(d.lastPingAt).getTime();
        return !isNaN(ts) && now - ts <= FRESH_MS;
      })
      .map((d: any) => ({
        driver: d,
        km: Math.round(calculateGeoDistanceKm(booking.pickupLat, booking.pickupLng, d.currentLat, d.currentLng) * 10) / 10,
      }))
      .sort((a, b) => a.km - b.km);
    return {
      within5: list.filter((x) => x.km <= 5).length,
      within15: list.filter((x) => x.km <= 15).length,
      within30: list.filter((x) => x.km <= 30).length,
      nearest: list.slice(0, 4),
    };
  }, [isOpen, booking?.pickupLat, booking?.pickupLng, booking?.status, nearbyActiveDrivers]);

  const photoGps = useMemo(() => getPhotoGpsLocations(booking), [booking]);
  const resolvedPhotoAddrs = useResolvedPhotoAddresses([
    ...photoGps.inspection,
    photoGps.startOdometer,
    photoGps.finalOdometer,
  ]);

  if (!isOpen || !bookingId) return null;

  const auditLogs = data?.auditLogs || [];
  const assignedDriver = booking?.assignedDriver;
  const bookingMeta = getBookingMetadata(booking);
  const verificationData = getTripVerificationPhotos(booking);
  const timingData = getTripTimingMilestones(booking);
  const pickupTiming = formatPickupDateTime(booking?.scheduledAt || booking?.createdAt);
  const bookedTiming = formatPickupDateTime(booking?.createdAt);

  const cancelEvent = booking?.tripEvents?.find((e: any) => e.type === 'BOOKING_CANCELLED');
  const cancelEventData = cancelEvent?.payloadJson
    ? (typeof cancelEvent.payloadJson === 'string' ? JSON.parse(cancelEvent.payloadJson) : cancelEvent.payloadJson)
    : null;

  const refundEvent = booking?.tripEvents?.find((e: any) => e.type === 'CANCELLATION_REFUND_PROCESSED');
  const refundEventData = refundEvent?.payloadJson
    ? (typeof refundEvent.payloadJson === 'string' ? JSON.parse(refundEvent.payloadJson) : refundEvent.payloadJson)
    : null;

  const feeWaivedEvent = booking?.tripEvents?.find((e: any) => e.type === 'CANCELLATION_FEE_WAIVED');
  const isFeeWaived = Boolean(cancelEventData?.waiveCharge || feeWaivedEvent);
  const cancellationCharge = isFeeWaived ? 0 : Number(cancelEventData?.cancellationCharge ?? 0);
  const advancePaid = Number(cancelEventData?.advancePaid ?? booking?.advanceAmount ?? 0);
  const refundDue = Math.max(0, isFeeWaived ? advancePaid : (cancelEventData?.refundAmount != null ? Number(cancelEventData.refundAmount) : advancePaid - cancellationCharge));
  const isRefundDone = Boolean(refundEventData || booking?.advancePaymentStatus === 'REFUNDED');

  const handleDrawerWaiveFee = async () => {
    if (!booking || waivingDrawerFee) return;
    if (!window.confirm(`Waive the cancellation charge for booking ${booking.humanReadableRef}?\n\nThis will remove the ₹${cancellationCharge} fee and allow a 100% full advance refund of ₹${advancePaid} to the customer.`)) {
      return;
    }
    setWaivingDrawerFee(true);
    try {
      const res = await fetch(`/api/admin/bookings/${booking.id}/refund`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'WAIVE_CANCELLATION_FEE' }),
      });
      const data = await res.json();
      if (data.success) {
        alert(data.message || 'Cancellation fee waived successfully!');
        fetchDetail(booking.id);
        onRefresh();
      } else {
        alert(data.message || 'Failed to waive fee');
      }
    } catch (e: any) {
      alert(e.message || 'Error waiving cancellation fee');
    } finally {
      setWaivingDrawerFee(false);
    }
  };

  const handleOpenDrawerRefundModal = () => {
    setDrawerRefundAmount(String(refundDue));
    setDrawerRefundMethod('UPI');
    setDrawerRefundTxnRef('');
    setDrawerRefundNotes('');
    setShowDrawerRefundModal(true);
  };

  const handleDrawerProcessRefund = async () => {
    if (!booking || processingDrawerRefund) return;
    const numAmt = parseFloat(drawerRefundAmount);
    if (isNaN(numAmt) || numAmt <= 0) {
      alert('Please enter a valid refund amount');
      return;
    }
    setProcessingDrawerRefund(true);
    try {
      const res = await fetch(`/api/admin/bookings/${booking.id}/refund`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'RECORD_REFUND',
          refundAmount: numAmt,
          refundMethod: drawerRefundMethod,
          refundTxnRef: drawerRefundTxnRef.trim(),
          notes: drawerRefundNotes.trim(),
        }),
      });
      const data = await res.json();
      if (data.success) {
        alert(data.message || 'Customer refund recorded successfully!');
        setShowDrawerRefundModal(false);
        fetchDetail(booking.id);
        onRefresh();
      } else {
        alert(data.message || 'Failed to record refund');
      }
    } catch (e: any) {
      alert(e.message || 'Error processing refund');
    } finally {
      setProcessingDrawerRefund(false);
    }
  };

  const handleAdminCancelBooking = async () => {
    if (!booking || cancellingBooking) return;
    const reason = window.prompt(
      `Cancel booking ${booking.humanReadableRef}?\n\nEnter cancellation reason:`,
      'Cancelled by Admin Operations'
    );
    if (!reason || !reason.trim()) return;

    const applyFee = window.confirm(
      `Apply cancellation charge policy?\n\n- Click OK to apply normal cancellation fee according to policy (Free if >3h, ₹500/₹1000 if within 3h).\n- Click CANCEL to WAIVE the cancellation charge (₹0).`
    );

    setCancellingBooking(true);
    try {
      const res = await fetch(`/api/admin/bookings/${booking.id}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reason: reason.trim(),
          waiveCharge: !applyFee,
        }),
      });
      const resData = await res.json();
      if (resData.success) {
        alert(`Booking Cancelled.\nCancellation Charge: ₹${resData.cancellationCharge}\nRefund: ₹${resData.refundAmount}`);
        fetchDetail(booking.id);
        onRefresh();
      } else {
        alert(resData.message || 'Failed to cancel booking');
      }
    } catch (e: any) {
      alert(e.message || 'Error cancelling booking');
    } finally {
      setCancellingBooking(false);
    }
  };

  const handleTogglePhoneRelease = async () => {
    if (!booking || togglingPhone) return;
    const targetState = !isPhoneReleased;

    // Instant optimistic UI update (0ms response)
    setIsPhoneReleased(targetState);
    setData((prev: any) =>
      prev
        ? {
            ...prev,
            booking: {
              ...prev.booking,
              customerPhoneReleased: targetState,
            },
          }
        : prev
    );

    setTogglingPhone(true);
    try {
      const res = await fetch(`/api/admin/bookings/${booking.id}/release-phone`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify({ released: targetState }),
      });
      if (res.ok) {
        const json = await res.json().catch(() => null);
        const serverState = json && typeof json.customerPhoneReleased === 'boolean'
          ? json.customerPhoneReleased
          : targetState;

        setIsPhoneReleased(serverState);
        setData((prev: any) =>
          prev
            ? {
                ...prev,
                booking: {
                  ...prev.booking,
                  customerPhoneReleased: serverState,
                },
              }
            : prev
        );
        onRefresh();
      } else {
        const errJson = await res.json().catch(() => ({}));
        alert(errJson.message || 'Failed to update customer phone release');
        // Rollback if failed
        setIsPhoneReleased(!targetState);
        setData((prev: any) =>
          prev
            ? {
                ...prev,
                booking: {
                  ...prev.booking,
                  customerPhoneReleased: !targetState,
                },
              }
            : prev
        );
      }
    } catch (err: any) {
      console.error('Failed to toggle phone release:', err);
      alert(err?.message || 'Network error while updating phone release');
      // Rollback on network error
      setIsPhoneReleased(!targetState);
      setData((prev: any) =>
        prev
          ? {
              ...prev,
              booking: {
                ...prev.booking,
                customerPhoneReleased: !targetState,
              },
            }
          : prev
      );
    } finally {
      setTogglingPhone(false);
    }
  };

  const handleTogglePayLater = async () => {
    if (!booking || togglingPayLater) return;
    const targetState = !isPayLater;
    const confirmMsg = targetState
      ? `Allow Customer Pay Later for booking ${booking.humanReadableRef}?\n\n- The remaining payment amount on the driver app will immediately update to ₹0.\n- Driver will not collect any cash or QR payment from passenger.\n- Admin will collect the remaining payment later.\n- Trip will be tracked in Payments & Ledger.`
      : `Revert Pay Later for booking ${booking.humanReadableRef}?\n\n- Driver will be required to collect the remaining payment (₹${booking.balanceAmount}).`;

    if (!window.confirm(confirmMsg)) return;

    setTogglingPayLater(true);
    try {
      const res = await fetch('/api/admin/payments', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bookingId: booking.id,
          action: 'SET_PAY_LATER',
          customerPaysLater: targetState,
          notes: targetState ? 'Admin authorized customer to pay balance later' : 'Admin reverted Pay Later status',
        }),
      });
      const resData = await res.json();
      if (res.ok && resData.success) {
        await fetchDetail(booking.id);
        onRefresh();
      } else {
        alert(resData.error || resData.message || 'Failed to update Pay Later status');
      }
    } catch (err: any) {
      alert(err.message || 'Error updating Pay Later status');
    } finally {
      setTogglingPayLater(false);
    }
  };

  const handleSaveRecordPayment = async () => {
    if (!booking || recordingPayment) return;
    setRecordingPayment(true);
    try {
      const res = await fetch('/api/admin/payments', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bookingId: booking.id,
          paymentMethod: recordPaymentMethod,
          transactionRef: recordPaymentTxnRef.trim(),
          amount: booking.balanceAmount,
          notes: recordPaymentNotes.trim() || 'Balance payment collected by Admin',
        }),
      });
      const resData = await res.json();
      if (res.ok && resData.success) {
        alert(`Payment of ₹${booking.balanceAmount} successfully recorded! The ledger and payments status have been updated.`);
        setShowRecordPaymentModal(false);
        setRecordPaymentTxnRef('');
        setRecordPaymentNotes('');
        await fetchDetail(booking.id);
        onRefresh();
      } else {
        alert(resData.error || resData.message || 'Failed to record payment');
      }
    } catch (err: any) {
      alert(err.message || 'Error recording balance payment');
    } finally {
      setRecordingPayment(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 overflow-hidden bg-black/40 backdrop-blur-xs flex justify-end">
      <div className="w-full max-w-2xl bg-white h-full shadow-2xl overflow-y-auto flex flex-col animate-slide-left">
        {/* Header - z-30 sticky to prevent any child cards from painting over */}
        <div className="sticky top-0 bg-white z-30 border-b border-slate-200 px-3.5 py-2.5 sm:px-5 sm:py-3.5 flex items-center justify-between gap-2 shadow-xs">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              <h2 className="text-sm sm:text-base font-extrabold text-slate-900 font-mono tracking-tight shrink-0">
                {booking?.humanReadableRef || 'Loading...'}
              </h2>
              {booking && (
                <span
                  className={`text-[10px] sm:text-xs px-2 py-0.5 rounded-full font-bold whitespace-nowrap ${
                    booking.status === BookingStatus.DRIVER_EN_ROUTE ||
                    booking.status === BookingStatus.TRIP_STARTED
                      ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                      : isBookingMissed(booking)
                      ? 'bg-amber-100 text-amber-900 border border-amber-300 font-bold'
                      : booking.status === BookingStatus.DRIVER_ACCEPTED
                      ? 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                      : 'bg-slate-100 text-slate-700 border border-slate-200'
                  }`}
                >
                  {booking.status === BookingStatus.DRIVER_EN_ROUTE ||
                  booking.status === BookingStatus.TRIP_STARTED
                    ? 'ON TRIP'
                    : isBookingMissed(booking)
                    ? 'MISSED TRIP'
                    : String(booking.status).replace(/_/g, ' ')}
                </span>
              )}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-1.5 sm:gap-2">
              <div className="inline-flex items-center gap-1 px-2 py-0.5 bg-amber-50 text-amber-900 border border-amber-300 rounded-md text-[11px] font-bold shadow-2xs">
                <IconCalendar className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                <span>Pickup: {pickupTiming.dateStr} • {pickupTiming.timeStr}</span>
              </div>
              {booking?.createdAt && (
                <div className="inline-flex items-center gap-1 px-2 py-0.5 bg-slate-100 text-slate-700 border border-slate-200 rounded-md text-[10.5px] font-medium">
                  <span>Booked: {bookedTiming.dateStr} {bookedTiming.timeStr}</span>
                </div>
              )}
              <p className="text-[10px] sm:text-xs text-slate-500 truncate">
                Trip Type: <span className="font-semibold text-slate-700">{booking?.tripType}</span>
                {booking?.distanceKm ? ` • ${booking.distanceKm} km` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 hover:text-slate-900 flex items-center justify-center transition shrink-0"
            aria-label="Close drawer"
            title="Close"
          >
            <IconX className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        {loading && !data ? (
          <div className="p-8 text-center text-xs text-slate-500">Loading trip information...</div>
        ) : !booking ? (
          <div className="p-8 text-center text-xs text-slate-500">Booking details not available.</div>
        ) : (
          <div className="p-3 sm:p-5 space-y-3 sm:space-y-4 flex-1">
            {/* Nearby Live Drivers at Pickup (Lightweight on-demand Haversine check) */}
            {drawerNearbyStats && (
              <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-2.5 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="text-[11px] font-bold text-emerald-900 flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse inline-block" />
                    <span>Nearby Live Drivers (Pickup Area)</span>
                  </span>
                  <div className="flex items-center gap-1 text-[10px] font-extrabold">
                    <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white">
                      {drawerNearbyStats.within5} ≤ 5 km
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-sky-600 text-white">
                      {drawerNearbyStats.within15} ≤ 15 km
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-slate-700 text-white">
                      {drawerNearbyStats.within30} ≤ 30 km
                    </span>
                  </div>
                </div>
                {drawerNearbyStats.nearest.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {drawerNearbyStats.nearest.map(({ driver: d, km }) => (
                      <span
                        key={`drawer-near-${d.id}`}
                        className="px-2 py-0.5 rounded-md bg-white border border-emerald-200 text-[10px] font-bold text-slate-800"
                      >
                        🟢 {d.user?.fullName || 'Driver'} • {km} km
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="text-[10px] text-emerald-800/80">
                    No active drivers with live GPS pinged near pickup in the last 5 minutes.
                  </p>
                )}
              </div>
            )}

            {/* Quick Action Toolbar */}
            <div className="flex flex-wrap gap-1.5 p-2 sm:p-2.5 bg-slate-50 rounded-xl border border-slate-200">
              {booking.status === BookingStatus.PENDING_ADMIN && (
                <button
                  type="button"
                  onClick={() => onOpenDispatch(booking.id, booking.humanReadableRef)}
                  className="px-2.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-lg shadow-xs inline-flex items-center gap-1.5"
                >
                  <IconRadio className="w-3.5 h-3.5" />
                  <span>Broadcast Dispatch</span>
                </button>
              )}

              {booking.status === BookingStatus.DISPATCHED && (
                <button
                  type="button"
                  onClick={() => onOpenDispatch(booking.id, booking.humanReadableRef)}
                  className="px-2.5 py-1.5 bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold rounded-lg shadow-xs"
                >
                  Re-dispatch Ride
                </button>
              )}

              {(booking.status === BookingStatus.DRIVER_ACCEPTED ||
                booking.status === BookingStatus.DRIVER_EN_ROUTE) && (
                <button
                  type="button"
                  onClick={() => onOpenDispatch(booking.id, booking.humanReadableRef)}
                  className="px-2.5 py-1.5 bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold rounded-lg shadow-xs inline-flex items-center gap-1.5"
                  title="Driver accepted but unable to continue? Re-dispatch to another driver"
                >
                  <IconRadio className="w-3.5 h-3.5" />
                  <span>Re-dispatch Ride</span>
                </button>
              )}

              <button
                type="button"
                disabled={togglingPhone}
                onClick={handleTogglePhoneRelease}
                className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg border transition ${
                  isPhoneReleased
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-300 hover:bg-emerald-100'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                }`}
              >
                {isPhoneReleased ? 'Phone Released' : 'Release Customer Phone'}
              </button>

              {/* Pay Later Toggle Button - Only when balance remains to be paid */}
              {booking.status !== BookingStatus.CANCELLED &&
                booking.status !== 'CANCELLED' &&
                Number(booking.balanceAmount || 0) > 0 &&
                booking.balancePaymentStatus !== 'PAID' &&
                booking.balancePaymentStatus !== PaymentStatus.PAID &&
                !(Number(booking.advanceAmount || 0) >= Number(booking.estimatedFare || 0) && (booking.advancePaymentStatus === 'PAID' || booking.advancePaymentStatus === PaymentStatus.PAID)) && (
                <button
                  type="button"
                  disabled={togglingPayLater}
                  onClick={handleTogglePayLater}
                  className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg border transition inline-flex items-center gap-1.5 ${
                    isPayLater
                      ? 'bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100 shadow-xs'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50 shadow-xs'
                  }`}
                  title={isPayLater ? 'Pay Later approved: Driver collects ₹0. Click to revert.' : 'Authorize customer to pay balance later directly to Admin'}
                >
                  <span className={`w-2 h-2 rounded-full ${isPayLater ? 'bg-amber-500 animate-pulse' : 'bg-slate-300'}`} />
                  <span>{togglingPayLater ? 'Updating...' : isPayLater ? 'Pay Later Approved (₹0 to Driver)' : 'Allow Pay Later'}</span>
                </button>
              )}

              {booking.status !== BookingStatus.TRIP_STARTED &&
                booking.status !== BookingStatus.TRIP_COMPLETED &&
                booking.status !== BookingStatus.CANCELLED && (
                  <button
                    type="button"
                    onClick={() => onOpenOtpOverride(booking.id, booking.humanReadableRef)}
                    className="px-2.5 py-1.5 bg-amber-500 hover:bg-amber-600 text-white text-xs font-semibold rounded-lg shadow-xs inline-flex items-center gap-1.5"
                  >
                    <IconKey className="w-3.5 h-3.5" />
                    <span>OTP Override</span>
                  </button>
                )}

              {booking.status !== BookingStatus.TRIP_STARTED &&
                booking.status !== BookingStatus.TRIP_COMPLETED &&
                booking.status !== BookingStatus.CANCELLED && (
                  <button
                    type="button"
                    disabled={cancellingBooking}
                    onClick={handleAdminCancelBooking}
                    className="px-2.5 py-1.5 bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold rounded-lg shadow-xs transition"
                  >
                    {cancellingBooking ? 'Cancelling...' : 'Cancel Booking'}
                  </button>
                )}

              {booking.tripEvents?.some((e: any) => e.type === 'FLEET_APPROVAL_REQUESTED' || e.payloadJson?.requiresFleetApproval) &&
                !booking.tripEvents?.some((e: any) => e.type === 'FLEET_APPROVED') && (
                  <button
                    type="button"
                    disabled={approvingFleet}
                    onClick={handleApproveFleet}
                    className="px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg shadow-xs"
                  >
                    {approvingFleet ? 'Approving...' : 'Approve Fleet'}
                  </button>
                )}
            </div>

            {/* Fleet Availability Verification Alert Box */}
            {booking.tripEvents?.some((e: any) => e.type === 'FLEET_APPROVAL_REQUESTED' || e.payloadJson?.requiresFleetApproval) &&
              !booking.tripEvents?.some((e: any) => e.type === 'FLEET_APPROVED') && (
                <div className="p-3 bg-amber-50 border-2 border-amber-400 rounded-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5 shadow-xs">
                  <div>
                    <div className="flex items-center space-x-1.5">
                      <IconAlert className="w-4 h-4 text-amber-700 shrink-0" />
                      <span className="font-black text-xs text-amber-900 uppercase tracking-wide">
                        Fleet Availability Verification Required
                      </span>
                    </div>
                    <p className="text-[11px] text-amber-800 mt-1 max-w-xl">
                      Large group vehicle booking (Tempo Traveller / Force Urbania). Please verify fleet availability with operations.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={approvingFleet}
                    onClick={handleApproveFleet}
                    className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-lg shadow-xs whitespace-nowrap"
                  >
                    {approvingFleet ? 'Approving...' : 'Approve Fleet'}
                  </button>
                </div>
              )}

            {/* Driver Declined Alert Box */}
            {booking.tripEvents?.some((e: any) => e.type === 'DRIVER_DECLINED') &&
              (booking.status === BookingStatus.DISPATCHED || booking.status === BookingStatus.PENDING_ADMIN) && (
                <div className="p-3 bg-rose-50 border-2 border-rose-300 rounded-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5 shadow-xs">
                  <div>
                    <div className="flex items-center space-x-1.5">
                      <IconAlert className="w-4 h-4 text-rose-700 shrink-0" />
                      <span className="font-black text-xs text-rose-900 uppercase tracking-wide">
                        Driver Declined This Assignment
                      </span>
                    </div>
                    <p className="text-[11px] text-rose-800 mt-0.5">
                      Driver <span className="font-semibold">{booking.tripEvents.find((e: any) => e.type === 'DRIVER_DECLINED')?.payloadJson?.driverName || 'Assigned driver'}</span> declined this ride request. Please re-dispatch to another available driver.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenDispatch(booking.id, booking.humanReadableRef)}
                    className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold rounded-lg shadow-xs shrink-0 whitespace-nowrap"
                  >
                    Re-dispatch Now
                  </button>
                </div>
              )}

            {/* Driver Cancellation Request Box - Pending Admin Acceptance */}
            {(() => {
              const latestCancelReq = booking.tripEvents?.find((e: any) => e.type === 'DRIVER_CANCEL_REQUESTED');
              const latestCancelApp = booking.tripEvents?.find((e: any) => e.type === 'DRIVER_CANCEL_APPROVED');
              const latestDeclined = booking.tripEvents?.find((e: any) => e.type === 'DRIVER_DECLINED');
              const hasAcceptedEvt = booking.tripEvents?.some((e: any) => e.type === 'DRIVER_ACCEPTED');
              const isActuallyAccepted =
                Boolean(hasAcceptedEvt) ||
                booking.status === BookingStatus.DRIVER_ACCEPTED ||
                booking.status === BookingStatus.DRIVER_EN_ROUTE ||
                booking.status === BookingStatus.TRIP_STARTED;

              const hasPendingCancel =
                Boolean(latestCancelReq) &&
                isActuallyAccepted &&
                booking.assignedDriverId != null &&
                (!latestCancelApp || new Date(latestCancelReq.createdAt) > new Date(latestCancelApp.createdAt)) &&
                (!latestDeclined || new Date(latestCancelReq.createdAt) > new Date(latestDeclined.createdAt));

              if (!hasPendingCancel) return null;

              return (
                <div className="p-3.5 bg-amber-50 border-2 border-amber-400 rounded-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-xs animate-pulse">
                  <div>
                    <div className="flex items-center space-x-1.5">
                      <IconAlert className="w-4 h-4 text-amber-700 shrink-0" />
                      <span className="font-black text-xs text-amber-900 uppercase tracking-wide">
                        Driver Requested Ride Cancellation
                      </span>
                    </div>
                    <p className="text-[11px] text-amber-900 mt-0.5">
                      Driver <span className="font-bold">{latestCancelReq?.payloadJson?.driverName || 'Assigned driver'}</span> requested to cancel this ride assignment.
                    </p>
                    <p className="text-[11px] font-bold text-rose-700 mt-0.5">
                      Reason: "{latestCancelReq?.payloadJson?.reason || 'Reason not specified'}"
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleAcceptDriverCancellation(booking.id)}
                    disabled={acceptingCancellation}
                    className="px-3.5 py-2 bg-rose-600 hover:bg-rose-700 text-white text-xs font-black rounded-lg shadow-xs shrink-0 transition"
                  >
                    {acceptingCancellation ? 'Processing...' : 'Accept Cancellation & Re-dispatch'}
                  </button>
                </div>
              );
            })()}

            {/* Pending Driver Override Alert Box */}
            {booking.tripEvents?.some((e: any) => e.type === 'OVERRIDE_REQUESTED') &&
              (booking.status === BookingStatus.DRIVER_ACCEPTED || booking.status === BookingStatus.DRIVER_EN_ROUTE) && (
                <div className="p-3 bg-amber-50 border-2 border-amber-400 rounded-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5 shadow-xs animate-pulse">
                  <div>
                    <div className="flex items-center space-x-1.5">
                      <IconAlert className="w-4 h-4 text-amber-700 shrink-0" />
                      <span className="font-black text-xs text-amber-900 uppercase tracking-wide">
                        Driver Requested Manual Trip Start (OTP Override)
                      </span>
                    </div>
                    <p className="text-[11px] text-amber-800 mt-0.5">
                      Reason: <span className="font-semibold">{booking.tripEvents.find((e: any) => e.type === 'OVERRIDE_REQUESTED')?.payloadJson?.note || 'Customer phone unreachable / battery dead'}</span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenOtpOverride(booking.id, booking.humanReadableRef)}
                    className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white text-xs font-black rounded-lg shadow-xs shrink-0 transition inline-flex items-center gap-1.5"
                  >
                    <IconKey className="w-3.5 h-3.5" />
                    <span>Authorize & Start Trip</span>
                  </button>
                </div>
              )}

            {/* Trip Cancelled Alert Box */}
            {booking.status === BookingStatus.CANCELLED && (
              <div className="p-3.5 bg-rose-50 border-2 border-rose-300 rounded-xl space-y-2.5 shadow-xs">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse" />
                    <span className="font-black text-xs text-rose-900 uppercase tracking-wide">
                      Booking Cancelled
                    </span>
                  </div>
                  <span className={`text-xs font-black px-2.5 py-0.5 rounded-md border ${
                    cancellationCharge > 0
                      ? 'bg-rose-100 text-rose-800 border-rose-200'
                      : 'bg-emerald-100 text-emerald-800 border-emerald-200'
                  }`}>
                    {cancellationCharge > 0
                      ? `Cancellation Fee: ₹${cancellationCharge}`
                      : 'Fee Waived / Free (₹0)'}
                  </span>
                </div>

                {cancelEventData?.reason && (
                  <p className="text-xs text-rose-800 font-medium">
                    Reason: {cancelEventData.reason}
                  </p>
                )}

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-rose-200/60 text-[11px]">
                  <div>
                    <span className="text-rose-600 font-medium">Cancelled By:</span>{' '}
                    <span className="font-bold text-rose-950">{cancelEventData?.cancelledBy || 'CUSTOMER'}</span>
                  </div>
                  <div>
                    <span className="text-rose-600 font-medium">Cancellation Fee:</span>{' '}
                    <span className="font-bold text-rose-950">₹{cancellationCharge}</span>
                  </div>
                  <div>
                    <span className="text-rose-600 font-medium">Advance Paid:</span>{' '}
                    <span className="font-bold text-rose-950">₹{advancePaid}</span>
                  </div>
                  <div>
                    <span className="text-rose-600 font-medium">Refund Amount:</span>{' '}
                    <span className="font-bold text-emerald-700">₹{refundDue}</span>
                  </div>
                </div>

                {/* Refund Status & Admin Controls */}
                <div className="pt-2 border-t border-rose-200/60 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    {isRefundDone ? (
                      <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-900 border border-emerald-300 text-xs font-black shadow-xs">
                        <span>✓ Refund Completed:</span>
                        <span className="font-bold">₹{refundEventData?.refundAmount ?? refundDue}</span>
                        {refundEventData?.refundMethod && (
                          <span className="font-medium text-emerald-700">via {refundEventData.refundMethod}</span>
                        )}
                        {refundEventData?.refundTxnRef && (
                          <span className="font-mono text-[10px] text-emerald-600">({refundEventData.refundTxnRef})</span>
                        )}
                      </div>
                    ) : (
                      <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-100 text-amber-900 border border-amber-300 text-xs font-black shadow-xs">
                        <IconClock className="w-3.5 h-3.5 text-amber-700" />
                        <span>Pending Refund:</span>
                        <span className="font-bold">₹{refundDue}</span>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    {/* Waive cancellation fee option */}
                    {cancellationCharge > 0 && (
                      <button
                        type="button"
                        disabled={waivingDrawerFee}
                        onClick={handleDrawerWaiveFee}
                        className="px-3 py-1.5 bg-white hover:bg-rose-100 text-rose-800 border border-rose-300 rounded-lg text-xs font-bold transition shadow-xs cursor-pointer"
                        title="Waive the cancellation charge and grant full advance refund"
                      >
                        {waivingDrawerFee ? 'Waiving...' : '+ Waive Fee & Refund Full'}
                      </button>
                    )}

                    {/* Process Refund Action */}
                    {!isRefundDone && refundDue > 0 && (
                      <button
                        type="button"
                        onClick={handleOpenDrawerRefundModal}
                        className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white rounded-lg text-xs font-black transition shadow-xs flex items-center gap-1.5 cursor-pointer"
                        title="Open refund form to record refund transaction"
                      >
                        <IconPayments className="w-3.5 h-3.5 text-white" />
                        <span>Process Customer Refund</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* FLOW A: Mini Live Tracking Map for Trip */}
            <div className="rounded-xl border border-slate-200 overflow-hidden">
              <div className="bg-slate-100 px-3 py-2 border-b border-slate-200 flex justify-between items-center">
                <div className="flex items-center space-x-1.5">
                  <IconMap className="w-3.5 h-3.5 text-slate-700 shrink-0" />
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-700">
                    Live Driver GPS & Route
                  </span>
                </div>
                {assignedDriver ? (
                  <span className="text-[10px] bg-emerald-100 text-emerald-800 font-semibold px-2 py-0.5 rounded-full">
                    GPS Active (Last: {assignedDriver.lastPingAt ? new Date(assignedDriver.lastPingAt).toLocaleTimeString() : 'Recent'})
                  </span>
                ) : (
                  <span className="text-[10px] text-slate-500">No Driver Assigned</span>
                )}
              </div>

              <div className="p-3 sm:p-4 bg-slate-900 text-white min-h-[140px] flex flex-col justify-center items-center text-center relative overflow-hidden">
                {assignedDriver ? (
                  <div className="space-y-2 w-full max-w-md">
                    <div className="inline-flex items-center space-x-2 bg-slate-800/90 px-2.5 py-1 rounded-lg border border-slate-700">
                      <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                      <span className="text-[11px] sm:text-xs font-mono">
                        {assignedDriver.user.fullName} ({assignedDriver.currentLat?.toFixed(4) || '12.9716'}, {assignedDriver.currentLng?.toFixed(4) || '77.5946'})
                      </span>
                    </div>

                    {/* Area / Building Name */}
                    <div className="bg-slate-800/80 p-2 rounded-lg border border-slate-700/80 text-[11px] sm:text-xs">
                      <span className="inline-flex items-center gap-1 text-slate-400">
                        <IconBuilding className="w-3 h-3 text-slate-400 shrink-0 inline" />
                        <span>Current Location: </span>
                      </span>
                      <span className="text-emerald-300 font-semibold ml-1">
                        {driverLocationName || 'Resolving area & building...'}
                      </span>
                      {assignedDriver.currentLat && assignedDriver.currentLng && (
                        <div className="mt-1">
                          <a
                            href={`https://www.google.com/maps?q=${assignedDriver.currentLat},${assignedDriver.currentLng}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[10px] text-sky-400 hover:text-sky-300 underline font-mono inline-block"
                          >
                            Open in Google Maps
                          </a>
                        </div>
                      )}
                    </div>

                    <p className="text-[11px] text-slate-400">
                      Breadcrumbs Recorded: <span className="text-white font-bold">{trackingPoints.length}</span> GPS points
                    </p>
                    {trackingPoints.length > 0 && (
                      <div className="flex justify-center space-x-1 mt-1.5">
                        {trackingPoints.slice(-8).map((pt, i) => (
                          <div
                            key={pt.id || i}
                            className="w-1.5 h-5 bg-indigo-400/80 rounded-xs"
                            title={`Point ${i + 1}: ${pt.lat}, ${pt.lng}`}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-xs text-slate-400">
                    Dispatch this ride to an online driver to activate Flow A live tracking.
                  </p>
                )}
              </div>
            </div>

            {/* Route & Multi-Drop Itinerary Card */}
            {(() => {
              const meta = getBookingMetadata(booking);
              const stops = meta.intermediateStops;
              return (
                <div className="p-3 sm:p-4 rounded-xl border border-slate-200 bg-white space-y-2.5 sm:space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center space-x-1.5">
                      <IconPinPickup className="w-3.5 h-3.5 text-slate-700 shrink-0" />
                      <h4 className="font-bold text-slate-900 text-xs uppercase tracking-wider">
                        Trip Route & Itinerary
                      </h4>
                    </div>
                    <div className="flex items-center space-x-1.5 flex-wrap gap-1">
                      <span className="text-[10px] bg-indigo-50 text-indigo-700 font-bold px-2 py-0.5 rounded-md border border-indigo-200">
                        {(() => {
                          if (booking.tripType === 'LOCAL' || booking.tripType === 'LOCAL_RENTAL') {
                            const pkgMatch = String(booking.dropAddress || '').match(/(\d+)\s*(?:hr|hrs|hour|hours)/i);
                            const hrs = meta.packageHours || (pkgMatch ? pkgMatch[1] : null);
                            return `LOCAL RENTAL${hrs ? ` • ${hrs} Hours Package` : ''}${booking.distanceKm ? ` • ${booking.distanceKm} KM` : ''}`;
                          }
                          return `${booking.tripType} • ${booking.distanceKm} KM`;
                        })()}
                      </span>
                      {stops.length > 0 && (
                        <span className="text-[10px] bg-amber-100 text-amber-900 font-extrabold px-2 py-0.5 rounded-md border border-amber-300">
                          {stops.length} Intermediate Drop{stops.length > 1 ? 's' : ''}
                        </span>
                      )}
                      {meta.hasCarrier && (
                        <span className="text-[10px] bg-emerald-100 text-emerald-900 font-extrabold px-2 py-0.5 rounded-md border border-emerald-300 inline-flex items-center gap-1">
                          <IconPackage className="w-3 h-3" />
                          <span>Roof Carrier Requested</span>
                        </span>
                      )}
                      {meta.hasPet && (
                        <span className="text-[10px] bg-amber-100 text-amber-900 font-extrabold px-2 py-0.5 rounded-md border border-amber-300 inline-flex items-center gap-1">
                          <IconPaw className="w-3 h-3" />
                          <span>Pet Friendly{meta.petType ? ` (${meta.petType.charAt(0).toUpperCase() + meta.petType.slice(1).toLowerCase()})` : ''} (+₹{meta.petFee || 500})</span>
                        </span>
                      )}
                      {meta.flightNumber && (
                        <span className="text-[10px] bg-sky-100 text-sky-900 font-extrabold px-2 py-0.5 rounded-md border border-sky-300 inline-flex items-center gap-1">
                          <IconPlane className="w-3 h-3" />
                          <span>Flight: {meta.flightNumber}</span>
                        </span>
                      )}
                      {meta.isSeniorCitizen && (
                        <span className="text-[10px] bg-orange-100 text-orange-900 font-extrabold px-2 py-0.5 rounded-md border border-orange-300 inline-flex items-center gap-1">
                          <span>Senior Citizen (60+)</span>
                        </span>
                      )}
                      {meta.isBabyOnBoard && (
                        <span className="text-[10px] bg-pink-100 text-pink-900 font-extrabold px-2 py-0.5 rounded-md border border-pink-300 inline-flex items-center gap-1">
                          <span>Baby on Board</span>
                        </span>
                      )}
                      {meta.isPregnancyFriendly && (
                        <span className="text-[10px] bg-purple-100 text-purple-900 font-extrabold px-2 py-0.5 rounded-md border border-purple-300 inline-flex items-center gap-1">
                          <span>Pregnancy Friendly</span>
                        </span>
                      )}
                      {meta.isAccessibilityAssistance && (
                        <span className="text-[10px] bg-blue-100 text-blue-900 font-extrabold px-2 py-0.5 rounded-md border border-blue-300 inline-flex items-center gap-1">
                          <span>Accessibility Assistance</span>
                        </span>
                      )}
                      {meta.needReturnJourney && (
                        <span className="text-[10px] bg-indigo-100 text-indigo-900 font-extrabold px-2 py-0.5 rounded-md border border-indigo-300 inline-flex items-center gap-1">
                          <span>Return Journey Later</span>
                        </span>
                      )}
                      {meta.needAirportDrop && (
                        <span className="text-[10px] bg-sky-100 text-sky-900 font-extrabold px-2 py-0.5 rounded-md border border-sky-300 inline-flex items-center gap-1">
                          <span>Airport Drop</span>
                        </span>
                      )}
                      {meta.needAirportPickup && (
                        <span className="text-[10px] bg-teal-100 text-teal-900 font-extrabold px-2 py-0.5 rounded-md border border-teal-300 inline-flex items-center gap-1">
                          <span>Airport Pickup</span>
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Multi-Drop Warning / Info Alert */}
                  {stops.length > 0 && (
                    <div className="p-2.5 bg-amber-50/80 border border-amber-200 rounded-lg text-xs text-amber-900 flex items-start gap-2">
                      <IconAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                      <div>
                        <span className="font-bold block">Customer Selected Multiple Drops / Intermediate Stops:</span>
                        <span className="text-[11px] text-amber-800">
                          This trip requires the driver to stop at intermediate destination(s) before reaching final drop-off.
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Roof Carrier Alert */}
                  {meta.hasCarrier && (
                    <div className="p-2.5 bg-emerald-50/90 border border-emerald-300 rounded-lg text-xs text-emerald-950 flex items-start gap-2 shadow-2xs">
                      <IconPackage className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                      <div>
                        <span className="font-extrabold block text-emerald-900">Roof Luggage Carrier Requested:</span>
                        <span className="text-[11px] text-emerald-800">
                          Customer selected rooftop luggage carrier on cab for extra luggage capacity (Up to 45-60 kg rooftop space). Ensure assigned cab has a roof carrier.
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Pet Friendly Alert */}
                  {meta.hasPet && (
                    <div className="p-2.5 bg-amber-50/90 border border-amber-300 rounded-lg text-xs text-amber-950 flex items-start gap-2 shadow-2xs">
                      <IconPaw className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                      <div>
                        <span className="font-extrabold block text-amber-900">
                          Pet-Friendly Trip{meta.petType ? ` (${meta.petType.charAt(0).toUpperCase() + meta.petType.slice(1).toLowerCase()})` : ''}:
                        </span>
                        <span className="text-[11px] text-amber-800">
                          Customer is travelling with a {meta.petType ? meta.petType.toLowerCase() : 'pet'} (+₹{meta.petFee || 500} pet sanitization & convenience fee applied). Please ensure the assigned vehicle is pet-friendly and inform driver.
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Airport Flight Alert */}
                  {meta.flightNumber && (
                    <div className="p-2.5 bg-sky-50/90 border border-sky-300 rounded-lg text-xs text-sky-950 flex items-start gap-2 shadow-2xs">
                      <IconPlane className="w-4 h-4 text-sky-700 shrink-0 mt-0.5" />
                      <div>
                        <span className="font-extrabold block text-sky-900">Airport Transfer Flight Details:</span>
                        <span className="text-[11px] text-sky-800">
                          Flight Number: <strong className="font-black text-sky-950">{meta.flightNumber}</strong>. Track this flight arrival/departure time to ensure timely pickup and avoid waiting charges.
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Route Timeline / Stepper */}
                  <div className="space-y-3 pt-1">
                    {/* 1. Pickup */}
                    <div className="flex items-start gap-3 relative">
                      <div className="flex flex-col items-center">
                        <div className="w-6 h-6 rounded-full bg-emerald-100 border-2 border-emerald-500 flex items-center justify-center text-xs font-bold text-emerald-800 shrink-0">
                          1
                        </div>
                        <div className="w-0.5 h-full min-h-[28px] bg-slate-200 my-0.5" />
                      </div>
                      <div className="flex-1 pb-2">
                        <div className="flex items-center justify-between flex-wrap gap-1">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[10px] font-bold text-emerald-700 uppercase tracking-wide">Pickup Location</span>
                            <span className="text-[9px] px-1.5 py-0.2 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold">Start</span>
                          </div>
                          <div className="inline-flex items-center gap-1 px-2 py-0.5 bg-amber-50 border border-amber-300 rounded text-[10.5px] font-bold text-amber-900 shadow-2xs">
                            <IconCalendar className="w-3 h-3 text-amber-700 shrink-0" />
                            <span>Pickup: {pickupTiming.dateStr}, {pickupTiming.timeStr}</span>
                          </div>
                        </div>
                        <p className="text-xs font-bold text-slate-900 mt-0.5">{booking.pickupAddress}</p>
                      </div>
                    </div>

                    {/* Intermediate Stops */}
                    {stops.map((stopName, idx) => (
                      <div key={idx} className="flex items-start gap-3 relative">
                        <div className="flex flex-col items-center">
                          <div className="w-6 h-6 rounded-full bg-amber-100 border-2 border-amber-500 flex items-center justify-center text-xs font-extrabold text-amber-900 shrink-0">
                            {idx + 2}
                          </div>
                          <div className="w-0.5 h-full min-h-[28px] bg-slate-200 my-0.5" />
                        </div>
                        <div className="flex-1 pb-2">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[10px] font-bold text-amber-800 uppercase tracking-wide">
                              Intermediate Drop #{idx + 1}
                            </span>
                            <span className="text-[9px] px-1.5 py-0.2 rounded bg-amber-100 text-amber-900 border border-amber-300 font-extrabold">
                              Via Stop
                            </span>
                          </div>
                          <p className="text-xs font-bold text-amber-950 mt-0.5 bg-amber-50/50 p-1.5 rounded border border-amber-200">
                            {stopName}
                          </p>
                        </div>
                      </div>
                    ))}

                    {/* Final Drop (hidden for LOCAL / LOCAL_RENTAL packages) */}
                    {booking.tripType !== 'LOCAL' && booking.tripType !== 'LOCAL_RENTAL' && (
                      <div className="flex items-start gap-3">
                        <div className="flex flex-col items-center">
                          <div className="w-6 h-6 rounded-full bg-rose-100 border-2 border-rose-500 flex items-center justify-center text-xs font-bold text-rose-800 shrink-0">
                            {stops.length + 2}
                          </div>
                        </div>
                        <div className="flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[10px] font-bold text-rose-700 uppercase tracking-wide">Final Destination</span>
                            <span className="text-[9px] px-1.5 py-0.2 rounded bg-rose-50 text-rose-700 border border-rose-200 font-semibold">Dropoff</span>
                          </div>
                          <p className="text-xs font-bold text-slate-900 mt-0.5">{booking.dropAddress}</p>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Customer Additional Notes / Luggage / Passengers / Carrier / Pet / Flight / GST / Alt Email */}
                  {(Boolean(pickupTiming.dateStr !== '--') || meta.passengers || meta.luggage || meta.hasCarrier || meta.hasPet || meta.flightNumber || meta.gstin || meta.alternateEmail || meta.notes || meta.specialRequirements) && (
                    <div className="pt-2.5 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-4 gap-1.5 sm:gap-2 text-xs">
                      {/* Pickup Timing */}
                      <div className="bg-amber-50/90 p-2 sm:p-2.5 rounded-lg border border-amber-300">
                        <span className="flex items-center gap-1 text-[10px] text-amber-800 font-bold mb-0.5">
                          <IconCalendar className="w-3 h-3 text-amber-700 shrink-0" />
                          <span>Pickup Timing</span>
                        </span>
                        <span className="font-extrabold text-amber-950 block text-[11px] sm:text-xs">
                          {pickupTiming.dateStr}
                        </span>
                        <span className="font-bold text-amber-800 text-[10px] block">
                          {pickupTiming.timeStr}
                        </span>
                      </div>
                      {/* Booking Created Date */}
                      {booking.createdAt && (
                        <div className="bg-slate-50 p-2 sm:p-2.5 rounded-lg border border-slate-200">
                          <span className="flex items-center gap-1 text-[10px] text-slate-500 font-semibold mb-0.5">
                            <IconCalendar className="w-3 h-3 text-slate-400 shrink-0" />
                            <span>Booking Date</span>
                          </span>
                          <span className="font-bold text-slate-800 block text-[11px] sm:text-xs">
                            {bookedTiming.dateStr}
                          </span>
                          <span className="text-slate-500 text-[10px] block font-medium">
                            {bookedTiming.timeStr}
                          </span>
                        </div>
                      )}
                      {(meta.selectedVehicleName || meta.fuelType) ? (
                        <div className="bg-slate-50 p-2 sm:p-2.5 rounded-lg border border-slate-200">
                          <span className="flex items-center gap-1 text-[10px] text-slate-500 font-semibold mb-0.5">
                            <IconCar className="w-3 h-3 text-slate-500 shrink-0" />
                            <span>Selected Cab</span>
                          </span>
                          <span className="font-bold text-slate-800 block text-[11px] sm:text-xs">
                            {meta.selectedVehicleName || 'Standard Cab'}
                            {meta.fuelType ? ` (${meta.fuelType})` : ''}
                          </span>
                        </div>
                      ) : null}
                      {meta.passengers ? (
                        <div className="bg-slate-50 p-2 sm:p-2.5 rounded-lg border border-slate-200">
                          <span className="flex items-center gap-1 text-[10px] text-slate-500 font-semibold mb-0.5">
                            <IconUsers className="w-3 h-3 text-slate-500 shrink-0" />
                            <span>Passengers</span>
                          </span>
                          <span className="font-bold text-slate-800 block">{meta.passengers} Persons</span>
                        </div>
                      ) : null}
                      {meta.luggage ? (
                        <div className="bg-slate-50 p-2 sm:p-2.5 rounded-lg border border-slate-200">
                          <span className="flex items-center gap-1 text-[10px] text-slate-500 font-semibold mb-0.5">
                            <IconPackage className="w-3 h-3 text-slate-500 shrink-0" />
                            <span>Luggage</span>
                          </span>
                          <span className="font-bold text-slate-800 block">{meta.luggage}</span>
                          {meta.luggageDetails && meta.luggageDetails !== meta.luggage ? (
                            <span className="text-[10px] text-slate-500 block mt-0.5">{meta.luggageDetails}</span>
                          ) : null}
                        </div>
                      ) : null}
                      {meta.hasCarrier ? (
                        <div className="bg-emerald-50/90 p-2 sm:p-2.5 rounded-lg border border-emerald-300">
                          <span className="flex items-center gap-1 text-[10px] text-emerald-800 font-bold mb-0.5">
                            <IconPackage className="w-3 h-3 text-emerald-700 shrink-0" />
                            <span>Roof Carrier</span>
                          </span>
                          <span className="font-black text-emerald-950 block">Requested (Rooftop)</span>
                        </div>
                      ) : null}
                      {meta.hasPet ? (
                        <div className="bg-amber-50/90 p-2 sm:p-2.5 rounded-lg border border-amber-300">
                          <span className="flex items-center gap-1 text-[10px] text-amber-800 font-bold mb-0.5">
                            <IconPaw className="w-3 h-3 text-amber-700 shrink-0" />
                            <span>Pet Friendly</span>
                          </span>
                          <span className="font-black text-amber-950 block">{meta.petType ? meta.petType.charAt(0).toUpperCase() + meta.petType.slice(1).toLowerCase() : 'Yes'} (+₹{meta.petFee || 500})</span>
                        </div>
                      ) : null}
                      {meta.flightNumber ? (
                        <div className="bg-sky-50/90 p-2 sm:p-2.5 rounded-lg border border-sky-300">
                          <span className="flex items-center gap-1 text-[10px] text-sky-800 font-bold mb-0.5">
                            <IconPlane className="w-3 h-3 text-sky-700 shrink-0" />
                            <span>Flight Number</span>
                          </span>
                          <span className="font-black text-sky-950 block">{meta.flightNumber}</span>
                        </div>
                      ) : null}
                      {meta.gstin ? (
                        <div className="bg-indigo-50/90 p-2 sm:p-2.5 rounded-lg border border-indigo-300">
                          <span className="flex items-center gap-1 text-[10px] text-indigo-800 font-bold mb-0.5">
                            <IconBuilding className="w-3 h-3 text-indigo-700 shrink-0" />
                            <span>GSTIN</span>
                          </span>
                          <span className="font-mono font-black text-indigo-950 text-xs block">{meta.gstin}</span>
                          {meta.companyName ? (
                            <span className="text-[10px] text-indigo-700 block truncate mt-0.5">{meta.companyName}</span>
                          ) : null}
                        </div>
                      ) : null}
                      {meta.alternateEmail ? (
                        <div className="bg-sky-50/90 p-2 sm:p-2.5 rounded-lg border border-sky-300">
                          <span className="flex items-center gap-1 text-[10px] text-sky-800 font-bold mb-0.5">
                            <IconMail className="w-3 h-3 text-sky-700 shrink-0" />
                            <span>Alternate Email</span>
                          </span>
                          <span className="font-bold text-sky-950 truncate block text-[11px]">{meta.alternateEmail}</span>
                        </div>
                      ) : null}
                      {meta.isSeniorCitizen ? (
                        <div className="bg-orange-50/90 p-2 sm:p-2.5 rounded-lg border border-orange-300">
                          <span className="flex items-center gap-1 text-[10px] text-orange-800 font-bold mb-0.5">
                            <span>Senior Citizen (60+)</span>
                          </span>
                          <span className="font-black text-orange-950 block text-[11px]">Easy Access &amp; Assistance</span>
                        </div>
                      ) : null}
                      {meta.isBabyOnBoard ? (
                        <div className="bg-pink-50/90 p-2 sm:p-2.5 rounded-lg border border-pink-300">
                          <span className="flex items-center gap-1 text-[10px] text-pink-800 font-bold mb-0.5">
                            <span>Baby on Board</span>
                          </span>
                          <span className="font-black text-pink-950 block text-[11px]">Infant / Child Safety</span>
                        </div>
                      ) : null}
                      {meta.isPregnancyFriendly ? (
                        <div className="bg-purple-50/90 p-2 sm:p-2.5 rounded-lg border border-purple-300">
                          <span className="flex items-center gap-1 text-[10px] text-purple-800 font-bold mb-0.5">
                            <span>Pregnancy Care</span>
                          </span>
                          <span className="font-black text-purple-950 block text-[11px]">Extra Smooth Driving</span>
                        </div>
                      ) : null}
                      {meta.isAccessibilityAssistance ? (
                        <div className="bg-blue-50/90 p-2 sm:p-2.5 rounded-lg border border-blue-300">
                          <span className="flex items-center gap-1 text-[10px] text-blue-800 font-bold mb-0.5">
                            <span>Accessibility</span>
                          </span>
                          <span className="font-black text-blue-950 block text-[11px]">Driver Boarding Assistance</span>
                        </div>
                      ) : null}
                      {meta.needReturnJourney ? (
                        <div className="bg-indigo-50/90 p-2 sm:p-2.5 rounded-lg border border-indigo-300">
                          <span className="flex items-center gap-1 text-[10px] text-indigo-800 font-bold mb-0.5">
                            <span>Return Trip</span>
                          </span>
                          <span className="font-black text-indigo-950 block text-[11px]">Return Journey Later</span>
                        </div>
                      ) : null}
                      {meta.needAirportDrop ? (
                        <div className="bg-sky-50/90 p-2 sm:p-2.5 rounded-lg border border-sky-300">
                          <span className="flex items-center gap-1 text-[10px] text-sky-800 font-bold mb-0.5">
                            <span>Airport Drop</span>
                          </span>
                          <span className="font-black text-sky-950 block text-[11px]">Airport Drop Requested</span>
                        </div>
                      ) : null}
                      {meta.needAirportPickup ? (
                        <div className="bg-teal-50/90 p-2 sm:p-2.5 rounded-lg border border-teal-300">
                          <span className="flex items-center gap-1 text-[10px] text-teal-800 font-bold mb-0.5">
                            <span>Airport Pickup</span>
                          </span>
                          <span className="font-black text-teal-950 block text-[11px]">Airport Pickup Requested</span>
                        </div>
                      ) : null}
                      {(meta.notes || meta.specialRequirements) ? (
                        <div className="sm:col-span-4 bg-slate-50 p-2 sm:p-2.5 rounded-lg border border-slate-200">
                          <span className="text-[10px] text-slate-500 block font-semibold mb-0.5">Special Instructions / Notes</span>
                          <span className="font-medium text-slate-800 block">{meta.notes || meta.specialRequirements}</span>
                        </div>
                      ) : null}
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Trip Route & Movement Direction Map (Start -> Direction Arrows -> End) */}
            <BookingRouteMap bookingId={booking.id} />

            {/* Customer & Route Details */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-4">
              <div className="p-3 sm:p-4 rounded-xl border border-slate-200 bg-white">
                <h4 className="text-xs font-bold uppercase text-slate-500 mb-2">Customer Info</h4>
                <p className="text-sm font-bold text-slate-900">
                  {bookingMeta.passengerName || booking.customer?.user?.fullName}
                </p>
                <p className="text-xs text-slate-600 font-mono mt-0.5">
                  {bookingMeta.passengerPhone || booking.customer?.user?.phone || 'No Phone'}
                </p>
                {bookingMeta.passengerPhone &&
                  booking.customer?.user?.phone &&
                  String(bookingMeta.passengerPhone).replace(/\D/g, '').slice(-10) !==
                    String(booking.customer.user.phone).replace(/\D/g, '').slice(-10) && (
                    <p className="text-[11px] text-slate-400 font-mono mt-0.5">
                      Booked by Acct: {booking.customer.user.phone}
                    </p>
                  )}
                {(booking.customer?.email || bookingMeta.customerEmail) && (
                  <p className="text-xs text-slate-500 mt-0.5">{bookingMeta.customerEmail || booking.customer?.email}</p>
                )}
                {bookingMeta.alternatePhone && (
                  <p className="text-xs text-slate-600 font-medium mt-1">
                    Alt Phone: <span className="font-mono font-bold">{bookingMeta.alternatePhone}</span>
                  </p>
                )}
                {bookingMeta.alternateEmail && (
                  <p className="text-xs text-sky-700 font-medium mt-1">
                    Alt Email: <span className="font-bold">{bookingMeta.alternateEmail}</span>
                  </p>
                )}
                {bookingMeta.gstin && (
                  <div className="mt-2 p-2 rounded-lg bg-indigo-50/80 border border-indigo-200">
                    <span className="text-[10px] uppercase font-bold text-indigo-800 block">GSTIN Details</span>
                    <p className="text-xs font-mono font-bold text-indigo-950">{bookingMeta.gstin}</p>
                    {bookingMeta.companyName ? (
                      <p className="text-[11px] text-indigo-800 font-medium">{bookingMeta.companyName}</p>
                    ) : null}
                  </div>
                )}
                <p className="text-xs text-slate-500 mt-2">
                  Pickup OTP: <span className="font-mono font-bold text-amber-600">{booking.pickupOtp || 'N/A'}</span>
                </p>
              </div>

              <div className="p-3 sm:p-4 rounded-xl border border-slate-200 bg-white">
                <div className="flex items-center justify-between mb-2">
                  <h4 className="text-xs font-bold uppercase text-slate-500">Assigned Driver</h4>
                  {assignedDriver && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200">
                      4.9 Rating
                    </span>
                  )}
                </div>
                {assignedDriver ? (
                  <>
                    <p className="text-sm font-bold text-slate-900">{assignedDriver.user.fullName}</p>
                    <p className="text-xs text-slate-600 font-mono mt-0.5">{assignedDriver.user.phone}</p>
                    <p className="text-xs text-slate-500 mt-1">License: {assignedDriver.licenseNumber}</p>

                    {(booking.status === BookingStatus.DRIVER_ACCEPTED ||
                      booking.status === BookingStatus.DRIVER_EN_ROUTE) && (
                      <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center justify-between">
                        <span className="text-[11px] text-amber-800 font-medium">Driver unable to continue?</span>
                        <button
                          type="button"
                          onClick={() => onOpenDispatch(booking.id, booking.humanReadableRef)}
                          className="px-2 py-1 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 rounded text-xs font-bold inline-flex items-center gap-1 transition"
                          title="Driver unable to continue the trip? Re-dispatch to another driver"
                        >
                          <IconRadio className="w-3 h-3 text-amber-700" />
                          <span>Re-dispatch</span>
                        </button>
                      </div>
                    )}

                    {/* Customer Rating & Review for Trip if Rated */}
                    {(() => {
                      const ratingEvt = booking.tripEvents?.find(
                        (e: any) => e.type === 'TRIP_REVIEWED' || e.type === 'DRIVER_RATED'
                      );
                      const tripRating = ratingEvt?.payloadJson
                        ? (typeof ratingEvt.payloadJson === 'string'
                            ? JSON.parse(ratingEvt.payloadJson)
                            : ratingEvt.payloadJson)
                        : null;
                      if (!tripRating) return null;
                      const dRating = tripRating.driverRating || tripRating.rating || 5;
                      const kRating = tripRating.kandyRating || 5;
                      const dTags = tripRating.driverFeedbackTags || tripRating.feedbackTags || [];
                      const kTags = tripRating.kandyFeedbackTags || [];

                      return (
                        <div className="mt-2.5 pt-2 border-t border-slate-100 space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-bold text-slate-800">
                              Customer Trip Review
                            </span>
                            {tripRating.ratedAt && (
                              <span className="text-[10px] text-slate-400">
                                {new Date(tripRating.ratedAt).toLocaleDateString()}
                              </span>
                            )}
                          </div>

                          {/* Dual Ratings: Driver & KandyCabs */}
                          <div className="flex items-center gap-2">
                            <span className="text-[11px] font-bold text-amber-800 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                              Driver: {dRating}/5
                            </span>
                            <span className="text-[11px] font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                              KandyCabs: {kRating}/5
                            </span>
                          </div>

                          {/* Tags */}
                          {(dTags.length > 0 || kTags.length > 0) && (
                            <div className="flex flex-wrap gap-1">
                              {dTags.map((t: string) => (
                                <span
                                  key={t}
                                  className="text-[10px] bg-amber-50 text-amber-800 font-medium px-1.5 py-0.5 rounded border border-amber-200"
                                >
                                  {t}
                                </span>
                              ))}
                              {kTags.map((t: string) => (
                                <span
                                  key={t}
                                  className="text-[10px] bg-emerald-50 text-emerald-800 font-medium px-1.5 py-0.5 rounded border border-emerald-200"
                                >
                                  {t}
                                </span>
                              ))}
                            </div>
                          )}

                          {tripRating.comment ? (
                            <p className="text-[11px] text-slate-700 italic bg-slate-50 p-1.5 rounded border border-slate-200">
                              "{tripRating.comment}"
                            </p>
                          ) : null}
                        </div>
                      );
                    })()}
                  </>
                ) : (
                  <p className="text-xs text-slate-400 italic">Not yet assigned</p>
                )}
              </div>
            </div>

            {/* Trip Execution Timings & Milestones */}
            <div className="space-y-2 sm:space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center space-x-1.5">
                  <span className="w-2 h-2 rounded-full bg-slate-400" />
                  <h4 className="font-bold text-slate-900 text-xs uppercase tracking-wider">
                    Trip Execution Timings & Milestones
                  </h4>
                </div>
                {timingData.totalTripDuration && (
                  <span className="text-[10px] bg-indigo-50 text-indigo-800 font-bold px-2 py-0.5 rounded-md border border-indigo-200">
                    Duration: {timingData.totalTripDuration}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                {timingData.milestones.map((m) => (
                  <div
                    key={m.id}
                    className="p-2 sm:p-2.5 rounded-lg border border-slate-200 bg-slate-50/80 flex flex-col justify-between"
                  >
                    <div>
                      <span className="text-[11px] font-bold text-slate-800 block leading-tight">
                        {m.label}
                      </span>
                      <span className="text-[9px] text-slate-500 block truncate mt-0.5">
                        {m.sub}
                      </span>
                    </div>

                    <div className="mt-2.5 pt-1.5 border-t border-slate-200 flex items-end justify-between gap-1">
                      <div>
                        <span className="text-xs font-mono font-bold text-indigo-950 block">
                          {m.timeStr || '--:--'}
                        </span>
                        {m.extraInfo && (
                          <span className="text-[9px] text-slate-600 block truncate font-medium mt-0.5">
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

              {/* Recorded Waiting Sessions Breakdown */}
              {(timingData.isWaitingActive || (timingData.waitingSessions && timingData.waitingSessions.length > 0)) && (
                <div className="mt-2.5 p-3 rounded-lg border border-amber-200 bg-amber-50/70">
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center space-x-1.5">
                      <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
                      <span className="text-xs font-bold text-amber-950 uppercase tracking-wider">
                        Customer Waiting Sessions Breakdown
                      </span>
                    </div>
                    <span className="text-[11px] font-mono font-bold text-amber-900 bg-amber-100/90 px-2 py-0.5 rounded border border-amber-300">
                      Total: {timingData.waitingMinutes > 0 ? `${timingData.waitingMinutes} mins` : `${timingData.totalAccumulatedSeconds || 0}s`}
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    {timingData.waitingSessions?.map((s, idx) => {
                      const locationText =
                        s.address ||
                        s.location?.address ||
                        (s.lat && s.lng ? `${Number(s.lat).toFixed(4)}, ${Number(s.lng).toFixed(4)}` : null);
                      const hasCoords = s.lat && s.lng;

                      return (
                        <div
                          key={s.id || idx}
                          className="flex flex-col text-xs py-1.5 px-2.5 rounded bg-white border border-amber-200/80 shadow-2xs gap-1"
                        >
                          <div className="flex items-center justify-between">
                            <div className="flex items-center space-x-2">
                              <span className="w-5 h-5 rounded-full bg-sky-100 text-sky-800 text-[10px] font-bold flex items-center justify-center shrink-0">
                                {idx + 1}
                              </span>
                              <span className="text-slate-600 text-[11px]">
                                Start: <strong className="text-slate-900">{s.startedAt}</strong> → Stop: <strong className="text-slate-900">{s.stoppedAt || 'Active'}</strong>
                              </span>
                            </div>
                            <span className="font-mono font-bold text-amber-950 text-[11px]">
                              {s.durationSeconds >= 60
                                ? `${Math.floor(s.durationSeconds / 60)}m ${s.durationSeconds % 60}s`
                                : `${s.durationSeconds}s`}
                            </span>
                          </div>

                          {locationText && (
                            <div className="flex items-center space-x-1.5 text-[10.5px] text-slate-500 pl-7">
                              <IconMapPin className="w-3 h-3 text-rose-500 shrink-0" />
                              <span className="truncate max-w-[320px]" title={locationText}>
                                Stopped at: <strong className="text-slate-700 font-medium">{locationText}</strong>
                              </span>
                              {hasCoords && (
                                <a
                                  href={`https://www.google.com/maps/search/?api=1&query=${s.lat},${s.lng}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-blue-600 hover:underline text-[10px] inline-flex items-center shrink-0 ml-1 font-medium"
                                >
                                  View Map ↗
                                </a>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}

                    {timingData.isWaitingActive && (
                      <div className="flex items-center justify-between text-xs py-1.5 px-2.5 rounded bg-amber-100 border border-amber-300 animate-pulse">
                        <span className="text-amber-900 font-semibold text-[11px] flex items-center gap-1">
                          <IconClock className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                          <span>Currently waiting for customer...</span>
                        </span>
                        <span className="text-amber-950 font-bold text-[11px]">In Progress</span>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Verification Photos (5 Photos) & Odometer Evidence */}
            <div className="p-3 sm:p-4 rounded-xl border border-sky-200 bg-sky-50/40 space-y-2.5 sm:space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center space-x-1.5">
                      <IconImage className="w-4 h-4 text-sky-900 shrink-0" />
                      <h4 className="font-bold text-sky-950 text-xs uppercase tracking-wider">
                        Driver Verification & Inspection Evidence
                      </h4>
                    </div>
                    <span className="text-[10px] bg-sky-100 text-sky-800 font-bold px-2 py-0.5 rounded-md border border-sky-200">
                      {verificationData.uploadedCount}/{verificationData.totalCount} Photos
                    </span>
                  </div>

                  {/* Pre-Trip Inspection Angles */}
                  <div>
                    <span className="text-[11px] font-bold text-slate-700 block mb-1">
                      Pre-Trip Verification Photos ({verificationData.totalCount} Photos):
                    </span>
                    <div className={`grid grid-cols-2 ${verificationData.photos.length === 5 ? 'sm:grid-cols-5' : 'sm:grid-cols-4'} gap-1.5 sm:gap-2`}>
                      {verificationData.photos.map((item, idx) => {
                        const photoUrl = item.url;
                        const gps = photoGps.inspection[idx] || null;
                        return (
                          <div
                            key={item.key}
                            className="bg-white border border-slate-200 rounded-lg p-1.5 sm:p-2 flex flex-col items-center text-center shadow-2xs"
                          >
                            <span className="text-[11px] font-bold text-slate-800 leading-tight">{item.label}</span>
                            <span className="text-[9px] text-slate-500 mb-1 truncate max-w-full">{item.sub}</span>
                            {photoUrl ? (
                              <>
                                <div
                                  onClick={() => setPreviewImage({ url: resolveImageUrl(photoUrl), title: item.label })}
                                  className="w-full h-20 bg-slate-100 rounded border border-emerald-300 overflow-hidden cursor-pointer relative group"
                                >
                                  <img
                                    src={resolveImageUrl(photoUrl)}
                                    alt={item.label}
                                    className="w-full h-full object-cover group-hover:scale-105 transition"
                                    onError={(e) => handleAdminImageError(e, photoUrl)}
                                  />
                                  <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition text-white text-[10px] font-bold">
                                    View Full
                                  </div>
                                </div>
                                {gps && (() => {
                                  const resolvedLoc = getResolvedPhotoAddress(gps, resolvedPhotoAddrs);
                                  return (
                                    <a
                                      href={gps.mapsUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      title={`Open exact GPS location on Google Maps (${resolvedLoc} • ${gps.label})`}
                                      className="mt-1 w-full flex items-center justify-center gap-0.5 px-1 py-0.5 rounded bg-blue-50 hover:bg-blue-100 border border-blue-200 text-[8.5px] font-semibold text-blue-700 truncate"
                                    >
                                      <span>📍</span>
                                      <span className="truncate">{resolvedLoc}{gps.time ? ` • ${gps.time}` : ''}</span>
                                    </a>
                                  );
                                })()}
                              </>
                            ) : (
                              <div className="w-full h-20 bg-slate-100 rounded border border-dashed border-slate-300 flex flex-col items-center justify-center text-[10px] text-slate-400 p-1">
                                <IconImage className="w-4 h-4 text-slate-300 mb-0.5" />
                                <span>Not Captured</span>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>

              {/* Odometer Evidence Comparison */}
              <div className="pt-2 border-t border-sky-100 grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3">
                <div className="bg-white border border-slate-200 rounded-lg p-2 sm:p-2.5 shadow-2xs">
                  <div className="flex justify-between items-center mb-1">
                    <span className="text-[11px] font-bold text-slate-700">Starting Odometer</span>
                    <span className="text-xs font-mono font-black text-emerald-700">
                      {booking.startingOdometer ? `${booking.startingOdometer} KM` : 'N/A'}
                    </span>
                  </div>
                  {booking.startingOdometerImagePath ? (
                    <div
                      onClick={() =>
                        setPreviewImage({
                          url: resolveImageUrl(booking.startingOdometerImagePath),
                          title: `Starting Odometer (${booking.startingOdometer || 'N/A'} KM)`,
                        })
                      }
                      className="w-full h-20 bg-slate-100 rounded border border-slate-200 overflow-hidden cursor-pointer relative group"
                    >
                      <img
                        src={resolveImageUrl(booking.startingOdometerImagePath)}
                        alt="Starting Odometer"
                        className="w-full h-full object-cover group-hover:scale-105 transition"
                        onError={(e) => handleAdminImageError(e, booking.startingOdometerImagePath)}
                      />
                      <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition text-white text-[10px] font-bold">
                        View Full
                      </div>
                    </div>
                  ) : (
                    <div className="w-full h-16 bg-slate-50 rounded border border-dashed border-slate-200 flex items-center justify-center text-[10px] text-slate-400">
                      No photo uploaded
                    </div>
                  )}
                  {/* Starting Odometer Capture Timing & GPS Location */}
                  {(() => {
                    const gps = photoGps.startOdometer;
                    const odoEv = booking.tripEvents?.find((e: any) => e.type === 'ODOMETER_RECORDED');
                    const rawTime = gps?.time || odoEv?.createdAt || booking.actualStartedAt;
                    const timeStr = rawTime
                      ? new Date(rawTime).toLocaleString('en-IN', {
                          day: '2-digit',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit',
                          hour12: true,
                        })
                      : null;
                    const locText = gps
                      ? getResolvedPhotoAddress(gps, resolvedPhotoAddrs)
                      : booking.actualPickupAddress || null;
                    if (!timeStr && !locText) return null;
                    return (
                      <div className="mt-1.5 pt-1.5 border-t border-slate-100 space-y-0.5 text-[10px] text-slate-600">
                        {timeStr && (
                          <div className="flex items-center gap-1 font-semibold text-slate-700">
                            <IconClock className="w-3 h-3 text-emerald-600 shrink-0" />
                            <span>Captured: {timeStr}</span>
                          </div>
                        )}
                        {locText && (
                          gps?.mapsUrl ? (
                            <a
                              href={gps.mapsUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="flex items-start gap-1 text-emerald-700 hover:text-emerald-900 hover:underline font-medium"
                              title={`Open exact GPS on Google Maps (${gps.label})`}
                            >
                              <IconMapPin className="w-3 h-3 text-emerald-600 shrink-0 mt-0.5" />
                              <span className="line-clamp-2">{locText} ↗</span>
                            </a>
                          ) : (
                            <div className="flex items-start gap-1 text-slate-600">
                              <IconMapPin className="w-3 h-3 text-emerald-600 shrink-0 mt-0.5" />
                              <span className="line-clamp-2">{locText}</span>
                            </div>
                          )
                        )}
                      </div>
                    );
                  })()}
                </div>

                <div className="bg-white border border-slate-200 rounded-lg p-2 sm:p-2.5 shadow-2xs">
                  <div className="flex justify-between items-center mb-1">
                    <span className="text-[11px] font-bold text-slate-700">Final Odometer</span>
                    <span className="text-xs font-mono font-black text-indigo-700">
                      {booking.finalOdometer ? `${booking.finalOdometer} KM` : 'N/A'}
                    </span>
                  </div>
                  {booking.finalOdometerImagePath ? (
                    <div
                      onClick={() =>
                        setPreviewImage({
                          url: resolveImageUrl(booking.finalOdometerImagePath),
                          title: `Final Odometer (${booking.finalOdometer || 'N/A'} KM)`,
                        })
                      }
                      className="w-full h-20 bg-slate-100 rounded border border-slate-200 overflow-hidden cursor-pointer relative group"
                    >
                      <img
                        src={resolveImageUrl(booking.finalOdometerImagePath)}
                        alt="Final Odometer"
                        className="w-full h-full object-cover group-hover:scale-105 transition"
                        onError={(e) => handleAdminImageError(e, booking.finalOdometerImagePath)}
                      />
                      <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition text-white text-[10px] font-bold">
                        View Full
                      </div>
                    </div>
                  ) : (
                    <div className="w-full h-16 bg-slate-50 rounded border border-dashed border-slate-200 flex items-center justify-center text-[10px] text-slate-400">
                      No photo uploaded
                    </div>
                  )}
                  {/* Final Odometer Capture Timing & GPS Location */}
                  {(() => {
                    const gps = photoGps.finalOdometer;
                    const compEv = booking.tripEvents?.find((e: any) => e.type === 'TRIP_COMPLETED');
                    const rawTime = gps?.time || compEv?.createdAt || booking.actualCompletedAt;
                    const timeStr = rawTime
                      ? new Date(rawTime).toLocaleString('en-IN', {
                          day: '2-digit',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit',
                          hour12: true,
                        })
                      : null;
                    const locText = gps
                      ? getResolvedPhotoAddress(gps, resolvedPhotoAddrs)
                      : booking.actualDropAddress || null;
                    if (!timeStr && !locText) return null;
                    return (
                      <div className="mt-1.5 pt-1.5 border-t border-slate-100 space-y-0.5 text-[10px] text-slate-600">
                        {timeStr && (
                          <div className="flex items-center gap-1 font-semibold text-slate-700">
                            <IconClock className="w-3 h-3 text-indigo-600 shrink-0" />
                            <span>Captured: {timeStr}</span>
                          </div>
                        )}
                        {locText && (
                          gps?.mapsUrl ? (
                            <a
                              href={gps.mapsUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="flex items-start gap-1 text-indigo-700 hover:text-indigo-900 hover:underline font-medium"
                              title={`Open exact GPS on Google Maps (${gps.label})`}
                            >
                              <IconMapPin className="w-3 h-3 text-indigo-600 shrink-0 mt-0.5" />
                              <span className="line-clamp-2">{locText} ↗</span>
                            </a>
                          ) : (
                            <div className="flex items-start gap-1 text-slate-600">
                              <IconMapPin className="w-3 h-3 text-indigo-600 shrink-0 mt-0.5" />
                              <span className="line-clamp-2">{locText}</span>
                            </div>
                          )
                        )}
                      </div>
                    );
                  })()}
                </div>
              </div>

              {/* Driver Trip Completion Summary (Visible once trip is completed) */}
              {(() => {
                const comp = getDriverCompletionSummary(booking);
                if (!comp.isCompleted) return null;
                const badgeToneClass =
                  comp.paymentTone === 'emerald'
                    ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                    : comp.paymentTone === 'sky'
                    ? 'bg-sky-100 text-sky-900 border-sky-300'
                    : comp.paymentTone === 'amber'
                    ? 'bg-amber-100 text-amber-900 border-amber-300'
                    : 'bg-slate-100 text-slate-800 border-slate-300';

                return (
                  <div className="mt-2 bg-white rounded-xl border border-emerald-200 p-3 space-y-2.5 shadow-2xs text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
                      <span className="font-extrabold text-emerald-900 uppercase tracking-wider text-[11px]">
                        Driver Trip Completion Summary
                      </span>
                      <span className={`px-2 py-0.5 rounded-md border text-[10.5px] font-black uppercase tracking-wide ${badgeToneClass}`}>
                        {comp.paymentBadgeLabel}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                      <div className="bg-slate-50 rounded-lg p-2 border border-slate-200/80">
                        <span className="text-[10px] text-slate-500 font-semibold block">Start → Final Odo</span>
                        <span className="font-mono font-bold text-slate-900">
                          {comp.startOdometer ?? 'N/A'} → {comp.finalOdometer ?? 'N/A'} KM
                        </span>
                      </div>
                      <div className="bg-slate-50 rounded-lg p-2 border border-slate-200/80">
                        <span className="text-[10px] text-slate-500 font-semibold block">Actual Distance</span>
                        <span className="font-mono font-bold text-slate-900">
                          {comp.actualDistanceKm !== null ? `${comp.actualDistanceKm} KM` : 'N/A'}
                          {comp.bookedDistanceKm > 0 ? ` / ${comp.bookedDistanceKm} KM` : ''}
                        </span>
                      </div>
                      <div className="bg-slate-50 rounded-lg p-2 border border-slate-200/80">
                        <span className="text-[10px] text-slate-500 font-semibold block">Extra KM / Hours</span>
                        <span className="font-mono font-bold text-indigo-800">
                          {comp.extraKmCharge > 0
                            ? `+${comp.extraKm} km (₹${comp.extraKmCharge})`
                            : comp.extraHourCharge > 0
                            ? `+${comp.extraHours} hr (₹${comp.extraHourCharge})`
                            : 'Within Limit'}
                        </span>
                      </div>
                      <div className="bg-slate-50 rounded-lg p-2 border border-slate-200/80">
                        <span className="text-[10px] text-slate-500 font-semibold block">Customer Waiting</span>
                        <span className="font-mono font-bold text-slate-900">
                          {comp.waitingMinutes > 0 ? `${comp.waitingMinutes} mins` : '0 mins'}
                        </span>
                      </div>
                    </div>

                    <div className="bg-slate-50 rounded-lg p-2.5 border border-slate-200/80 space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="text-[10.5px] font-bold text-slate-600 uppercase">
                          Driver-Entered Additional Expenses
                        </span>
                        <span className="font-mono font-extrabold text-amber-800">
                          +₹{comp.totalExtras.toFixed(2)}
                        </span>
                      </div>
                      {comp.expenseItems.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5 pt-1">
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

                    {comp.actualDropAddress && (
                      <div className="text-[11px] text-slate-600 flex items-start gap-1.5">
                        <span className="font-bold text-slate-700 shrink-0">Drop Point:</span>
                        <span className="text-slate-800">{comp.actualDropAddress}</span>
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>

            {/* Financial Overview */}
            {(() => {
              const fMeta = getBookingMetadata(booking);
              const createdEvent = booking.tripEvents?.find((e: any) => e.type === 'BOOKING_CREATED');
              const createdPayload = (createdEvent?.payloadJson as any) || {};
              const comp = getDriverCompletionSummary(booking);
              const extraAddons = comp.totalExtras;
              const finalTotalFare = comp.exactGrandTotal;
              const finalBalanceToBill = comp.finalBalanceAmount;
              const extraHoursCount = comp.extraHours;
              const extraHourRateAmt = comp.extraHourRate;
              const extraHourChargeAmt = comp.extraHourCharge;
              const extraKmCount = comp.extraKm;
              const extraKmRateAmt = comp.extraKmRate;
              const extraKmChargeAmt = comp.extraKmCharge;
              const baseBookedTotal = comp.baseBookedFare;
              const isLocalBooking = String(booking.tripType || '').toUpperCase() === 'LOCAL';
              const pkgHoursLabel = Number(
                comp.packageHours ||
                  createdPayload.packageHours ||
                  createdPayload.localHours ||
                  (isLocalBooking
                    ? Number(booking.distanceKm || 0) <= 40
                      ? 4
                      : Number(booking.distanceKm || 0) <= 80
                      ? 8
                      : 12
                    : 0)
              );
              const bookedTotalForSplit = baseBookedTotal > 0 ? baseBookedTotal : Number(booking.estimatedFare || 0);
              const bookedSubtotal = Math.round(bookedTotalForSplit / 1.05);
              const bookedGstAmt = Math.max(0, bookedTotalForSplit - bookedSubtotal);
              const rawDriverAllowance = Number(booking.driverAllowance || 0);
              const rawPetFee = fMeta.hasPet ? Number(fMeta.petFee || 500) : 0;
              const splitAllowanceAmt = Math.min(rawDriverAllowance, bookedSubtotal);
              const splitPetFeeAmt = Math.min(rawPetFee, Math.max(0, bookedSubtotal - splitAllowanceAmt));
              const splitBaseFareAmt = Math.max(0, bookedSubtotal - splitAllowanceAmt - splitPetFeeAmt);
              return (
                <div className="p-3 sm:p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-1.5 sm:space-y-2 text-xs">
                  <h4 className="font-bold text-slate-700 uppercase tracking-wider mb-1.5">Fare & Invoice Breakdown</h4>
                  {bookedTotalForSplit > 0 && (
                    <>
                      <div className="flex justify-between">
                        <span className="text-slate-500">
                          {isLocalBooking && pkgHoursLabel > 0
                            ? `Package Fare (${pkgHoursLabel} hrs / ${Number(booking.distanceKm || 0)} km):`
                            : 'Base Fare:'}
                        </span>
                        <span className="font-semibold text-slate-800">₹{splitBaseFareAmt.toFixed(2)}</span>
                      </div>
                      {splitAllowanceAmt > 0 && (
                        <div className="flex justify-between">
                          <span className="text-slate-500">Driver Bata (Allowance):</span>
                          <span className="font-semibold text-slate-800">+₹{splitAllowanceAmt.toFixed(2)}</span>
                        </div>
                      )}
                      {splitPetFeeAmt > 0 && (
                        <div className="flex justify-between text-amber-800">
                          <span>Pet Convenience Fee{fMeta.petType ? ` (${fMeta.petType.charAt(0).toUpperCase() + fMeta.petType.slice(1).toLowerCase()})` : ''}:</span>
                          <span className="font-semibold">+₹{splitPetFeeAmt.toFixed(2)}</span>
                        </div>
                      )}
                      {bookedGstAmt > 0 && (
                        <div className="flex justify-between">
                          <span className="text-slate-500">GST (5%):</span>
                          <span className="font-semibold text-slate-800">+₹{bookedGstAmt.toFixed(2)}</span>
                        </div>
                      )}
                    </>
                  )}
                  {(extraHourChargeAmt > 0 || extraKmChargeAmt > 0) && baseBookedTotal > 0 && (
                    <>
                      <div className="flex justify-between pt-1 border-t border-slate-200/80">
                        <span className="text-slate-600 font-medium">
                          Booked Package Total{pkgHoursLabel > 0 ? ` (${pkgHoursLabel} hrs)` : ''}:
                        </span>
                        <span className="font-semibold text-slate-800">₹{baseBookedTotal.toFixed(2)}</span>
                      </div>
                      {extraHourChargeAmt > 0 && (
                        <div className="flex justify-between text-indigo-700">
                          <span>
                            Extra Time ({extraHoursCount} hr{extraHoursCount === 1 ? '' : 's'} × ₹{extraHourRateAmt}/hr):
                          </span>
                          <span className="font-bold">+₹{extraHourChargeAmt.toFixed(2)}</span>
                        </div>
                      )}
                      {extraKmChargeAmt > 0 && (
                        <div className="flex justify-between text-indigo-700">
                          <span>
                            Extra Distance ({extraKmCount} km × ₹{extraKmRateAmt}/km):
                          </span>
                          <span className="font-bold">+₹{extraKmChargeAmt.toFixed(2)}</span>
                        </div>
                      )}
                    </>
                  )}
                  <div className="flex justify-between pt-1 border-t border-slate-200">
                    <span className="text-slate-600 font-semibold">Base Estimated Total:</span>
                    <span className="font-bold text-slate-900">₹{Number(booking.estimatedFare).toFixed(2)}</span>
                  </div>
                  <div className={`p-2.5 rounded-lg border flex flex-col gap-1.5 my-1.5 ${
                    booking.advancePaymentStatus === 'PAID'
                      ? 'bg-emerald-50/80 border-emerald-200'
                      : 'bg-amber-50/80 border-amber-200'
                  }`}>
                    <div className="flex justify-between items-center">
                      <span className={`font-semibold ${booking.advancePaymentStatus === 'PAID' ? 'text-emerald-900' : 'text-amber-900'}`}>
                        Advance Collection:
                      </span>
                      <span className={`font-bold px-2 py-0.5 rounded text-[11px] ${
                        booking.advancePaymentStatus === 'PAID'
                          ? 'bg-emerald-600 text-white'
                          : 'bg-amber-600 text-white'
                      }`}>
                        ₹{Number(booking.advanceAmount).toFixed(2)} ({booking.advancePaymentStatus === 'PAID' ? 'PAID ✓' : 'PENDING'})
                      </span>
                    </div>

                    {booking.advancePaymentStatus === 'PENDING' ? (
                      <button
                        type="button"
                        disabled={updatingAdvance}
                        onClick={() => handleUpdateAdvanceStatus('PAID')}
                        className="w-full mt-1 py-1.5 px-3 bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white rounded text-xs font-bold transition flex items-center justify-center gap-1.5 shadow-sm"
                      >
                        {updatingAdvance ? (
                          <span>Updating Payment...</span>
                        ) : (
                          <>
                            <span>✓ Mark Advance as Paid (Cash / UPI Received)</span>
                          </>
                        )}
                      </button>
                    ) : (
                      <div className="flex items-center justify-between text-[11px] text-emerald-800 pt-0.5">
                        <span className="font-medium">✓ Advance payment updated and synced to Customer App</span>
                        <button
                          type="button"
                          disabled={updatingAdvance}
                          onClick={() => handleUpdateAdvanceStatus('PENDING')}
                          className="text-[10px] text-slate-500 hover:text-rose-600 underline ml-2"
                        >
                          Revert to Pending
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="flex justify-between text-slate-700">
                    <span>Base Balance (75%):</span>
                    <span className="font-bold">₹{Number(booking.balanceAmount).toFixed(2)} ({booking.balancePaymentStatus})</span>
                  </div>
                  {(extraAddons > 0 || comp.isCompleted) && (
                    <div className="pt-1.5 border-t border-slate-200 space-y-1">
                      {comp.expenseItems.map((item) => (
                        <div key={item.key} className="flex justify-between text-amber-700">
                          <span>{item.label} (Driver Added):</span>
                          <span className="font-bold">+₹{item.amount.toFixed(2)}</span>
                        </div>
                      ))}
                      <div className="flex justify-between text-slate-900 font-bold pt-1 border-t border-slate-200">
                        <span>Exact Trip Total{extraAddons > 0 ? ' (incl. Driver Charges)' : ''}:</span>
                        <span>₹{finalTotalFare.toFixed(2)}</span>
                      </div>
                      <div className="flex justify-between text-indigo-900 font-bold">
                        <span>Final Invoice Balance to Bill:</span>
                        <span>₹{finalBalanceToBill.toFixed(2)}</span>
                      </div>
                    </div>
                  )}

                  {/* Trip Completion Payment Method Badge (Admin UPI QR vs Cash Collected vs Full Paid vs Pay Later) */}
                  {(() => {
                    const hasPayLater = comp.isPayLater;
                    const isUpi = comp.paymentMethod === 'UPI_QR' || comp.paymentMethod === 'RAZORPAY' || comp.paymentMethod === 'NET_BANKING';

                    if (!comp.paymentMethod && !hasPayLater && !comp.isCompleted) return null;

                    return (
                      <div className="space-y-2 mt-2">
                        <div className={`p-2 rounded-lg border flex items-center justify-between text-xs font-bold ${
                          hasPayLater && !comp.isBalancePaid
                            ? 'bg-amber-50 text-amber-950 border-amber-200'
                            : isUpi
                            ? 'bg-sky-50 text-sky-950 border-sky-200'
                            : 'bg-emerald-50 text-emerald-950 border-emerald-200'
                        }`}>
                          <span className="flex items-center gap-1.5">
                            <IconPayments className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                            <span>Balance Collection:</span>
                          </span>
                          <span className={`px-2 py-0.5 rounded-md border text-[10.5px] font-black uppercase tracking-wide ${
                            hasPayLater && !comp.isBalancePaid
                              ? 'bg-amber-100 text-amber-900 border-amber-300'
                              : isUpi
                              ? 'bg-sky-100 text-sky-900 border-sky-300'
                              : 'bg-emerald-100 text-emerald-900 border-emerald-300'
                          }`}>
                            {comp.paymentBadgeLabel}
                          </span>
                        </div>

                        {/* Admin Action Box for Pay Later */}
                        {hasPayLater && booking.balancePaymentStatus !== 'PAID' && booking.status !== BookingStatus.CANCELLED && booking.status !== 'CANCELLED' && (
                          <div className="p-3 bg-amber-50 rounded-xl border-2 border-amber-300 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 shadow-xs">
                            <div>
                              <div className="flex items-center gap-1.5">
                                <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
                                <span className="font-extrabold text-amber-900 text-xs uppercase tracking-wide">
                                  Customer Pay Later Active
                                </span>
                              </div>
                              <p className="text-[11px] text-amber-800 mt-0.5">
                                Driver collected ₹0. Remaining balance to collect from passenger: <strong className="text-amber-950 font-black">₹{finalBalanceToBill.toLocaleString('en-IN')}</strong>
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setRecordPaymentTxnRef('');
                                setRecordPaymentNotes('');
                                setShowRecordPaymentModal(true);
                              }}
                              className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs rounded-lg shadow-xs inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition cursor-pointer"
                            >
                              <IconPayments className="w-3.5 h-3.5" />
                              <span>Record Balance Payment</span>
                            </button>
                          </div>
                        )}

                        {hasPayLater && booking.balancePaymentStatus === 'PAID' && (
                          <div className="p-2.5 bg-emerald-50 rounded-xl border border-emerald-300 flex items-center justify-between text-xs shadow-xs">
                            <span className="font-bold text-emerald-900 flex items-center gap-1.5">
                              <span className="w-2 h-2 rounded-full bg-emerald-500" />
                              <span>Admin Collected Balance (₹{Number(booking.balanceAmount).toLocaleString('en-IN')})</span>
                            </span>
                            <span className="px-2 py-0.5 bg-emerald-100 text-emerald-800 border border-emerald-300 rounded font-black text-[10px] uppercase tracking-wider">
                              Payment Reconciled in Ledger
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>
              );
            })()}

            {/* Vendor Cost & Trip Commercials Management */}
            <div className="p-3.5 sm:p-4 rounded-xl border border-indigo-200 bg-indigo-50/40 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center space-x-1.5">
                  <IconCash className="w-4 h-4 text-indigo-950 shrink-0" />
                  <h4 className="font-extrabold text-indigo-950 uppercase tracking-wider">
                    Vendor Cost & Trip Commercials
                  </h4>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {data?.driverWalletState && (
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10.5px] font-black border ${
                        Number(data.driverWalletState.rawWithdrawableBalance) < 0
                          ? 'bg-rose-100 text-rose-800 border-rose-300'
                          : data.driverWalletState.isFullAmountWithdrawn
                          ? 'bg-amber-100 text-amber-800 border-amber-300'
                          : 'bg-slate-100 text-slate-700 border-slate-200'
                      }`}
                    >
                      Wallet:{' '}
                      {Number(data.driverWalletState.rawWithdrawableBalance) < 0
                        ? `-₹${Math.abs(Number(data.driverWalletState.rawWithdrawableBalance)).toLocaleString('en-IN')}`
                        : `₹${Number(data.driverWalletState.rawWithdrawableBalance).toLocaleString('en-IN')}`}
                    </span>
                  )}
                  <span
                    className={`px-2 py-0.5 rounded-md text-[11px] font-black border flex items-center gap-1 ${
                      driverPayStatus === 'PAID'
                        ? 'bg-emerald-100 text-emerald-800 border-emerald-300 shadow-xs'
                        : 'bg-amber-100 text-amber-800 border-amber-300 shadow-xs'
                    }`}
                  >
                    {driverPayStatus === 'PAID' ? 'PAID (SETTLED)' : 'VENDOR PENDING'}
                  </span>
                </div>
              </div>

              {/* Profit & Commercials Quick Summary Bar */}
              {(() => {
                const commercialsComp = getDriverCompletionSummary(booking);
                const customerGrandTotal = commercialsComp.exactGrandTotal;
                const vendorCostNum = Math.max(0, Number(driverPayeeVal || 0));
                const bataNum = Math.max(0, Number(driverAllowanceVal || 0));
                const totalDriverEarning = vendorCostNum + bataNum;
                const marginVsVendor = customerGrandTotal - totalDriverEarning;
                return (
                  <div className="grid grid-cols-3 gap-2 bg-white p-2.5 rounded-lg border border-indigo-100 text-center shadow-2xs">
                    <div>
                      <span className="text-[10px] text-slate-500 font-bold block uppercase">Customer Total</span>
                      <span className="text-xs sm:text-sm font-extrabold text-slate-900 font-mono">
                        ₹{customerGrandTotal.toFixed(2)}
                      </span>
                    </div>
                    <div className="border-x border-slate-100">
                      <span className="text-[10px] text-indigo-600 font-bold block uppercase">
                        Driver Earning
                      </span>
                      <span className="text-xs sm:text-sm font-extrabold text-indigo-700 font-mono block">
                        ₹{totalDriverEarning.toFixed(2)}
                      </span>
                      {bataNum > 0 && (
                        <span className="text-[9.5px] font-semibold text-slate-500 block">
                          ₹{vendorCostNum.toLocaleString('en-IN')} + ₹{bataNum.toLocaleString('en-IN')} bata
                        </span>
                      )}
                    </div>
                    <div>
                      <span className="text-[10px] text-emerald-600 font-bold block uppercase">Net Profit Margin</span>
                      <span
                        className={`text-xs sm:text-sm font-extrabold font-mono ${
                          marginVsVendor >= 0 ? 'text-emerald-700' : 'text-rose-600'
                        }`}
                      >
                        {marginVsVendor >= 0 ? '+' : ''}
                        ₹{marginVsVendor.toFixed(2)}
                      </span>
                    </div>
                  </div>
                );
              })()}

              {/* Auto-Fetched Pricing & Tariffs Banner */}
              {data?.driverTariff && (
                <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-2 bg-white/90 border border-indigo-200 rounded-lg text-[11px]">
                  <div className="text-slate-700 leading-snug">
                    <span className="font-extrabold text-indigo-900">Tariff ({data.driverTariff.category} • {data.driverTariff.tripType}): </span>
                    {data.driverTariff.isLocal ? (
                      <span>
                        {data.driverTariff.packageHours}h / {data.driverTariff.includedKm} km Base ₹{data.driverTariff.driverPackageBasePrice}
                        {' • '}Extra ₹{data.driverTariff.driverExtraKmRate}/km, ₹{data.driverTariff.driverExtraHourRate}/hr
                      </span>
                    ) : (
                      <span>
                        ₹{data.driverTariff.driverBaseRatePerKm}/km
                        {' • '}Extra ₹{data.driverTariff.driverExtraKmRate}/km
                        {data.driverTariff.extraKm > 0 ? ` (${data.driverTariff.extraKm} extra km)` : ''}
                      </span>
                    )}
                    {data.driverTariff.appliedNightCharge > 0 ? ` • Night ₹${data.driverTariff.appliedNightCharge}` : ''}
                    {` • Policy Bata ₹${data.driverTariff.computedDriverAllowance}`}
                  </div>
                  <button
                    type="button"
                    onClick={handleApplyLiveTariff}
                    className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-[10.5px] rounded-md shadow-2xs shrink-0 cursor-pointer"
                  >
                    Auto-Fill from Pricing & Tariffs (₹{data.driverTariff.computedTotalDriverEarning})
                  </button>
                </div>
              )}

              {/* Full Withdrawal Warning Banner */}
              {data?.driverWalletState?.isFullAmountWithdrawn && (
                <div className="px-3 py-2 bg-amber-50 border border-amber-300 rounded-lg text-[11px] font-semibold text-amber-900">
                  Full amount already withdrawn by driver (Settled ₹{Number(data.driverWalletState.settledPayouts || 0).toLocaleString('en-IN')}). Standard updates are locked unless confirmed as a post-withdrawal adjustment.
                </div>
              )}

              {/* Commercial Inputs */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                {/* Vendor Cost Input */}
                <div className="col-span-2 sm:col-span-1">
                  <label className="block text-[11px] font-extrabold text-indigo-950 mb-1">
                    Vendor Cost (₹) *
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="50"
                    value={driverPayeeVal}
                    onChange={(e) => {
                      setDriverPayeeVal(e.target.value);
                      setDriverPayError(null);
                      setPostWithdrawalPrompt(null);
                    }}
                    placeholder="e.g. 1000"
                    className="w-full px-2.5 py-1.5 bg-white border border-indigo-300 rounded-lg font-mono font-bold text-xs text-indigo-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 shadow-2xs"
                  />
                  <span className="text-[9.5px] text-slate-500 mt-0.5 block">Base/km + overages + night</span>
                </div>

                {/* Driver Bata Input */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-[11px] font-bold text-slate-700">
                      Driver Bata (₹)
                    </label>
                  </div>
                  <input
                    type="number"
                    min="0"
                    step="50"
                    value={driverAllowanceVal}
                    onChange={(e) => {
                      setDriverAllowanceVal(e.target.value);
                      setDriverPayError(null);
                      setPostWithdrawalPrompt(null);
                    }}
                    placeholder="e.g. 0"
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg font-mono text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 font-bold"
                  />
                  <div className="flex flex-col gap-0.5 mt-1">
                    <span className="text-[9.5px] text-slate-500 leading-tight">
                      Tariff: ₹{data?.driverTariff?.computedDriverAllowance ?? chauffeurCalc?.totalAllowance ?? 0}
                    </span>
                    {data?.driverTariff &&
                      parseFloat(driverAllowanceVal || '0') !== Number(data.driverTariff.computedDriverAllowance) && (
                        <button
                          type="button"
                          onClick={() => setDriverAllowanceVal(String(data.driverTariff.computedDriverAllowance))}
                          className="text-[9.5px] font-bold text-indigo-600 hover:text-indigo-800 underline text-left cursor-pointer"
                        >
                          Reset to Tariff (₹{data.driverTariff.computedDriverAllowance})
                        </button>
                      )}
                  </div>
                </div>

                {/* Package Base (LOCAL) OR Km Price (OUTSTATION/AIRPORT) */}
                {data?.driverTariff?.isLocal ? (
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      {data.driverTariff.packageHours}h Package (₹)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="50"
                      value={packageBaseVal}
                      onChange={(e) => {
                        const nextPkg = e.target.value;
                        setPackageBaseVal(nextPkg);
                        setDriverPayeeVal(String(computeVendorFromRates({ pkgBase: nextPkg })));
                      }}
                      placeholder="1000"
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg font-mono text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                    <span className="text-[9.5px] text-slate-500 mt-0.5 block">
                      Incl. {data.driverTariff.includedKm} km
                    </span>
                  </div>
                ) : (
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Km Price (₹/Km)
                    </label>
                    <input
                      type="number"
                      min="1"
                      step="0.5"
                      value={kmRateVal}
                      onChange={(e) => {
                        const newRate = e.target.value;
                        setKmRateVal(newRate);
                        setDriverPayeeVal(String(computeVendorFromRates({ kmRate: newRate })));
                      }}
                      placeholder="13"
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg font-mono text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                    <span className="text-[9.5px] text-slate-500 mt-0.5 block">Base rate / km</span>
                  </div>
                )}

                {/* Extra Km Price */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Extra (₹/Km)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={extraKmRateVal}
                    onChange={(e) => {
                      const nextEx = e.target.value;
                      setExtraKmRateVal(nextEx);
                      setDriverPayeeVal(String(computeVendorFromRates({ extraKmRate: nextEx })));
                    }}
                    placeholder="15"
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg font-mono text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  <span className="text-[9.5px] text-slate-500 mt-0.5 block">
                    {data?.driverTariff?.extraKm > 0 ? `${data.driverTariff.extraKm} extra km` : 'After limit rate'}
                  </span>
                </div>

                {/* Extra Hour Rate (LOCAL) or Night Charge (Non-LOCAL) */}
                {data?.driverTariff?.isLocal ? (
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Extra Hr (₹/Hr)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="10"
                      value={extraHrRateVal}
                      onChange={(e) => {
                        const nextHr = e.target.value;
                        setExtraHrRateVal(nextHr);
                        setDriverPayeeVal(String(computeVendorFromRates({ extraHrRate: nextHr })));
                      }}
                      placeholder="150"
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg font-mono text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                    <span className="text-[9.5px] text-slate-500 mt-0.5 block">
                      {data.driverTariff.extraHours > 0 ? `${data.driverTariff.extraHours} extra hr` : 'Per extra hr'}
                    </span>
                  </div>
                ) : (
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Night Charge (₹)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="50"
                      value={nightChargeVal}
                      onChange={(e) => {
                        const nextNight = e.target.value;
                        setNightChargeVal(nextNight);
                        setDriverPayeeVal(String(computeVendorFromRates({ nightCharge: nextNight })));
                      }}
                      placeholder="0"
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg font-mono text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                    <span className="text-[9.5px] text-slate-500 mt-0.5 block">
                      Tariff night: ₹{data?.driverTariff?.configuredNightCharge ?? 0}
                    </span>
                  </div>
                )}
              </div>

              {/* Local Night Charge & Compute Strip */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                {data?.driverTariff?.isLocal && (
                  <div className="flex items-center gap-2">
                    <label className="text-[11px] font-bold text-slate-700">Night Charge (₹):</label>
                    <input
                      type="number"
                      min="0"
                      step="50"
                      value={nightChargeVal}
                      onChange={(e) => {
                        const nextNight = e.target.value;
                        setNightChargeVal(nextNight);
                        setDriverPayeeVal(String(computeVendorFromRates({ nightCharge: nextNight })));
                      }}
                      className="w-24 px-2 py-1 bg-white border border-slate-300 rounded-lg font-mono text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                    <span className="text-[9.5px] text-slate-500">
                      (Tariff: ₹{data.driverTariff.configuredNightCharge})
                    </span>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => setDriverPayeeVal(String(computeVendorFromRates()))}
                  className="ml-auto px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 font-bold text-xs rounded-lg transition text-center shadow-2xs cursor-pointer"
                >
                  {data?.driverTariff?.isLocal
                    ? `Compute Local (₹${packageBaseVal || 0}${
                        Number(data?.driverTariff?.extraKm || 0) > 0
                          ? ` + ${data.driverTariff.extraKm}km × ₹${extraKmRateVal}`
                          : ''
                      }${
                        Number(data?.driverTariff?.extraHours || 0) > 0
                          ? ` + ${data.driverTariff.extraHours}hr × ₹${extraHrRateVal}`
                          : ''
                      }${Number(nightChargeVal || 0) > 0 ? ` + ₹${nightChargeVal} night` : ''})`
                    : `Compute (${Number(data?.driverTariff?.billableKm || booking.distanceKm || 0)} km × ₹${kmRateVal || 13}${
                        Number(nightChargeVal || 0) > 0 ? ` + ₹${nightChargeVal} night` : ''
                      })`}
                </button>
              </div>

              {/* Error / Post-Withdrawal Adjustment Confirmation Box */}
              {driverPayError && (
                <div className="p-3 bg-rose-50 border border-rose-300 rounded-xl space-y-2">
                  <p className="text-xs font-extrabold text-rose-800">{driverPayError}</p>
                  {postWithdrawalPrompt && (
                    <div className="space-y-2">
                      <p className="text-[11px] font-semibold text-rose-900">
                        {postWithdrawalPrompt.proposedDelta > 0
                          ? `If you proceed as a post-withdrawal adjustment, +₹${postWithdrawalPrompt.proposedDelta.toLocaleString('en-IN')} additional amount will be credited to Driver Wallet (projected wallet: ₹${postWithdrawalPrompt.projectedRawWithdrawableBalance.toLocaleString('en-IN')}).`
                          : postWithdrawalPrompt.proposedDelta < 0
                          ? `If you proceed as a post-withdrawal adjustment, ₹${Math.abs(postWithdrawalPrompt.proposedDelta).toLocaleString('en-IN')} will be deducted — Driver Wallet will show ${
                              postWithdrawalPrompt.projectedRawWithdrawableBalance < 0
                                ? `-₹${Math.abs(postWithdrawalPrompt.projectedRawWithdrawableBalance).toLocaleString('en-IN')}`
                                : `₹${postWithdrawalPrompt.projectedRawWithdrawableBalance.toLocaleString('en-IN')}`
                            }.`
                          : 'Confirm post-withdrawal adjustment to proceed.'}
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={savingDriverPay}
                          onClick={() => handleSaveDriverPayment(true)}
                          className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white font-extrabold text-[11px] rounded-lg shadow-2xs cursor-pointer"
                        >
                          {savingDriverPay ? 'Applying...' : 'Confirm Post-Withdrawal Adjustment'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setPostWithdrawalPrompt(null);
                            setDriverPayError(null);
                          }}
                          className="px-3 py-1.5 bg-white border border-slate-300 text-slate-700 font-bold text-[11px] rounded-lg cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {driverPayNotice && (
                <div className="px-3 py-2 bg-emerald-50 border border-emerald-300 rounded-lg text-[11px] font-bold text-emerald-800">
                  {driverPayNotice}
                </div>
              )}

              {/* Status & Save Button */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t border-indigo-100">
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-bold text-slate-700">Payout Status:</span>
                  <select
                    value={driverPayStatus}
                    onChange={(e) => setDriverPayStatus(e.target.value)}
                    className="px-2 py-1 bg-white border border-slate-300 rounded-md text-xs text-slate-900 font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="PENDING">PENDING</option>
                    <option value="PAID">PAID (Settled)</option>
                  </select>
                </div>

                <button
                  type="button"
                  disabled={savingDriverPay}
                  onClick={() => handleSaveDriverPayment(false)}
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-extrabold text-xs rounded-xl shadow-xs transition flex items-center justify-center space-x-1.5 cursor-pointer"
                >
                  <IconCash className="w-3.5 h-3.5" />
                  <span>
                    {savingDriverPay
                      ? 'Saving Vendor Cost...'
                      : `Update Driver Payout (₹${(
                          Math.max(0, Number(driverPayeeVal || 0)) +
                          Math.max(0, Number(driverAllowanceVal || 0))
                        ).toLocaleString('en-IN')})`}
                  </span>
                </button>
              </div>
            </div>

            {/* Audit Log Trail */}
            <div className="space-y-2">
              <h4 className="text-xs font-bold uppercase text-slate-700 tracking-wider">
                Audit Trail ({auditLogs.length})
              </h4>
              <div className="max-h-44 overflow-y-auto space-y-1.5 pr-1">
                {auditLogs.map((log: any) => (
                  <div key={log.id} className="p-2.5 rounded-lg border border-slate-200 bg-white text-xs">
                    <div className="flex justify-between items-center text-slate-500 text-[10px]">
                      <span className="font-bold text-slate-700">{log.action}</span>
                      <span>{new Date(log.createdAt).toLocaleString()}</span>
                    </div>
                    {log.reason && <p className="text-slate-600 mt-1">{log.reason}</p>}
                    <p className="text-[10px] text-slate-400 mt-0.5">Actor: {log.actorUser?.fullName || log.actorUserId}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Record Customer Balance Payment Modal */}
      {showRecordPaymentModal && booking && (
        <div
          className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-fade-in"
          onClick={() => setShowRecordPaymentModal(false)}
        >
          <div
            className="bg-white rounded-2xl max-w-md w-full overflow-hidden shadow-2xl relative border border-slate-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between">
              <div>
                <h3 className="font-extrabold text-sm sm:text-base flex items-center gap-2">
                  <IconPayments className="w-5 h-5 text-amber-400" />
                  <span>Record Customer Balance Payment</span>
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Booking #{booking.humanReadableRef} • {booking.customer?.user?.fullName || 'Customer'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowRecordPaymentModal(false)}
                className="w-7 h-7 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white flex items-center justify-center transition"
              >
                <IconX className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="p-3 bg-amber-50 rounded-xl border border-amber-200 flex items-center justify-between">
                <div>
                  <span className="text-xs text-amber-800 font-bold block">Balance Fare Due:</span>
                  <span className="text-2xl font-black text-amber-950 font-mono">₹{Number(booking.balanceAmount).toLocaleString('en-IN')}</span>
                </div>
                <span className="px-2.5 py-1 bg-amber-100 text-amber-800 border border-amber-300 rounded-md font-bold text-[11px] uppercase tracking-wider">
                  Pay Later
                </span>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  Collection Method
                </label>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setRecordPaymentMethod('UPI_QR')}
                    className={`py-2 px-2 rounded-xl border text-xs font-bold text-center transition ${
                      recordPaymentMethod === 'UPI_QR'
                        ? 'bg-emerald-50 border-emerald-500 text-emerald-800 shadow-xs ring-2 ring-emerald-500/20'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    Admin UPI QR
                  </button>
                  <button
                    type="button"
                    onClick={() => setRecordPaymentMethod('CASH')}
                    className={`py-2 px-2 rounded-xl border text-xs font-bold text-center transition ${
                      recordPaymentMethod === 'CASH'
                        ? 'bg-emerald-50 border-emerald-500 text-emerald-800 shadow-xs ring-2 ring-emerald-500/20'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    Direct Cash
                  </button>
                  <button
                    type="button"
                    onClick={() => setRecordPaymentMethod('NET_BANKING')}
                    className={`py-2 px-2 rounded-xl border text-xs font-bold text-center transition ${
                      recordPaymentMethod === 'NET_BANKING'
                        ? 'bg-emerald-50 border-emerald-500 text-emerald-800 shadow-xs ring-2 ring-emerald-500/20'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    Net Banking
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Transaction / UTR Reference
                </label>
                <input
                  type="text"
                  value={recordPaymentTxnRef}
                  onChange={(e) => setRecordPaymentTxnRef(e.target.value)}
                  placeholder="e.g. UPI Ref / Bank UTR / Receipt No."
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Reconciliation Notes
                </label>
                <input
                  type="text"
                  value={recordPaymentNotes}
                  onChange={(e) => setRecordPaymentNotes(e.target.value)}
                  placeholder="e.g. Paid by passenger to Admin QR at office"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowRecordPaymentModal(false)}
                  className="px-4 py-2 border border-slate-300 hover:bg-slate-100 text-slate-700 font-bold text-xs rounded-xl transition"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={recordingPayment}
                  onClick={handleSaveRecordPayment}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-extrabold text-xs rounded-xl shadow-xs transition inline-flex items-center gap-1.5"
                >
                  <IconPayments className="w-4 h-4" />
                  <span>{recordingPayment ? 'Recording...' : `Confirm & Reconcile (₹${Number(booking.balanceAmount).toLocaleString('en-IN')})`}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Fullscreen Photo Lightbox Modal */}
      {previewImage && (
        <div
          className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in"
          onClick={() => setPreviewImage(null)}
        >
          <div
            className="bg-slate-900 border border-slate-700 rounded-2xl max-w-2xl w-full overflow-hidden shadow-2xl relative"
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
            <div className="p-4 flex items-center justify-center bg-black/60 max-h-[70vh] overflow-hidden">
              <img
                src={previewImage.url}
                alt={previewImage.title}
                className="max-h-[65vh] w-auto max-w-full rounded-lg object-contain shadow-lg"
                onError={(e) => handleAdminImageError(e, previewImage.url)}
              />
            </div>
          </div>
        </div>
      )}

      {/* Record Customer Refund Modal (From Details Drawer) */}
      {showDrawerRefundModal && (
        <div
          className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-fade-in"
          onClick={() => setShowDrawerRefundModal(false)}
        >
          <div
            className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-5 space-y-4 shadow-2xl relative"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <div className="flex items-center gap-2">
                <IconPayments className="w-4 h-4 text-emerald-600" />
                <h3 className="text-sm font-bold text-slate-900">
                  Process Customer Refund — {booking.humanReadableRef}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowDrawerRefundModal(false)}
                className="text-slate-400 hover:text-slate-700 p-1 text-sm font-bold"
              >
                ✕
              </button>
            </div>

            <div className="space-y-3.5 text-xs">
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 space-y-1.5">
                <div className="flex justify-between text-slate-600">
                  <span>Customer:</span>
                  <span className="font-bold text-slate-900">{booking.customer?.user?.fullName || 'Customer'}</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>Advance Paid:</span>
                  <span className="font-bold text-emerald-700">₹{advancePaid}</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>Cancellation Fee:</span>
                  <span className="font-bold text-rose-700">-₹{cancellationCharge}</span>
                </div>
                <div className="pt-2 border-t border-slate-200 flex justify-between items-center text-sm">
                  <span className="font-bold text-slate-900">Refund Due:</span>
                  <span className="font-black text-emerald-700 text-base">₹{refundDue}</span>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Refund Amount to Customer (₹)
                </label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={drawerRefundAmount}
                  onChange={(e) => setDrawerRefundAmount(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 font-mono font-bold"
                  placeholder="e.g. 1506"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Refund Method
                </label>
                <select
                  value={drawerRefundMethod}
                  onChange={(e) => setDrawerRefundMethod(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 font-bold"
                >
                  <option value="UPI">UPI Transfer (GPay / PhonePe / Paytm)</option>
                  <option value="BANK_TRANSFER">Bank NEFT / IMPS / RTGS</option>
                  <option value="ORIGINAL_GATEWAY">Razorpay / Original Gateway</option>
                  <option value="CASH">Cash Refund</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Transaction Reference / UTR (Optional)
                </label>
                <input
                  type="text"
                  value={drawerRefundTxnRef}
                  onChange={(e) => setDrawerRefundTxnRef(e.target.value)}
                  placeholder="e.g. UPI Ref #426789123456"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Reconciliation Notes (Optional)
                </label>
                <input
                  type="text"
                  value={drawerRefundNotes}
                  onChange={(e) => setDrawerRefundNotes(e.target.value)}
                  placeholder="e.g. Sent via UPI to customer's GPay number"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowDrawerRefundModal(false)}
                  className="px-4 py-2 border border-slate-300 hover:bg-slate-100 text-slate-700 font-bold text-xs rounded-xl transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={processingDrawerRefund}
                  onClick={handleDrawerProcessRefund}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 disabled:opacity-50 text-white font-extrabold text-xs rounded-xl shadow-xs transition inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <IconPayments className="w-4 h-4" />
                  <span>{processingDrawerRefund ? 'Processing...' : `Confirm Refund (₹${drawerRefundAmount || refundDue})`}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
