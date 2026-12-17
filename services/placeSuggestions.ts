import { api } from "@/utils/apiClient";

// Place search & reverse geocoding for event venue selection.
// Uses Google Places API automatically when `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY`
// is configured, otherwise uses Rwanda-biased Photon + Nominatim (OpenStreetMap)
// so venue autocomplete & live map preview work immediately with zero API keys.

const PHOTON_URL = "https://photon.komoot.io/api/";
const PHOTON_REVERSE_URL = "https://photon.komoot.io/reverse";
const NOMINATIM_URL = "https://nominatim.openstreetmap.org/search";

// Bias keyless place search toward Kigali / Rwanda while still returning global matches.
const DEFAULT_BIAS_LAT = -1.9441;
const DEFAULT_BIAS_LNG = 30.0619;

const GOOGLE_MAPS_KEY = process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY?.trim() || "";

export interface PlaceSuggestion {
  id: string;
  label: string;
  secondaryLabel: string;
  category?: string;
  city?: string;
  latitude?: number;
  longitude?: number;
  /** Present when backed by Google Places Autocomplete (resolved on selection). */
  googlePlaceId?: string;
}

interface PhotonFeature {
  properties?: {
    osm_id?: number;
    osm_type?: string;
    osm_value?: string;
    type?: string;
    name?: string;
    housenumber?: string;
    street?: string;
    city?: string;
    state?: string;
    country?: string;
  };
  geometry?: { coordinates?: [number, number] };
}

interface NominatimItem {
  place_id?: number;
  display_name?: string;
  name?: string;
  type?: string;
  lat?: string;
  lon?: string;
  address?: {
    road?: string;
    suburb?: string;
    city?: string;
    town?: string;
    state?: string;
    country?: string;
  };
}

function mapPhotonFeature(feature: PhotonFeature, index: number): PlaceSuggestion | null {
  const props = feature.properties ?? {};
  const coords = feature.geometry?.coordinates;
  const streetLine =
    props.street && props.housenumber
      ? `${props.street} ${props.housenumber}`
      : props.street;
  const parts = [streetLine, props.city, props.state, props.country].filter(
    (part): part is string => Boolean(part),
  );
  const label = props.name || parts[0];
  if (!label) return null;
  return {
    id: `${props.osm_type ?? "place"}-${props.osm_id ?? index}`,
    label,
    secondaryLabel: parts.filter((part) => part !== label).join(", "),
    category: props.osm_value || props.type,
    city: props.city,
    latitude: Array.isArray(coords) ? coords[1] : undefined,
    longitude: Array.isArray(coords) ? coords[0] : undefined,
  };
}

async function fetchGooglePlaces(
  query: string,
  signal?: AbortSignal,
): Promise<PlaceSuggestion[]> {
  if (!GOOGLE_MAPS_KEY) return [];
  const url =
    `https://maps.googleapis.com/maps/api/place/autocomplete/json` +
    `?input=${encodeURIComponent(query)}` +
    `&location=${DEFAULT_BIAS_LAT},${DEFAULT_BIAS_LNG}&radius=50000` +
    `&key=${encodeURIComponent(GOOGLE_MAPS_KEY)}`;
  const res = await fetch(url, { signal });
  if (!res.ok) return [];
  const data = (await res.json()) as {
    predictions?: Array<{
      place_id: string;
      description: string;
      structured_formatting?: { main_text?: string; secondary_text?: string };
      types?: string[];
    }>;
  };
  const list = Array.isArray(data.predictions) ? data.predictions : [];
  return list.slice(0, 6).map((item) => ({
    id: `google-${item.place_id}`,
    googlePlaceId: item.place_id,
    label: item.structured_formatting?.main_text || item.description,
    secondaryLabel: item.structured_formatting?.secondary_text || "",
    category: item.types?.[0],
  }));
}

/** Resolves exact latitude/longitude for a Google Place suggestion when selected. */
export async function resolvePlaceCoords(
  suggestion: PlaceSuggestion,
  signal?: AbortSignal,
): Promise<{ latitude: number; longitude: number } | null> {
  if (
    typeof suggestion.latitude === "number" &&
    Number.isFinite(suggestion.latitude) &&
    typeof suggestion.longitude === "number" &&
    Number.isFinite(suggestion.longitude)
  ) {
    return { latitude: suggestion.latitude, longitude: suggestion.longitude };
  }
  if (!suggestion.googlePlaceId || !GOOGLE_MAPS_KEY) return null;
  try {
    const url =
      `https://maps.googleapis.com/maps/api/place/details/json` +
      `?place_id=${encodeURIComponent(suggestion.googlePlaceId)}` +
      `&fields=geometry` +
      `&key=${encodeURIComponent(GOOGLE_MAPS_KEY)}`;
    const res = await fetch(url, { signal });
    if (!res.ok) return null;
    const body = (await res.json()) as {
      result?: { geometry?: { location?: { lat?: number; lng?: number } } };
    };
    const loc = body.result?.geometry?.location;
    if (typeof loc?.lat === "number" && typeof loc?.lng === "number") {
      return { latitude: loc.lat, longitude: loc.lng };
    }
  } catch {
    return null;
  }
  return null;
}

