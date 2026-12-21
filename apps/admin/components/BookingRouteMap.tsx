'use client';

import React, { useEffect, useRef, useState } from 'react';
import 'leaflet/dist/leaflet.css';
import { getOlaSnappedRoadPathAdmin } from '@/lib/olaMaps';

interface TrackingPoint {
  id?: string;
  lat: number;
  lng: number;
  recordedAt: string;
}

interface TripMeta {
  bookingId: string;
  humanReadableRef: string;
  status: string;
  tripType?: string;
  customerName: string;
  pickupAddress: string;
  pickupLat: number | null;
  pickupLng: number | null;
  dropAddress: string;
  dropLat: number | null;
  dropLng: number | null;
  actualPickupAddress?: string | null;
  actualPickupLat: number | null;
  actualPickupLng: number | null;
  actualStartedAt: string | null;
  actualDropAddress?: string | null;
  actualDropLat?: number | null;
  actualDropLng?: number | null;
  actualCompletedAt?: string | null;
  customerCurrentLat: number | null;
  customerCurrentLng: number | null;
  customerLocationUpdatedAt: string | null;
}

function isValidCoord(lat: unknown, lng: unknown): lat is number {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    !(lat === 0 && lng === 0)
  );
}

function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function bearingDegrees(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const toDeg = (rad: number) => (rad * 180) / Math.PI;
  const phi1 = toRad(lat1);
  const phi2 = toRad(lat2);
  const dLambda = toRad(lng2 - lng1);
  const y = Math.sin(dLambda) * Math.cos(phi2);
  const x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

function compassDirection(deg: number): string {
  const dirs = ['North', 'NE', 'East', 'SE', 'South', 'SW', 'West', 'NW'];
  return dirs[Math.round(deg / 45) % 8];
}

function fmtTime(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export default function BookingRouteMap({ bookingId }: { bookingId: string }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null);
  const layerRef = useRef<any>(null);

  const [points, setPoints] = useState<TrackingPoint[]>([]);
  const [tripMeta, setTripMeta] = useState<TripMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState(false);

  // Fetch tracking trail + start/end metadata for this booking
  useEffect(() => {
    let active = true;
    setLoading(true);
    fetch(`/api/admin/bookings/${bookingId}/tracking`)
      .then((r) => r.json())
      .then((data) => {
        if (!active) return;
        setPoints(Array.isArray(data.points) ? data.points : []);
        setTripMeta(data.tripMeta || null);
      })
      .catch(() => {
        if (!active) return;
        setPoints([]);
        setTripMeta(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [bookingId]);

  // Initialize Leaflet map once
  useEffect(() => {
    if (typeof window === 'undefined' || !containerRef.current) return;
    let mounted = true;

    import('leaflet').then((L) => {
      if (!mounted || !containerRef.current || mapRef.current) return;

      const map = L.map(containerRef.current, {
        center: [12.9141, 74.856],
        zoom: 12,
        zoomControl: true,
      });

      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap',
        maxZoom: 19,
      }).addTo(map);

      layerRef.current = L.layerGroup().addTo(map);
      mapRef.current = map;

      setTimeout(() => {
        mapRef.current?.invalidateSize();
      }, 200);
    });

    return () => {
      mounted = false;
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
        layerRef.current = null;
      }
    };
  }, []);

  // Re-invalidate size when toggling expanded height
  useEffect(() => {
    setTimeout(() => {
      mapRef.current?.invalidateSize();
    }, 150);
  }, [expanded]);

  // Draw route, direction arrows, start & end pins
  useEffect(() => {
    if (!mapRef.current || !layerRef.current || loading) return;
    let cancelled = false;

    import('leaflet').then(async (L) => {
      if (cancelled || !mapRef.current || !layerRef.current) return;
      const layer = layerRef.current;
      layer.clearLayers();

      const boundsPoints: [number, number][] = [];
      const isLocal = tripMeta?.tripType === 'LOCAL' || tripMeta?.tripType === 'LOCAL_RENTAL';
      const isCompleted = tripMeta?.status === 'TRIP_COMPLETED' || tripMeta?.status === 'COMPLETED';

      // Build trail coordinates (road-snapped if >= 2 GPS points)
      let trailCoords: [number, number][] = [];
      let isSnapped = false;

      if (points.length >= 2) {
        const snapped = await getOlaSnappedRoadPathAdmin(points).catch(() => null);
        if (cancelled) return;
        if (snapped && snapped.length >= 2) {
          trailCoords = snapped;
          isSnapped = true;
        } else {
          trailCoords = points.map((p) => [p.lat, p.lng]);
        }
      } else if (
        isValidCoord(tripMeta?.actualPickupLat, tripMeta?.actualPickupLng) &&
        isValidCoord(tripMeta?.actualDropLat, tripMeta?.actualDropLng)
      ) {
        trailCoords = [
          [tripMeta!.actualPickupLat!, tripMeta!.actualPickupLng!],
          [tripMeta!.actualDropLat!, tripMeta!.actualDropLng!],
        ];
      } else if (
        !isLocal &&
        isValidCoord(tripMeta?.pickupLat, tripMeta?.pickupLng) &&
        isValidCoord(tripMeta?.dropLat, tripMeta?.dropLng)
      ) {
        trailCoords = [
          [tripMeta!.pickupLat!, tripMeta!.pickupLng!],
          [tripMeta!.dropLat!, tripMeta!.dropLng!],
        ];
      }

      if (trailCoords.length >= 2) {
        trailCoords.forEach((c) => boundsPoints.push(c));

        if (isSnapped || points.length >= 2) {
          L.polyline(trailCoords, {
            color: '#ffffff',
            weight: 8,
            opacity: 0.85,
            lineCap: 'round',
            lineJoin: 'round',
          }).addTo(layer);

          L.polyline(trailCoords, {
            color: '#4f46e5',
            weight: 4.5,
            opacity: 0.95,
            dashArray: isSnapped ? undefined : '8, 6',
            lineCap: 'round',
            lineJoin: 'round',
          }).addTo(layer);
        } else {
          // Planned route line when no GPS trail yet
          L.polyline(trailCoords, {
            color: '#64748b',
            weight: 3.5,
            opacity: 0.75,
            dashArray: '6, 8',
            lineCap: 'round',
          }).addTo(layer);
        }

        // Directional arrows along chronological movement path
        let totalDistM = 0;
        for (let i = 1; i < trailCoords.length; i++) {
          totalDistM += haversineMeters(
            trailCoords[i - 1][0],
            trailCoords[i - 1][1],
            trailCoords[i][0],
            trailCoords[i][1]
          );
        }
        const arrowSpacingM = Math.max(80, totalDistM / 28);
        let distSinceLast = arrowSpacingM * 0.5;
        let lastBearing: number | null = null;
        let arrowCount = 0;

        for (let i = 1; i < trailCoords.length && arrowCount < 38; i++) {
          const [lat1, lng1] = trailCoords[i - 1];
          const [lat2, lng2] = trailCoords[i];
          const segDist = haversineMeters(lat1, lng1, lat2, lng2);
          if (segDist < 4) continue;

          const deg = bearingDegrees(lat1, lng1, lat2, lng2);
          const headingDelta =
            lastBearing === null ? 0 : Math.abs(((deg - lastBearing + 540) % 360) - 180);
          distSinceLast += segDist;

          if (distSinceLast >= arrowSpacingM || (headingDelta >= 55 && distSinceLast >= 25)) {
            const midLat = (lat1 + lat2) / 2;
            const midLng = (lng1 + lng2) / 2;
            const dirLabel = compassDirection(deg);
            const isTurn = headingDelta >= 55;
            const arrowBg = isTurn ? '#f59e0b' : '#4f46e5';

            const arrowIcon = L.divIcon({
              className: 'booking-route-dir-arrow',
              iconSize: [18, 18],
              iconAnchor: [9, 9],
              html: `
                <div style="
                  width: 18px; height: 18px; border-radius: 50%;
                  background: ${arrowBg}; border: 2px solid #ffffff;
                  box-shadow: 0 1px 4px rgba(15,23,42,0.45);
                  display: flex; align-items: center; justify-content: center;
                  transform: rotate(${deg.toFixed(1)}deg);
                ">
                  <svg width="10" height="10" viewBox="0 0 24 24" fill="#ffffff">
                    <path d="M12 2L4.5 20.29l.71.71L12 18l6.79 3 .71-.71z"/>
                  </svg>
                </div>
              `,
            });

            L.marker([midLat, midLng], { icon: arrowIcon })
              .bindTooltip(
                isTurn ? `Turned ${dirLabel} (${Math.round(deg)}°)` : `Moving ${dirLabel} (${Math.round(deg)}°)`,
                { direction: 'top', offset: [0, -8] }
              )
              .addTo(layer);

            distSinceLast = 0;
            lastBearing = deg;
            arrowCount++;
          }
        }
      }

      // START Pin (actual trip start GPS > first breadcrumb > booked pickup)
      const startLat = isValidCoord(tripMeta?.actualPickupLat, tripMeta?.actualPickupLng)
        ? tripMeta!.actualPickupLat!
        : points[0]?.lat ?? (isValidCoord(tripMeta?.pickupLat, tripMeta?.pickupLng) ? tripMeta!.pickupLat! : null);
      const startLng = isValidCoord(tripMeta?.actualPickupLat, tripMeta?.actualPickupLng)
        ? tripMeta!.actualPickupLng!
        : points[0]?.lng ?? (isValidCoord(tripMeta?.pickupLat, tripMeta?.pickupLng) ? tripMeta!.pickupLng! : null);

      if (isValidCoord(startLat, startLng)) {
        boundsPoints.push([startLat!, startLng!]);
        const startTime = fmtTime(tripMeta?.actualStartedAt || points[0]?.recordedAt);
        const startIcon = L.divIcon({
          className: 'booking-start-pin',
          iconSize: [72, 26],
          iconAnchor: [36, 13],
          html: `
            <div style="
              display: inline-flex; align-items: center; gap: 4px;
              background: #059669; color: #ffffff; padding: 3px 8px;
              border-radius: 999px; font-size: 10px; font-weight: 800;
              border: 2px solid #ffffff; box-shadow: 0 2px 8px rgba(0,0,0,0.4);
              white-space: nowrap;
            ">● START</div>
          `,
        });
        L.marker([startLat!, startLng!], { icon: startIcon })
          .bindTooltip(
            `<strong>Trip Start</strong>${startTime ? ` (${startTime})` : ''}<br/>${tripMeta?.actualPickupAddress || tripMeta?.pickupAddress || ''}`,
            { direction: 'top', offset: [0, -10] }
          )
          .addTo(layer);
      }

      // END / CURRENT Pin
      const lastPt = points.length > 0 ? points[points.length - 1] : null;
      const endLat = isCompleted && isValidCoord(tripMeta?.actualDropLat, tripMeta?.actualDropLng)
        ? tripMeta!.actualDropLat!
        : lastPt?.lat ?? (!isLocal && isValidCoord(tripMeta?.dropLat, tripMeta?.dropLng) ? tripMeta!.dropLat! : null);
      const endLng = isCompleted && isValidCoord(tripMeta?.actualDropLat, tripMeta?.actualDropLng)
        ? tripMeta!.actualDropLng!
        : lastPt?.lng ?? (!isLocal && isValidCoord(tripMeta?.dropLat, tripMeta?.dropLng) ? tripMeta!.dropLng! : null);

      if (isValidCoord(endLat, endLng)) {
        boundsPoints.push([endLat!, endLng!]);
        const endTime = fmtTime(tripMeta?.actualCompletedAt || lastPt?.recordedAt);
        const isLive = tripMeta?.status === 'TRIP_STARTED' || tripMeta?.status === 'DRIVER_EN_ROUTE';
        const endBg = isCompleted ? '#e11d48' : isLive ? '#0f172a' : '#e11d48';
        const endLabel = isCompleted ? '■ ENDED' : isLive ? '● LIVE' : '■ DROP';

        const endIcon = L.divIcon({
          className: 'booking-end-pin',
          iconSize: [74, 26],
          iconAnchor: [37, 13],
          html: `
            <div style="
              display: inline-flex; align-items: center; gap: 4px;
              background: ${endBg}; color: #ffffff; padding: 3px 8px;
              border-radius: 999px; font-size: 10px; font-weight: 800;
              border: 2px solid #ffffff; box-shadow: 0 2px 8px rgba(0,0,0,0.4);
              white-space: nowrap;
            ">${endLabel}</div>
          `,
        });
        L.marker([endLat!, endLng!], { icon: endIcon })
          .bindTooltip(
            `<strong>${isCompleted ? 'Trip Ended' : isLive ? 'Latest Driver GPS' : 'Booked Drop'}</strong>${endTime ? ` (${endTime})` : ''}<br/>${tripMeta?.actualDropAddress || (!isLocal ? tripMeta?.dropAddress : '') || ''}`,
            { direction: 'top', offset: [0, -10] }
          )
          .addTo(layer);
      }

      // Fit bounds cleanly
      if (boundsPoints.length >= 2) {
        mapRef.current.fitBounds(L.latLngBounds(boundsPoints), { padding: [36, 36], maxZoom: 16 });
      } else if (boundsPoints.length === 1) {
        mapRef.current.setView(boundsPoints[0], 14);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [points, tripMeta, loading]);

  return (
    <div className="p-3 sm:p-4 rounded-xl border border-slate-200 bg-white space-y-2.5">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div>
          <h4 className="font-bold text-slate-900 text-xs uppercase tracking-wider">
            Trip Route &amp; Movement Direction Map
          </h4>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {loading
              ? 'Loading GPS trail...'
              : points.length >= 2
              ? `${points.length} GPS points recorded • Start ${fmtTime(tripMeta?.actualStartedAt || points[0]?.recordedAt) || '--'} → ${
                  tripMeta?.actualCompletedAt
                    ? `Ended ${fmtTime(tripMeta.actualCompletedAt)}`
                    : `Latest ${fmtTime(points[points.length - 1]?.recordedAt) || '--'}`
                }`
              : 'Showing pickup / route locations (GPS trail appears once driver starts moving)'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="px-2.5 py-1 text-[11px] font-bold rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 transition"
        >
          {expanded ? 'Compact Map' : 'Expand Map'}
        </button>
      </div>

      <div
        className={`relative w-full ${expanded ? 'h-[460px]' : 'h-[260px]'} rounded-xl overflow-hidden border border-slate-200 bg-slate-100 transition-all`}
      >
        <div ref={containerRef} className="w-full h-full" />
      </div>

      {/* Compact Legend */}
      <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold text-slate-600 pt-0.5">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-600 inline-block" />
          Trip Start
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3.5 h-3.5 rounded-full bg-indigo-600 text-white text-[8px] inline-flex items-center justify-center">
            ▲
          </span>
          Direction
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3.5 h-3.5 rounded-full bg-amber-500 text-white text-[8px] inline-flex items-center justify-center">
            ▲
          </span>
          Turn / Reversal
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-sm bg-rose-600 inline-block" />
          Trip Ended / Drop
        </span>
      </div>
    </div>
  );
}
