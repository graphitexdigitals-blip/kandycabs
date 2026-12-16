'use client';

import { useEffect, useState } from 'react';
import { PhotoGpsLocation } from '@/lib/bookingHelpers';
import {
  getCoordCacheKey,
  isCoordinateFallback,
  reverseGeocodeLocation,
} from '@/lib/geocoding';

/**
 * Resolves exact human-readable street addresses for photo GPS pins whose
 * stored payload only recorded raw lat/lng coordinates.
 */
export function useResolvedPhotoAddresses(
  locations: Array<PhotoGpsLocation | null | undefined>
): Record<string, string> {
  const [resolvedMap, setResolvedMap] = useState<Record<string, string>>({});

  const signature = locations
    .map((loc) =>
      loc && (!loc.address || isCoordinateFallback(loc.address))
        ? getCoordCacheKey(loc.lat, loc.lng)
        : ''
    )
    .filter(Boolean)
    .join('|');

  useEffect(() => {
    if (!signature) return;
    let cancelled = false;

    const uniquePending = new Map<string, { lat: number; lng: number }>();
    for (const loc of locations) {
      if (!loc) continue;
      if (loc.address && !isCoordinateFallback(loc.address)) continue;
      const key = getCoordCacheKey(loc.lat, loc.lng);
      if (!resolvedMap[key] && !uniquePending.has(key)) {
        uniquePending.set(key, { lat: loc.lat, lng: loc.lng });
      }
    }

    if (uniquePending.size === 0) return;

    (async () => {
      for (const [key, coords] of Array.from(uniquePending.entries())) {
        if (cancelled) return;
        const addr = await reverseGeocodeLocation(coords.lat, coords.lng);
        if (cancelled) return;
        if (addr && !isCoordinateFallback(addr)) {
          setResolvedMap((prev) => (prev[key] === addr ? prev : { ...prev, [key]: addr }));
        }
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);

  return resolvedMap;
}

/**
 * Returns the exact resolved street/place address for a GPS pin, falling back
 * to the coordinate label only if no resolved address exists yet.
 */
export function getResolvedPhotoAddress(
  gps: PhotoGpsLocation | null | undefined,
  resolvedMap: Record<string, string>
): string {
  if (!gps) return '';
  if (gps.address && !isCoordinateFallback(gps.address)) {
    return gps.address;
  }
  const resolved = resolvedMap[getCoordCacheKey(gps.lat, gps.lng)];
  if (resolved && !isCoordinateFallback(resolved)) {
    return resolved;
  }
  return gps.label;
}
