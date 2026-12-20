'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { adminWsClient } from '@/lib/wsClient';
import { IconAlert, IconCheck, IconX } from '@/components/Icons';

export interface CustomerTripUpdateAlert {
  eventId: string;
  bookingId: string;
  bookingRef: string;
  bookingStatus: string;
  driverAssigned: boolean;
  driverName?: string | null;
  customerName: string;
  customerPhone?: string;
  pickupAddress: string;
  dropAddress: string;
  scheduledAt?: string | null;
  summary: string;
  changes: string[];
  updatedAt: string;
}

export function TripUpdateAlertModal() {
  const router = useRouter();
  const [updates, setUpdates] = useState<CustomerTripUpdateAlert[]>([]);
  const [acknowledgingId, setAcknowledgingId] = useState<string | null>(null);
  const [dismissedIds, setDismissedIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    let isMounted = true;

    const checkUpdates = async () => {
      try {
        const res = await fetch('/api/admin/trip-updates/active');
        if (!res.ok) return;
        const data = await res.json();
        if (isMounted && data.success && Array.isArray(data.updates)) {
          setUpdates(data.updates);
        }
      } catch {
        // silent fallback
      }
    };

    checkUpdates();
    const unsubWs = adminWsClient.on('TRIP_UPDATE_ALERT', () => {
      checkUpdates();
    });
    const unsubStatus = adminWsClient.onStatusChange((connected) => {
      if (connected) checkUpdates();
    });
    return () => {
      isMounted = false;
      unsubWs();
      unsubStatus();
    };
  }, []);

  const visible = updates.filter((u) => !dismissedIds[u.eventId]);
  if (visible.length === 0) return null;

  const current = visible[0];

  const handleAcknowledge = async (eventId: string, navigateToBookings = false) => {
    setAcknowledgingId(eventId);
    try {
      await fetch('/api/admin/trip-updates/active', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ eventId }),
      });
      setUpdates((prev) => prev.filter((u) => u.eventId !== eventId));
      if (navigateToBookings) {
        router.push('/bookings');
      }
    } catch {
      setDismissedIds((prev) => ({ ...prev, [eventId]: true }));
    } finally {
      setAcknowledgingId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-[9990] flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
      <div className="bg-white rounded-xl shadow-2xl border border-amber-200 max-w-lg w-full overflow-hidden">
        <div className="bg-amber-500 text-white px-5 py-3.5 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <IconAlert className="w-5 h-5" />
            <div>
              <h3 className="font-bold text-sm tracking-wide uppercase">
                Customer Updated Trip ({visible.length})
              </h3>
              <p className="text-[11px] text-amber-50 font-medium">
                Booking #{current.bookingRef} • {current.customerName}
              </p>
            </div>
          </div>
          <button
            onClick={() => setDismissedIds((prev) => ({ ...prev, [current.eventId]: true }))}
            className="text-white/80 hover:text-white p-1"
            title="Dismiss"
          >
            <IconX className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-3 text-sm">
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-1 text-xs">
            <div className="font-semibold text-slate-800">
              {current.pickupAddress} → {current.dropAddress}
            </div>
            {current.driverAssigned && (
              <div className="text-emerald-700 font-semibold">
                Driver Notified: {current.driverName || 'Assigned Driver'}
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="text-xs font-bold uppercase text-slate-500">Changes Made</div>
            {current.changes.length > 0 ? (
              <ul className="list-disc pl-4 space-y-1 text-xs text-slate-800 font-medium">
                {current.changes.map((c, idx) => (
                  <li key={idx}>{c}</li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-slate-700">{current.summary}</p>
            )}
          </div>
        </div>

        <div className="bg-slate-50 px-5 py-3 border-t border-slate-200 flex items-center justify-end gap-2.5">
          <button
            onClick={() => handleAcknowledge(current.eventId, true)}
            disabled={acknowledgingId === current.eventId}
            className="px-3.5 py-2 rounded-lg text-xs font-bold border border-slate-300 text-slate-700 hover:bg-slate-100"
          >
            View in Bookings
          </button>
          <button
            onClick={() => handleAcknowledge(current.eventId, false)}
            disabled={acknowledgingId === current.eventId}
            className="px-4 py-2 rounded-lg text-xs font-bold bg-amber-600 text-white hover:bg-amber-700 flex items-center gap-1.5"
          >
            <IconCheck className="w-4 h-4" />
            {acknowledgingId === current.eventId ? 'Acknowledging...' : 'Acknowledge'}
          </button>
        </div>
      </div>
    </div>
  );
}
