export interface PlaceLocation {
  label: string;
  sublabel?: string;
  lat: number;
  lng: number;
  category?: 'AIRPORTS' | 'MANGALURU' | 'OUTSTATION';
  keywords?: string[];
  source?: 'LOCAL' | 'OSM_LIVE' | 'OLA_MAPS';
}

export const OLA_MAPS_API_KEY =
  process.env.EXPO_PUBLIC_OLA_MAPS_API_KEY || 'VthnkL2YubtYXT4Q81L2m5dEmksdA9FIUy52rfi4';

export interface OlaAutocompletePrediction {
  place_id: string;
  description: string;
  structured_formatting?: {
    main_text: string;
    secondary_text: string;
  };
  geometry?: {
    location: {
      lat: number;
      lng: number;
    };
  };
  types?: string[];
}

/**
 * Searches places across India via Ola Maps Places Autocomplete API
 */
export async function searchOlaPlaces(
  input: string,
  biasLocation?: { lat: number; lng: number }
): Promise<PlaceLocation[]> {
  const query = input.trim();
  if (!query || query.length < 2) return [];

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4000);

    let url = `https://api.olamaps.io/places/v1/autocomplete?input=${encodeURIComponent(
      query
    )}&api_key=${OLA_MAPS_API_KEY}`;

    if (biasLocation && biasLocation.lat && biasLocation.lng) {
      url += `&location=${biasLocation.lat},${biasLocation.lng}&radius=50000`;
    }

    const res = await fetch(url, {
      method: 'GET',
      headers: {
        'Accept': 'application/json',
        'X-Request-Id': `kandy-search-${Date.now()}`,
      },
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (!res.ok) {
      console.warn('[OlaMaps] Autocomplete failed with status:', res.status);
      return [];
    }

    const data = await res.json();
    if (!data.predictions || !Array.isArray(data.predictions)) {
      return [];
    }

    const results: PlaceLocation[] = data.predictions
      .filter((p: OlaAutocompletePrediction) => p && p.description)
      .map((p: OlaAutocompletePrediction) => {
        const main = p.structured_formatting?.main_text || p.description.split(',')[0].trim();
        const secondary = p.structured_formatting?.secondary_text || p.description;
        return {
          label: main,
          sublabel: secondary,
          lat: p.geometry?.location?.lat || 0,
          lng: p.geometry?.location?.lng || 0,
          source: 'OSM_LIVE' as const,
          category: (p.types?.includes('airport') ? 'AIRPORTS' : 'MANGALURU') as any,
          keywords: [main.toLowerCase(), ...(secondary ? [secondary.toLowerCase()] : [])],
        };
      });

    return results;
  } catch (err: any) {
    if (err?.name !== 'AbortError') {
      console.warn('[OlaMaps] Autocomplete error:', err);
    }
    return [];
  }
}

/**
 * Forward geocodes an address string to coordinates (lat, lng) via Ola Maps
 */
export async function geocodeOlaAddress(
  address: string
): Promise<{ lat: number; lng: number; formattedAddress: string } | null> {
  const query = address.trim();
  if (!query) return null;

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4000);

    const url = `https://api.olamaps.io/places/v1/geocode?address=${encodeURIComponent(
      query
    )}&api_key=${OLA_MAPS_API_KEY}`;

    const res = await fetch(url, {
      method: 'GET',
      headers: {
        'Accept': 'application/json',
        'X-Request-Id': `kandy-geo-${Date.now()}`,
      },
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (!res.ok) return null;

    const data = await res.json();
    if (!data.geocodingResults || !data.geocodingResults.length) return null;

    const top = data.geocodingResults[0];
    const loc = top.geometry?.location;
    if (!loc || typeof loc.lat !== 'number' || typeof loc.lng !== 'number') return null;

    return {
      lat: loc.lat,
      lng: loc.lng,
      formattedAddress: top.formatted_address || query,
    };
  } catch (err) {
    console.warn('[OlaMaps] Geocode error:', err);
    return null;
  }
}

function getCoordDistanceMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371e3;
  const φ1 = (lat1 * Math.PI) / 180;
  const φ2 = (lat2 * Math.PI) / 180;
  const Δφ = ((lat2 - lat1) * Math.PI) / 180;
  const Δλ = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(Δφ / 2) * Math.sin(Δφ / 2) +
    Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) * Math.sin(Δλ / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

let lastReverseCache: {
  lat: number;
  lng: number;
  result: PlaceLocation;
  timestamp: number;
} | null = null;

/**
 * Reverse geocodes coordinates (lat, lng) to an exact Indian address via Ola Maps
 * Includes 30-meter proximity cache to avoid duplicate API calls and zero usage wastage
 */
export async function reverseGeocodeOla(
  lat: number,
  lng: number
): Promise<PlaceLocation | null> {
  // Check if requested again at the same location (< 30 meters within 10 minutes)
  if (
    lastReverseCache &&
    Date.now() - lastReverseCache.timestamp < 10 * 60 * 1000 &&
    getCoordDistanceMeters(lat, lng, lastReverseCache.lat, lastReverseCache.lng) < 30
  ) {
    console.log('[OlaMaps] Returning cached reverse geocode for same GPS spot (0 API usage consumed)');
    return lastReverseCache.result;
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4000);

    const url = `https://api.olamaps.io/places/v1/reverse-geocode?latlng=${lat},${lng}&api_key=${OLA_MAPS_API_KEY}`;

    const res = await fetch(url, {
      method: 'GET',
      headers: {
        'Accept': 'application/json',
        'X-Request-Id': `kandy-rev-${Date.now()}`,
      },
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (!res.ok) return null;

    const data = await res.json();
    if (!data.results || !data.results.length) return null;

    const top = data.results[0];
    const comps = top.address_components || [];
    const getComp = (type: string) =>
      comps.find((c: any) => c.types?.includes(type))?.long_name || '';

    const street = getComp('street_address') || getComp('route');
    const sublocality = getComp('sublocality') || getComp('neighborhood');
    const locality = getComp('locality') || getComp('administrative_area_level_3') || '';
    const postalCode = getComp('postal_code') || '';
    const rawName = top.name || '';

    const cleanFormatted = (top.formatted_address || '')
      .replace(/,\s*India$/i, '')
      .trim();

    // Build specific title components (Building / Landmark / Road / Area)
    const specificParts: string[] = [];
    if (rawName && !rawName.toLowerCase().includes('unnamed')) {
      specificParts.push(rawName);
    }
    if (street && !specificParts.some((p) => p.toLowerCase().includes(street.toLowerCase()))) {
      specificParts.push(street);
    }
    if (sublocality && !specificParts.some((p) => p.toLowerCase().includes(sublocality.toLowerCase()))) {
      specificParts.push(sublocality);
    }
    if (locality && !specificParts.some((p) => p.toLowerCase().includes(locality.toLowerCase()))) {
      specificParts.push(locality);
    }
    if (postalCode && !specificParts.some((p) => p.includes(postalCode))) {
      specificParts.push(postalCode);
    }

    // Comprehensive human-readable address for exact GPS pickup
    const label =
      cleanFormatted.length > 10
        ? cleanFormatted
        : specificParts.length > 0
        ? specificParts.join(', ')
        : top.formatted_address || 'Current Location';

    const sublabel = 'Detected via Live GPS';

    const result: PlaceLocation = {
      label,
      sublabel,
      lat: top.geometry?.location?.lat || lat,
      lng: top.geometry?.location?.lng || lng,
      source: 'OSM_LIVE' as const,
      category: 'MANGALURU',
    };

    lastReverseCache = {
      lat,
      lng,
      result,
      timestamp: Date.now(),
    };

    return result;
  } catch (err) {
    console.warn('[OlaMaps] Reverse geocode error:', err);
    return null;
  }
}

/**
 * Calculates road routing, distance (km), duration (minutes), and polyline via Ola Maps Directions
 */
export async function getOlaDirections(
  origin: { lat: number; lng: number },
  destination: { lat: number; lng: number },
  waypoints?: Array<{ lat: number; lng: number }>
): Promise<{ distanceKm: number; durationMinutes: number; polyline?: string } | null> {
  const fetchRoute = async (wps?: Array<{ lat: number; lng: number }>) => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);

    try {
      let url = `https://api.olamaps.io/routing/v1/directions?origin=${origin.lat},${origin.lng}&destination=${destination.lat},${destination.lng}&steps=false&alternatives=false&overview=full&api_key=${OLA_MAPS_API_KEY}`;
      if (wps && wps.length > 0) {
        const wpParam = wps.map((w) => `${w.lat},${w.lng}`).join('|');
        url += `&waypoints=${encodeURIComponent(wpParam)}`;
      }

      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Accept': 'application/json',
          'X-Request-Id': `kandy-route-${Date.now()}`,
        },
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (!res.ok) return null;

      const data = await res.json();
      if (data.status !== 'SUCCESS' || !data.routes || !data.routes.length) {
        return null;
      }

      const route = data.routes[0];
      const legs: any[] = Array.isArray(route.legs) ? route.legs : [];
      const distanceMeters =
        legs.length > 0
          ? legs.reduce((sum, l) => sum + (Number(l?.distance) || 0), 0)
          : route.distance ?? 0;
      const durationSeconds =
        legs.length > 0
          ? legs.reduce((sum, l) => sum + (Number(l?.duration) || 0), 0)
          : route.duration ?? 0;

      return {
        distanceKm: Math.round((distanceMeters / 1000) * 10) / 10,
        durationMinutes: Math.round(durationSeconds / 60),
        polyline: route.overview_polyline,
      };
    } catch (err) {
      clearTimeout(timeout);
      throw err;
    }
  };

  try {
    const primary = await fetchRoute(waypoints);
    if (primary) return primary;
    if (waypoints && waypoints.length > 0) {
      return await fetchRoute(undefined);
    }
    return null;
  } catch (err) {
    console.warn('[OlaMaps] Directions error:', err);
    return null;
  }
}

