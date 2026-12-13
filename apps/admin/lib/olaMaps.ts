export interface OlaPlaceResult {
  label: string;
  sublabel?: string;
  lat: number;
  lng: number;
  category: 'AIRPORTS' | 'MANGALURU' | 'OUTSTATION';
  source: 'OLA_MAPS';
}

export const OLA_MAPS_API_KEY =
  process.env.NEXT_PUBLIC_OLA_MAPS_API_KEY || 'VthnkL2YubtYXT4Q81L2m5dEmksdA9FIUy52rfi4';

/**
 * Searches Indian places via Ola Maps Places Autocomplete API
 */
export async function searchOlaPlacesAdmin(
  input: string,
  biasLocation?: { lat: number; lng: number }
): Promise<OlaPlaceResult[]> {
  const query = input.trim();
  if (!query || query.length < 2) return [];

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4500);

    let url = `https://api.olamaps.io/places/v1/autocomplete?input=${encodeURIComponent(
      query
    )}&api_key=${OLA_MAPS_API_KEY}`;

    if (biasLocation && biasLocation.lat && biasLocation.lng) {
      url += `&location=${biasLocation.lat},${biasLocation.lng}&radius=50000`;
    }

    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'X-Request-Id': `kandy-admin-search-${Date.now()}`,
      },
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (!res.ok) return [];

    const data = await res.json();
    if (!Array.isArray(data.predictions)) return [];

    return data.predictions
      .filter((p: any) => p && p.description)
      .map((p: any) => {
        const main = p.structured_formatting?.main_text || p.description.split(',')[0].trim();
        const secondary = p.structured_formatting?.secondary_text || p.description;
        return {
          label: main,
          sublabel: secondary,
          lat: p.geometry?.location?.lat || 0,
          lng: p.geometry?.location?.lng || 0,
          category: p.types?.includes('airport') ? 'AIRPORTS' : 'OUTSTATION',
          source: 'OLA_MAPS' as const,
        };
      });
  } catch {
    return [];
  }
}

/**
 * Forward-geocodes an address string into { lat, lng } via Ola Maps Geocode API
 */
export async function geocodeOlaAddressAdmin(
  address: string
): Promise<{ lat: number; lng: number } | null> {
  const query = address.trim();
  if (!query) return null;

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4500);

    const url = `https://api.olamaps.io/places/v1/geocode?address=${encodeURIComponent(
      query
    )}&api_key=${OLA_MAPS_API_KEY}`;

    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'X-Request-Id': `kandy-admin-geo-${Date.now()}`,
      },
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (!res.ok) return null;
    const data = await res.json();
    const loc = data?.geocodingResults?.[0]?.geometry?.location;
    if (loc && typeof loc.lat === 'number' && typeof loc.lng === 'number') {
      return { lat: loc.lat, lng: loc.lng };
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Calculates road distance (km) across origin -> waypoints -> destination via Ola Maps Directions API
 */
export async function getOlaDirectionsDistanceAdmin(
  origin: { lat: number; lng: number },
  destination: { lat: number; lng: number },
  waypoints?: Array<{ lat: number; lng: number }>
): Promise<number | null> {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);

    let url = `https://api.olamaps.io/routing/v1/directions?origin=${origin.lat},${origin.lng}&destination=${destination.lat},${destination.lng}&steps=false&alternatives=false&overview=false&api_key=${OLA_MAPS_API_KEY}`;
    if (waypoints && waypoints.length > 0) {
      const wpParam = waypoints.map((w) => `${w.lat},${w.lng}`).join('|');
      url += `&waypoints=${encodeURIComponent(wpParam)}`;
    }

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'X-Request-Id': `kandy-admin-route-${Date.now()}`,
      },
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (!res.ok) return null;
    const data = await res.json();
    if (data.status !== 'SUCCESS' || !data.routes?.length) return null;

    const route = data.routes[0];
    const legs: any[] = Array.isArray(route.legs) ? route.legs : [];
    const distanceMeters =
      legs.length > 0
        ? legs.reduce((sum, l) => sum + (Number(l?.distance) || 0), 0)
        : route.distance ?? 0;

    return distanceMeters > 0 ? Math.round((distanceMeters / 1000) * 10) / 10 : null;
  } catch {
    return null;
  }
}

