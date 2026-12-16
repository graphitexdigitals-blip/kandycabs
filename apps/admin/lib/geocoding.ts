// In-memory geocode cache to prevent redundant lookups
interface GeocodeCacheEntry {
  address: string;
  expiresAt: number;
}

const geocodeCache = new Map<string, GeocodeCacheEntry>();
const inFlightGeocodes = new Map<string, Promise<string>>();
const GEOCODE_TTL_MS = 2 * 60 * 60 * 1000; // 2 Hours

export function getCoordCacheKey(lat: number, lng: number): string {
  return `rev_geo:${lat.toFixed(4)},${lng.toFixed(4)}`;
}

export function isCoordinateFallback(value?: string | null): boolean {
  if (!value) return true;
  return /^-?\d+(?:\.\d+)?\s*°?\s*[NS]?\s*,\s*-?\d+(?:\.\d+)?\s*°?\s*[EW]?$/i.test(
    String(value).trim()
  );
}

export async function reverseGeocodeLocation(lat: number, lng: number): Promise<string> {
  if (!lat || !lng || isNaN(lat) || isNaN(lng)) return 'Unknown Location';

  const key = getCoordCacheKey(lat, lng);

  // 1. Fast in-memory cache lookup
  const cached = geocodeCache.get(key);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.address;
  }

  // 2. In-flight coalescing
  if (inFlightGeocodes.has(key)) {
    return inFlightGeocodes.get(key)!;
  }

  const fetchPromise = (async (): Promise<string> => {
    // 2a. Prefer backend /api/geocode/reverse (shared cache + Nominatim + Ola Maps fallback)
    if (typeof window !== 'undefined') {
      try {
        const apiController = new AbortController();
        const apiTimer = setTimeout(() => apiController.abort(), 4500);
        const apiRes = await fetch(
          `/api/geocode/reverse?lat=${encodeURIComponent(String(lat))}&lng=${encodeURIComponent(String(lng))}`,
          { signal: apiController.signal }
        );
        clearTimeout(apiTimer);
        if (apiRes.ok) {
          const apiData = await apiRes.json();
          const addr = typeof apiData?.address === 'string' ? apiData.address.trim() : '';
          if (addr && !isCoordinateFallback(addr)) {
            geocodeCache.set(key, { address: addr, expiresAt: Date.now() + GEOCODE_TTL_MS });
            return addr;
          }
        }
      } catch (_) {
        // Fall through to direct Nominatim lookup
      }
    }

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 3500);

      const res = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1`,
        {
          headers: {
            'Accept-Language': 'en',
          },
          signal: controller.signal,
        }
      );
      clearTimeout(timeoutId);

      if (res.ok) {
        const data = await res.json();
        const addr = data.address || {};

        const building = addr.building || addr.amenity || addr.shop || addr.tourism || addr.office || '';
        const road = addr.road || addr.street || '';
        const locality = addr.suburb || addr.neighbourhood || addr.residential || addr.commercial || '';
        const city = addr.city || addr.town || addr.village || addr.county || '';

        const parts: string[] = [];
        if (building) parts.push(building);
        if (road && road !== building) parts.push(road);
        if (locality && !parts.includes(locality)) parts.push(locality);
        if (city && !parts.includes(city)) parts.push(city);
        if (parts.length === 0 && data.display_name) {
          parts.push(data.display_name.split(',').slice(0, 3).join(', '));
        }

        const formatted = parts.length > 0 ? parts.join(', ') : `${lat.toFixed(4)}°, ${lng.toFixed(4)}°`;
        if (!isCoordinateFallback(formatted)) {
          geocodeCache.set(key, { address: formatted, expiresAt: Date.now() + GEOCODE_TTL_MS });
        }
        return formatted;
      }
    } catch (_) {
      // Fallback on timeout or network error
    }

    return `${lat.toFixed(4)}°, ${lng.toFixed(4)}°`;
  })();

  inFlightGeocodes.set(key, fetchPromise);

  try {
    return await fetchPromise;
  } finally {
    inFlightGeocodes.delete(key);
  }
}