async function fetchNominatimFallback(
  query: string,
  signal?: AbortSignal,
): Promise<PlaceSuggestion[]> {
  try {
    const url = `${NOMINATIM_URL}?q=${encodeURIComponent(query)}&format=jsonv2&addressdetails=1&limit=5`;
    const res = await fetch(url, {
      signal,
      headers: { "Accept-Language": "en", "User-Agent": "EventisMobile/1.0" },
    });
    if (!res.ok) return [];
    const items = (await res.json()) as NominatimItem[];
    if (!Array.isArray(items)) return [];
    return items
      .map((item, idx): PlaceSuggestion | null => {
        const lat = Number(item.lat);
        const lng = Number(item.lon);
        const addr = item.address ?? {};
        const city = addr.city || addr.town || addr.suburb;
        const parts = [addr.road, city, addr.state, addr.country].filter(
          (p): p is string => Boolean(p),
        );
        const label =
          item.name?.trim() ||
          item.display_name?.split(",")[0]?.trim() ||
          parts[0];
        if (!label) return null;
        return {
          id: `nom-${item.place_id ?? idx}`,
          label,
          secondaryLabel: parts.filter((p) => p !== label).join(", "),
          category: item.type,
          city,
          latitude: Number.isFinite(lat) ? lat : undefined,
          longitude: Number.isFinite(lng) ? lng : undefined,
        };
      })
      .filter((s): s is PlaceSuggestion => s !== null);
  } catch {
    return [];
  }
}

export async function fetchPlaceSuggestions(
  query: string,
  signal?: AbortSignal,
): Promise<PlaceSuggestion[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];

  if (GOOGLE_MAPS_KEY) {
    try {
      const googleHits = await fetchGooglePlaces(trimmed, signal);
      if (googleHits.length > 0) return googleHits;
    } catch {
      if (signal?.aborted) return [];
    }
  }

  let results: PlaceSuggestion[] = [];
  try {
    const url =
      `${PHOTON_URL}?q=${encodeURIComponent(trimmed)}` +
      `&lat=${DEFAULT_BIAS_LAT}&lon=${DEFAULT_BIAS_LNG}&limit=6&lang=en`;
    const response = await fetch(url, { signal });
    if (response.ok) {
      const body = (await response.json()) as { features?: PhotonFeature[] };
      const features = Array.isArray(body.features) ? body.features : [];
      results = features
        .map(mapPhotonFeature)
        .filter((s): s is PlaceSuggestion => s !== null);
    }
  } catch {
    if (signal?.aborted) return [];
  }

  if (results.length < 2 && !signal?.aborted) {
    const fallback = await fetchNominatimFallback(trimmed, signal);
    const seen = new Set(results.map((r) => `${r.label.toLowerCase()}|${r.secondaryLabel.toLowerCase()}`));
    for (const item of fallback) {
      const key = `${item.label.toLowerCase()}|${item.secondaryLabel.toLowerCase()}`;
      if (!seen.has(key)) {
        seen.add(key);
        results.push(item);
      }
    }
  }

  return results.slice(0, 6);
}

/** Reverse-geocodes tapped/GPS coordinates into a readable venue address. */
export async function reverseGeocodeCoords(
  latitude: number,
  longitude: number,
  signal?: AbortSignal,
): Promise<PlaceSuggestion | null> {
  try {
    const url = `${PHOTON_REVERSE_URL}?lat=${latitude.toFixed(6)}&lon=${longitude.toFixed(6)}&lang=en`;
    const res = await fetch(url, { signal });
    if (!res.ok) return null;
    const body = (await res.json()) as { features?: PhotonFeature[] };
    const first = Array.isArray(body.features) ? body.features[0] : undefined;
    if (!first) return null;
    const mapped = mapPhotonFeature(first, 0);
    if (!mapped) return null;
    return { ...mapped, latitude, longitude };
  } catch {
    return null;
  }
}

export async function fetchVenueSuggestions(
  query: string,
  signal?: AbortSignal,
): Promise<PlaceSuggestion[]> {
  const trimmed = query.trim();
  if (trimmed.length < 3 || signal?.aborted) return [];
  const response = await api.get<{ items: PlaceSuggestion[] }>(
    `/api/v1/venues/search?q=${encodeURIComponent(trimmed)}&limit=6`,
  );
  return signal?.aborted ? [] : response.items;
}

export function formatPlaceSuggestion(suggestion: PlaceSuggestion): string {
  return [suggestion.label, suggestion.secondaryLabel].filter(Boolean).join(", ");
}

const CATEGORY_ICONS: Record<string, string> = {
  restaurant: "restaurant-outline",
  fast_food: "fast-food-outline",
  cafe: "cafe-outline",
  bar: "wine-outline",
  pub: "beer-outline",
  hotel: "bed-outline",
  hostel: "bed-outline",
  guest_house: "bed-outline",
  motel: "bed-outline",
  nightclub: "musical-notes-outline",
};

export function placeSuggestionIcon(category?: string): string {
  return (category && CATEGORY_ICONS[category]) || "location-outline";
}