/**
 * Decodes an encoded polyline string (Google/Ola polyline5 format) into [lat, lng] pairs.
 */
function decodeOlaPolyline(encoded: string): [number, number][] {
  const coords: [number, number][] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < encoded.length) {
    let b: number;
    let shift = 0;
    let result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    const dLat = result & 1 ? ~(result >> 1) : result >> 1;
    lat += dLat;

    shift = 0;
    result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    const dLng = result & 1 ? ~(result >> 1) : result >> 1;
    lng += dLng;

    coords.push([lat / 1e5, lng / 1e5]);
  }

  return coords;
}

/**
 * Snaps a sequence of raw GPS breadcrumbs onto actual roads via Ola Maps Directions API.
 * Deduplicates close pings and downsamples to <= 18 waypoints so it stays fast and lightweight.
 */
export async function getOlaSnappedRoadPathAdmin(
  points: Array<{ lat: number; lng: number }>
): Promise<[number, number][] | null> {
  if (!Array.isArray(points) || points.length < 2) return null;

  // 1. Filter valid points and remove consecutive points < ~50m apart
  const cleaned: Array<{ lat: number; lng: number }> = [];
  for (const pt of points) {
    if (
      typeof pt.lat !== 'number' ||
      typeof pt.lng !== 'number' ||
      (pt.lat === 0 && pt.lng === 0)
    ) {
      continue;
    }
    if (cleaned.length === 0) {
      cleaned.push(pt);
    } else {
      const prev = cleaned[cleaned.length - 1];
      const dLat = Math.abs(pt.lat - prev.lat);
      const dLng = Math.abs(pt.lng - prev.lng);
      if (dLat > 0.00045 || dLng > 0.00045) {
        cleaned.push(pt);
      }
    }
  }

  // Always include the latest point so the trail meets the driver's live marker
  const lastRaw = points[points.length - 1];
  if (
    cleaned.length > 0 &&
    typeof lastRaw?.lat === 'number' &&
    typeof lastRaw?.lng === 'number' &&
    (cleaned[cleaned.length - 1].lat !== lastRaw.lat ||
      cleaned[cleaned.length - 1].lng !== lastRaw.lng)
  ) {
    cleaned.push(lastRaw);
  }

  if (cleaned.length < 2) return null;

  const origin = cleaned[0];
  const destination = cleaned[cleaned.length - 1];

  // 2. Sample up to 18 evenly spaced intermediate waypoints
  const middle = cleaned.slice(1, -1);
  const MAX_WAYPOINTS = 18;
  let waypoints: Array<{ lat: number; lng: number }> = [];
  if (middle.length <= MAX_WAYPOINTS) {
    waypoints = middle;
  } else {
    const step = (middle.length - 1) / (MAX_WAYPOINTS - 1);
    for (let i = 0; i < MAX_WAYPOINTS; i++) {
      waypoints.push(middle[Math.round(i * step)]);
    }
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);

    let url = `https://api.olamaps.io/routing/v1/directions?origin=${origin.lat},${origin.lng}&destination=${destination.lat},${destination.lng}&steps=false&alternatives=false&overview=full&api_key=${OLA_MAPS_API_KEY}`;
    if (waypoints.length > 0) {
      const wpParam = waypoints.map((w) => `${w.lat},${w.lng}`).join('|');
      url += `&waypoints=${encodeURIComponent(wpParam)}`;
    }

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'X-Request-Id': `kandy-admin-snap-${Date.now()}`,
      },
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (!res.ok) return null;
    const data = await res.json();
    if (data.status !== 'SUCCESS' || !data.routes?.length) return null;

    const encoded = data.routes[0]?.overview_polyline;
    if (typeof encoded !== 'string' || !encoded) return null;

    const decoded = decodeOlaPolyline(encoded);
    return decoded.length >= 2 ? decoded : null;
  } catch {
    return null;
  }
}
