import { PlaceLocation } from './locations';

export const OLA_MAPS_API_KEY =
  process.env.NEXT_PUBLIC_OLA_MAPS_API_KEY || 'VthnkL2YubtYXT4Q81L2m5dEmksdA9FIUy52rfi4';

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
        Accept: 'application/json',
        'X-Request-Id': `kandy-web-search-${Date.now()}`,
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

    const doorNumberPrefixRegex = /^\s*(?:no\.?\s*)?\d+(?:[-/]\d+[a-zA-Z]*)*[a-zA-Z]?\s*,\s*(.+)$/i;
    const pureDoorNumberRegex = /^\s*(?:no\.?\s*)?\d+(?:[-/]\d+[a-zA-Z]*)*[a-zA-Z]?\s*$/i;

    const normalized = data.predictions
      .filter((p: OlaAutocompletePrediction) => p && p.description)
      .map((p: OlaAutocompletePrediction) => {
        const rawMain = (p.structured_formatting?.main_text || p.description.split(',')[0]).trim();
        const secondary = (p.structured_formatting?.secondary_text || p.description).trim();

        let cleanMain = rawMain;
        let isHouseNumber = false;

        const prefixMatch = rawMain.match(doorNumberPrefixRegex);
        if (prefixMatch && prefixMatch[1]) {
          cleanMain = prefixMatch[1].trim();
          isHouseNumber = true;
        } else if (pureDoorNumberRegex.test(rawMain) && secondary) {
          cleanMain = secondary.split(',')[0].trim() || rawMain;
          isHouseNumber = true;
        }

        return {
          isHouseNumber,
          place: {
            label: cleanMain,
            sublabel: secondary,
            lat: p.geometry?.location?.lat || 0,
            lng: p.geometry?.location?.lng || 0,
            source: 'OSM_LIVE' as const,
            category: (p.types?.includes('airport') ? 'AIRPORTS' : 'MANGALURU') as PlaceLocation['category'],
            keywords: [cleanMain.toLowerCase(), ...(secondary ? [secondary.toLowerCase()] : [])],
          },
        };
      });

    // Prioritize clean localities/landmarks ahead of door-number entries
    normalized.sort((a: { isHouseNumber: boolean }, b: { isHouseNumber: boolean }) =>
      Number(a.isHouseNumber) - Number(b.isHouseNumber)
    );

    const seen = new Set<string>();
    const deduplicated: PlaceLocation[] = [];
    for (const item of normalized) {
      const key = `${item.place.label.toLowerCase()}|${(item.place.sublabel || '').toLowerCase()}`;
      if (!seen.has(key)) {
        seen.add(key);
        deduplicated.push(item.place);
      }
    }

    return deduplicated;
  } catch (err: unknown) {
    if ((err as { name?: string })?.name !== 'AbortError') {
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
        Accept: 'application/json',
        'X-Request-Id': `kandy-web-geo-${Date.now()}`,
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
  const phi1 = (lat1 * Math.PI) / 180;
  const phi2 = (lat2 * Math.PI) / 180;
  const dPhi = ((lat2 - lat1) * Math.PI) / 180;
  const dLambda = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dPhi / 2) * Math.sin(dPhi / 2) +
    Math.cos(phi1) * Math.cos(phi2) * Math.sin(dLambda / 2) * Math.sin(dLambda / 2);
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
 * Includes 30-meter proximity cache to avoid duplicate API calls
 */
export async function reverseGeocodeOla(
  lat: number,
  lng: number
): Promise<PlaceLocation | null> {
  if (
    lastReverseCache &&
    Date.now() - lastReverseCache.timestamp < 10 * 60 * 1000 &&
    getCoordDistanceMeters(lat, lng, lastReverseCache.lat, lastReverseCache.lng) < 30
  ) {
    return lastReverseCache.result;
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4000);

    const url = `https://api.olamaps.io/places/v1/reverse-geocode?latlng=${lat},${lng}&api_key=${OLA_MAPS_API_KEY}`;

    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'X-Request-Id': `kandy-web-rev-${Date.now()}`,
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
      comps.find((c: { types?: string[]; long_name?: string }) => c.types?.includes(type))?.long_name || '';

    const street = getComp('street_address') || getComp('route');
    const sublocality = getComp('sublocality') || getComp('neighborhood');
    const locality = getComp('locality') || getComp('administrative_area_level_3') || '';
    const postalCode = getComp('postal_code') || '';
    const rawName = top.name || '';

    const cleanFormatted = (top.formatted_address || '')
      .replace(/,\s*India$/i, '')
      .trim();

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

    const label =
      cleanFormatted.length > 10
        ? cleanFormatted
        : specificParts.length > 0
        ? specificParts.join(', ')
        : top.formatted_address || 'Current Location';

    const result: PlaceLocation = {
      label,
      sublabel: 'Detected via Live GPS',
      lat: top.geometry?.location?.lat || lat,
      lng: top.geometry?.location?.lng || lng,
      source: 'OSM_LIVE',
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
  destination: { lat: number; lng: number }
): Promise<{ distanceKm: number; durationMinutes: number; polyline?: string } | null> {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);

    const url = `https://api.olamaps.io/routing/v1/directions?origin=${origin.lat},${origin.lng}&destination=${destination.lat},${destination.lng}&api_key=${OLA_MAPS_API_KEY}`;

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'X-Request-Id': `kandy-web-route-${Date.now()}`,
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
    const leg = route.legs?.[0];
    const distanceMeters = leg?.distance ?? route.distance ?? 0;
    const durationSeconds = leg?.duration ?? route.duration ?? 0;

    return {
      distanceKm: Math.round((distanceMeters / 1000) * 10) / 10,
      durationMinutes: Math.round(durationSeconds / 60),
      polyline: route.overview_polyline,
    };
  } catch (err) {
    console.warn('[OlaMaps] Directions error:', err);
    return null;
  }
}
