const OLA_MAPS_API_KEY =
  process.env.OLA_MAPS_API_KEY ||
  process.env.EXPO_PUBLIC_OLA_MAPS_API_KEY ||
  process.env.NEXT_PUBLIC_OLA_MAPS_API_KEY ||
  'VthnkL2YubtYXT4Q81L2m5dEmksdA9FIUy52rfi4';

/**
 * Forward-geocodes a free-text address into { lat, lng } using Ola Maps Geocode API
 * with an OpenStreetMap Nominatim fallback. Safe to call on booking submit; never throws.
 */
export async function geocodeAddressServer(
  address: string
): Promise<{ lat: number; lng: number } | null> {
  const query = String(address || '').trim();
  if (!query || query.length < 2) return null;

  // 1. Primary: Ola Maps Geocode API
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    const url = `https://api.olamaps.io/places/v1/geocode?address=${encodeURIComponent(
      query
    )}&api_key=${OLA_MAPS_API_KEY}`;

    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'X-Request-Id': `kandy-srv-geo-${Date.now()}`,
      },
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (res.ok) {
      const data = await res.json();
      const loc = data?.geocodingResults?.[0]?.geometry?.location;
      if (loc && typeof loc.lat === 'number' && typeof loc.lng === 'number') {
        return { lat: loc.lat, lng: loc.lng };
      }
    }
  } catch {
    // Fall through to Nominatim
  }

  // 2. Fallback: OpenStreetMap Nominatim
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    const url = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(
      `${query}, India`
    )}&countrycodes=in&limit=1`;

    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'User-Agent': 'KandyCabs-API/1.0',
      },
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (res.ok) {
      const data = await res.json();
      const top = Array.isArray(data) ? data[0] : null;
      const lat = top ? parseFloat(top.lat) : NaN;
      const lng = top ? parseFloat(top.lon) : NaN;
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        return { lat, lng };
      }
    }
  } catch {
    // Return null cleanly
  }

  return null;
}

export type StopInput = {
  label: string;
  lat?: number;
  lng?: number;
};

/**
 * Ensures each stop in a viaStops/stops array has { label, lat?, lng? } by geocoding
 * any stop missing coordinates.
 */
export async function resolveStopsCoordinates(
  rawStops: unknown
): Promise<StopInput[]> {
  if (!Array.isArray(rawStops) || rawStops.length === 0) return [];
  const results: StopInput[] = [];
  for (const item of rawStops) {
    if (typeof item === 'string') {
      const label = item.trim();
      if (!label) continue;
      const geo = await geocodeAddressServer(label);
      results.push(geo ? { label, lat: geo.lat, lng: geo.lng } : { label });
    } else if (item && typeof item === 'object') {
      const obj = item as any;
      const label = String(obj.label || obj.address || obj.name || '').trim();
      if (!label) continue;
      const hasCoords =
        typeof obj.lat === 'number' &&
        typeof obj.lng === 'number' &&
        obj.lat !== 0 &&
        obj.lng !== 0;
      if (hasCoords) {
        results.push({ label, lat: obj.lat, lng: obj.lng });
      } else {
        const geo = await geocodeAddressServer(label);
        results.push(geo ? { label, lat: geo.lat, lng: geo.lng } : { label });
      }
    }
  }
  return results;
}
