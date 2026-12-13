'use client';

import React, { useEffect, useRef, useState } from 'react';
import 'leaflet/dist/leaflet.css';
import type { BookingStatus } from '@kandy-cabs/shared';
import { getOlaSnappedRoadPathAdmin } from '@/lib/olaMaps';

export interface DriverMapMarker {
  id: string;
  userId: string;
  user: { fullName: string; phone: string };
  licenseNumber: string;
  onlineStatus: boolean;
  verificationStatus?: string;
  currentLat: number | null;
  currentLng: number | null;
  lastPingAt: string | null;
  vehicles: { category: string; plateNumber: string }[];
  assignedBookings: {
    id: string;
    humanReadableRef: string;
    status: BookingStatus;
    tripType: string;
    pickupAddress: string;
    dropAddress: string;
  }[];
  languages?: string[];
}

interface LiveLeafletMapProps {
  drivers: DriverMapMarker[];
  selectedDriver: DriverMapMarker | null;
  onSelectDriver: (driver: DriverMapMarker | null) => void;
  breadcrumbs: { id?: string; lat: number; lng: number; recordedAt: string }[];
  areaFilter?: { lat: number; lng: number; radiusKm: number; label: string } | null;
}

export default function LiveLeafletMap({
  drivers,
  selectedDriver,
  onSelectDriver,
  breadcrumbs,
  areaFilter = null,
}: LiveLeafletMapProps) {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<any>(null);
  const markersLayerRef = useRef<any>(null);
  const polylineLayerRef = useRef<any>(null);
  const areaLayerRef = useRef<any>(null);
  const [mapTheme, setMapTheme] = useState<'osm' | 'hot'>('osm');
  const tileLayerRef = useRef<any>(null);
  const hasFittedInitialBounds = useRef(false);
  const markersMapRef = useRef<Map<string, any>>(new Map());
  const roadPathCacheRef = useRef<Map<string, [number, number][]>>(new Map());

  // Initialize Leaflet Map
  useEffect(() => {
    if (typeof window === 'undefined' || !mapContainerRef.current) return;

    let isMounted = true;

    // Dynamically import leaflet
    import('leaflet').then((L) => {
      if (!isMounted || !mapContainerRef.current) return;

      // Fix default marker icon issues if any standard icons used
      delete (L.Icon.Default.prototype as any)._getIconUrl;
      L.Icon.Default.mergeOptions({
        iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
        iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
        shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
      });

      if (!mapInstanceRef.current) {
        // Initial center: Bengaluru (12.9716, 77.5946)
        const map = L.map(mapContainerRef.current, {
          center: [12.9716, 77.5946],
          zoom: 12,
          zoomControl: false,
        });

        L.control.zoom({ position: 'bottomright' }).addTo(map);

        // Add OpenStreetMap Tile Layer
        const initialTile = L.tileLayer(
          mapTheme === 'hot'
            ? 'https://{s}.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png'
            : 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
          {
            attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a> contributors',
            maxZoom: 19,
          }
        ).addTo(map);

        tileLayerRef.current = initialTile;
        markersLayerRef.current = L.layerGroup().addTo(map);
        polylineLayerRef.current = L.layerGroup().addTo(map);
        areaLayerRef.current = L.layerGroup().addTo(map);

        mapInstanceRef.current = map;

        // Ensure Leaflet calculates container geometry accurately
        setTimeout(() => {
          if (mapInstanceRef.current) {
            mapInstanceRef.current.invalidateSize();
          }
        }, 200);

        const handleResize = () => {
          if (mapInstanceRef.current) {
            mapInstanceRef.current.invalidateSize();
          }
        };
        window.addEventListener('resize', handleResize);
      }
    });

    return () => {
      isMounted = false;
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }
    };
  }, []);

  // Update Tile Layer on Theme Change
  useEffect(() => {
    if (!mapInstanceRef.current || !tileLayerRef.current) return;
    import('leaflet').then((L) => {
      if (tileLayerRef.current && mapInstanceRef.current) {
        mapInstanceRef.current.removeLayer(tileLayerRef.current);
      }
      const newTile = L.tileLayer(
        mapTheme === 'hot'
          ? 'https://{s}.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png'
          : 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
        {
          attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a> contributors',
          maxZoom: 19,
        }
      ).addTo(mapInstanceRef.current);
      tileLayerRef.current = newTile;
    });
  }, [mapTheme]);

  const lastCenteredDriverIdRef = useRef<string | null>(null);

  // Update Driver Markers on Map (Smooth in-place updates without viewport jumping)
  useEffect(() => {
    if (!mapInstanceRef.current || !markersLayerRef.current) return;

    import('leaflet').then((L) => {
      const markersLayer = markersLayerRef.current;
      const validDriverLatLngs: [number, number][] = [];
      const activeIds = new Set<string>();

      const LIVE_GPS_STALE_MS = 5 * 60 * 1000;
      const now = Date.now();

      drivers.forEach((driver) => {
        let lat = driver.currentLat;
        let lng = driver.currentLng;

        if (typeof lat !== 'number' || typeof lng !== 'number') return;

        const hasActiveTrip = driver.assignedBookings.some(
          (b) => b.status === 'TRIP_STARTED' || b.status === 'DRIVER_EN_ROUTE'
        );
        const pingTs = driver.lastPingAt ? new Date(driver.lastPingAt).getTime() : NaN;
        const isFreshLivePing = !isNaN(pingTs) && now - pingTs <= LIVE_GPS_STALE_MS;
        // Always show active trip / en-route drivers; for idle drivers require online + fresh GPS ping
        if (!hasActiveTrip && (!driver.onlineStatus || !isFreshLivePing)) return;
        // Normalize Android emulator default coordinates (Googleplex 37.42, -122.08) or negative longitudes to Karnataka hub
        if ((Math.abs(lat - 37.42) < 1.0 && Math.abs(lng - (-122.08)) < 1.0) || lng < 0) {
          lat = 12.9716;
          lng = 77.5946;
        }
        validDriverLatLngs.push([lat, lng]);
        activeIds.add(driver.id);

        const isSelected = selectedDriver?.id === driver.id;
        const vehicle = driver.vehicles[0];
        const activeTripBooking = driver.assignedBookings.find((b) => b.status === 'TRIP_STARTED');
        const enRouteBooking = !activeTripBooking && driver.assignedBookings.find((b) => b.status === 'DRIVER_EN_ROUTE');

        const isTripInProgress = Boolean(activeTripBooking);
        const isEnRoute = Boolean(enRouteBooking);
        const isApproved = driver.verificationStatus === 'APPROVED';
        const isOnline = Boolean(driver.onlineStatus);

        let statusColor = '#10b981';
        let statusText = 'Idle / Available';

        if (!isApproved) {
          statusColor = '#f59e0b';
          statusText = driver.verificationStatus === 'REJECTED' ? 'KYC Rejected' : 'Pending Review';
        } else if (!isOnline) {
          statusColor = '#94a3b8';
          statusText = 'Offline';
        } else if (isTripInProgress) {
          statusColor = '#f59e0b';
          statusText = 'Trip in Progress';
        } else if (isEnRoute) {
          statusColor = '#3b82f6';
          statusText = 'En-Route';
        } else {
          statusColor = '#10b981';
          statusText = 'Idle / Available';
        }

        // Custom HTML DivIcon for Driver
        const customIcon = L.divIcon({
          className: 'custom-driver-leaflet-pin',
          iconSize: [44, 44],
          iconAnchor: [22, 22],
          popupAnchor: [0, -24],
          html: `
            <div style="position: relative; display: flex; flex-direction: column; align-items: center; cursor: pointer;">
              <!-- Pulsing Ring for Active Live Tracking -->
              <div style="
                position: absolute;
                top: 0;
                left: 0;
                width: 44px;
                height: 44px;
                border-radius: 50%;
                background: ${statusColor}33;
                border: 2px solid ${statusColor};
                animation: leafletPulse 2s infinite ease-in-out;
                z-index: 1;
              "></div>
              
              <!-- Car Pin Icon -->
              <div style="
                position: relative;
                z-index: 2;
                width: 36px;
                height: 36px;
                margin-top: 4px;
                border-radius: 12px;
                background: #0f172a;
                border: 2.5px solid ${isSelected ? '#ffffff' : statusColor};
                display: flex;
                align-items: center;
                justify-content: center;
                font-size: 18px;
                box-shadow: 0 4px 12px rgba(0,0,0,0.4);
                transform: ${isSelected ? 'scale(1.15)' : 'scale(1)'};
                transition: transform 0.2s;
              ">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" style="color: #ffffff;"><path d="M18.92 6.01C18.72 5.42 18.16 5 17.5 5h-11c-.66 0-1.21.42-1.42 1.01L3 12v8c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-1h12v1c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-8l-2.08-5.99zM6.85 7h10.29l1.04 3H5.81l1.04-3zM19 17H5v-4.66l.12-.34h13.77l.11.34V17z"/><circle cx="7.5" cy="14.5" r="1.5"/><circle cx="16.5" cy="14.5" r="1.5"/></svg>
              </div>

              <!-- Driver Name Tag on Map -->
              <div style="
                position: absolute;
                top: 42px;
                white-space: nowrap;
                background: rgba(15, 23, 42, 0.92);
                color: #ffffff;
                font-size: 10px;
                font-weight: 800;
                padding: 2px 7px;
                border-radius: 6px;
                border: 1px solid ${statusColor};
                box-shadow: 0 2px 6px rgba(0,0,0,0.3);
                z-index: 3;
                pointer-events: none;
              ">
                ${driver.user.fullName.split(' ')[0]}
              </div>
            </div>
          `,
        });

        // Popup Content
        const popupContent = `
          <div style="font-family: system-ui, sans-serif; min-width: 180px; padding: 4px;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
              <strong style="font-size: 13px; color: #0f172a;">${driver.user.fullName}</strong>
              <span style="font-size: 9px; font-weight: bold; padding: 2px 6px; border-radius: 4px; background: ${statusColor}22; color: ${statusColor}; border: 1px solid ${statusColor};">
                ${statusText}
              </span>
            </div>
            <div style="font-size: 11px; color: #475569; line-height: 1.4;">
              <div><strong>Phone:</strong> ${driver.user.phone}</div>
              <div><strong>Vehicle:</strong> ${vehicle?.plateNumber || 'N/A'} (${vehicle?.category || 'Standard'})</div>
              <div><strong>GPS:</strong> ${lat.toFixed(5)}, ${lng.toFixed(5)}</div>
              <div><strong>Last Ping:</strong> ${driver.lastPingAt ? new Date(driver.lastPingAt).toLocaleTimeString() : 'Just now'}</div>
            </div>
          </div>
        `;

        let marker = markersMapRef.current.get(driver.id);
        if (marker) {
          // Smoothly animate existing marker to new location without moving the map
          marker.setLatLng([lat, lng]);
          marker.setIcon(customIcon);
          marker.setPopupContent(popupContent);
          if (marker.isPopupOpen()) {
            marker.getPopup()?.setContent(popupContent);
          }
        } else {
          marker = L.marker([lat, lng], { icon: customIcon }).addTo(markersLayer);
          marker.on('click', () => {
            lastCenteredDriverIdRef.current = driver.id;
            onSelectDriver(driver);
            if (mapInstanceRef.current && typeof driver.currentLat === 'number' && typeof driver.currentLng === 'number') {
              mapInstanceRef.current.panTo([driver.currentLat, driver.currentLng], { animate: true, duration: 0.6 });
            }
          });
          marker.bindPopup(popupContent);
          markersMapRef.current.set(driver.id, marker);
        }

        if (isSelected && !marker.isPopupOpen()) {
          marker.openPopup();
        }
      });

      // Clean up markers for removed drivers
      markersMapRef.current.forEach((marker, id) => {
        if (!activeIds.has(id)) {
          markersLayer.removeLayer(marker);
          markersMapRef.current.delete(id);
        }
      });

      // Only fit bounds automatically once on initial page load
      if (!hasFittedInitialBounds.current && validDriverLatLngs.length > 0) {
        hasFittedInitialBounds.current = true;
        mapInstanceRef.current.fitBounds(L.latLngBounds(validDriverLatLngs), { padding: [60, 60], maxZoom: 15 });
      }

      // If a new driver selection happened explicitly, center once
      if (selectedDriver && lastCenteredDriverIdRef.current !== selectedDriver.id && typeof selectedDriver.currentLat === 'number' && typeof selectedDriver.currentLng === 'number') {
        lastCenteredDriverIdRef.current = selectedDriver.id;
        mapInstanceRef.current.panTo([selectedDriver.currentLat, selectedDriver.currentLng], {
          animate: true,
          duration: 0.6,
        });
      }
    });
  }, [drivers, selectedDriver, onSelectDriver]);

  // Render Area Search Radius Circle when an area filter is active (pure Leaflet overlay, zero extra API load)
  useEffect(() => {
    if (!mapInstanceRef.current || !areaLayerRef.current) return;

    import('leaflet').then((L) => {
      const layer = areaLayerRef.current;
      layer.clearLayers();

      if (areaFilter && typeof areaFilter.lat === 'number' && typeof areaFilter.lng === 'number') {
        const circle = L.circle([areaFilter.lat, areaFilter.lng], {
          radius: areaFilter.radiusKm * 1000,
          color: '#2563eb',
          fillColor: '#3b82f6',
          fillOpacity: 0.12,
          weight: 2,
          dashArray: '6, 6',
        }).addTo(layer);

        L.circleMarker([areaFilter.lat, areaFilter.lng], {
          radius: 7,
          color: '#ffffff',
          weight: 2,
          fillColor: '#2563eb',
          fillOpacity: 1,
        })
          .bindTooltip(`${areaFilter.label} (${areaFilter.radiusKm} km radius)`, { direction: 'top' })
          .addTo(layer);

        mapInstanceRef.current.fitBounds(circle.getBounds(), { padding: [40, 40], maxZoom: 14 });
      }
    });
  }, [areaFilter]);

  // Render Road-Snapped GPS Trail for Selected Driver's Active Trip (cached per breadcrumb snapshot)
  useEffect(() => {
    if (!mapInstanceRef.current || !polylineLayerRef.current) return;

    let cancelled = false;

    import('leaflet').then(async (L) => {
      if (cancelled || !polylineLayerRef.current) return;
      const polyLayer = polylineLayerRef.current;

      const drawTrail = (coords: [number, number][], isRoadSnapped: boolean) => {
        if (cancelled || !polylineLayerRef.current) return;
        polyLayer.clearLayers();

        if (coords.length > 1) {
          if (isRoadSnapped) {
            // Soft outer casing so the road route stands out clearly over highway colors
            L.polyline(coords, {
              color: '#ffffff',
              weight: 8,
              opacity: 0.75,
              lineCap: 'round',
              lineJoin: 'round',
            }).addTo(polyLayer);

            L.polyline(coords, {
              color: '#4f46e5',
              weight: 4.5,
              opacity: 0.95,
              lineCap: 'round',
              lineJoin: 'round',
            }).addTo(polyLayer);
          } else {
            L.polyline(coords, {
              color: '#6366f1',
              weight: 4,
              opacity: 0.7,
              dashArray: '8, 8',
              lineCap: 'round',
              lineJoin: 'round',
            }).addTo(polyLayer);
          }

          // Start point marker (Pickup / Trip origin)
          const startPt = breadcrumbs[0];
          const startIcon = L.divIcon({
            className: 'custom-breadcrumb-start-pin',
            iconSize: [24, 24],
            iconAnchor: [12, 12],
            html: `
              <div style="
                width: 24px;
                height: 24px;
                border-radius: 50%;
                background: #10b981;
                color: white;
                display: flex;
                align-items: center;
                justify-content: center;
                font-size: 11px;
                font-weight: 900;
                border: 2px solid white;
                box-shadow: 0 2px 8px rgba(0,0,0,0.4);
              ">
                A
              </div>
            `,
          });
          L.marker([startPt.lat, startPt.lng], { icon: startIcon })
            .bindTooltip('Trip Start GPS Location')
            .addTo(polyLayer);
        }
      };

      if (!breadcrumbs || breadcrumbs.length < 2) {
        polyLayer.clearLayers();
        return;
      }

      const startPt = breadcrumbs[0];
      const endPt = breadcrumbs[breadcrumbs.length - 1];
      const cacheKey = `${startPt.lat.toFixed(4)},${startPt.lng.toFixed(4)}|${endPt.lat.toFixed(4)},${endPt.lng.toFixed(4)}|${breadcrumbs.length}`;

      const cachedRoad = roadPathCacheRef.current.get(cacheKey);
      if (cachedRoad) {
        drawTrail(cachedRoad, true);
        return;
      }

      // Snap raw GPS pings onto actual roads via Ola Maps Directions API
      const snapped = await getOlaSnappedRoadPathAdmin(breadcrumbs);
      if (cancelled) return;

      if (snapped && snapped.length >= 2) {
        // Keep cache bounded
        if (roadPathCacheRef.current.size > 40) {
          roadPathCacheRef.current.clear();
        }
        roadPathCacheRef.current.set(cacheKey, snapped);
        drawTrail(snapped, true);
      } else {
        const rawLatLngs: [number, number][] = breadcrumbs.map((pt) => [pt.lat, pt.lng]);
        drawTrail(rawLatLngs, false);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [breadcrumbs]);

  const handleFocusDriver = (driver: DriverMapMarker) => {
    if (!mapInstanceRef.current || typeof driver.currentLat !== 'number' || typeof driver.currentLng !== 'number') return;
    mapInstanceRef.current.panTo([driver.currentLat, driver.currentLng], { animate: true, duration: 0.6 });
    const marker = markersMapRef.current.get(driver.id);
    if (marker) marker.openPopup();
  };

  const handleResetView = () => {
    if (!mapInstanceRef.current) return;
    import('leaflet').then((L) => {
      const validPoints: [number, number][] = drivers
        .filter((d) => typeof d.currentLat === 'number' && typeof d.currentLng === 'number')
        .map((d) => [d.currentLat!, d.currentLng!]);

      if (validPoints.length > 0) {
        const bounds = L.latLngBounds(validPoints);
        mapInstanceRef.current.fitBounds(bounds, { padding: [60, 60], maxZoom: 15 });
      } else {
        mapInstanceRef.current.setView([12.9716, 77.5946], 12);
      }
      lastCenteredDriverIdRef.current = null;
      onSelectDriver(null);
    });
  };

  return (
    <div className="relative w-full h-full min-h-[550px] flex-1 bg-slate-950 overflow-hidden">
      {/* Map Container */}
      <div ref={mapContainerRef} className="absolute inset-0 w-full h-full" style={{ zIndex: 1 }} />

      {/* Map Pulse Style Definition */}
      <style jsx global>{`
        @keyframes leafletPulse {
          0% {
            transform: scale(0.9);
            opacity: 0.9;
          }
          50% {
            transform: scale(1.4);
            opacity: 0.2;
          }
          100% {
            transform: scale(0.9);
            opacity: 0.9;
          }
        }
        .leaflet-container {
          background-color: #090d16 !important;
          font-family: inherit;
        }
        .leaflet-popup-content-wrapper {
          background: #ffffff !important;
          border-radius: 12px !important;
          box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.4) !important;
        }
        .leaflet-popup-tip {
          background: #ffffff !important;
        }
      `}</style>
    </div>
  );
}