/**
 * Snaps a sequence of GPS coordinates onto the nearest drivable roads via Ola Maps SnapToRoad API
 */
export async function snapToRoadOla(
  points: Array<{ lat: number; lng: number }>,
  enhancePath = false
): Promise<Array<{ lat: number; lng: number }> | null> {
  if (!points || points.length === 0) return null;

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4000);

    const pointsParam = points.map((p) => `${p.lat},${p.lng}`).join('|');
    const url = `https://api.olamaps.io/routing/v1/snapToRoad?points=${encodeURIComponent(
      pointsParam
    )}&enhancePath=${enhancePath}&api_key=${OLA_MAPS_API_KEY}`;

    const res = await fetch(url, {
      method: 'GET',
      headers: {
        'Accept': 'application/json',
        'X-Request-Id': `kandy-snap-${Date.now()}`,
      },
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (!res.ok) return null;

    const data = await res.json();
    const rawSnapped = data.snapped_points || data.snappedPoints;
    if (!Array.isArray(rawSnapped) || rawSnapped.length === 0) return null;

    const snapped: Array<{ lat: number; lng: number }> = rawSnapped
      .map((item: any) => {
        const lat = item?.location?.lat ?? item?.lat;
        const lng = item?.location?.lng ?? item?.lng;
        if (typeof lat === 'number' && typeof lng === 'number') {
          return { lat, lng };
        }
        return null;
      })
      .filter((p: { lat: number; lng: number } | null): p is { lat: number; lng: number } => p !== null);

    return snapped.length > 0 ? snapped : null;
  } catch (err: any) {
    if (err?.name !== 'AbortError') {
      console.warn('[OlaMaps] SnapToRoad error:', err);
    }
    return null;
  }
}
