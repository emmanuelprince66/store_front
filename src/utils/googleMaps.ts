/// <reference types="google.maps" />
import type { GeocodeSuggestion } from "./geocode";

// Google Maps Platform: address search (Places API (New)), reverse geocoding
// (Geocoding API) and the draggable pin map (Maps JavaScript API).
//
// Everything here is OPTIONAL. With no VITE_GOOGLE_MAPS_API_KEY, or when Google
// refuses the key (billing off, domain not allowed, API not enabled), every
// function reports "unavailable" and ./geocode.ts falls back to Geoapify →
// OpenStreetMap → the city/state centroid, exactly as before Google was added.
//
// The key is public (bundled into the page). It is protected by the HTTP
// referrer + API restrictions set on it in Google Cloud Console.

const API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined)?.trim() || "";
/** Needed for the draggable AdvancedMarker. DEMO_MAP_ID works until a real one is created. */
export const MAP_ID = (import.meta.env.VITE_GOOGLE_MAPS_MAP_ID as string | undefined)?.trim() || "DEMO_MAP_ID";

declare global {
  interface Window {
    __syncGmapsReady?: () => void;
    gm_authFailure?: () => void;
  }
}

// ─── Health ─────────────────────────────────────────────────────────────────
// Once Google fails (auth failure, script blocked, a call rejected for
// billing/permissions) we stop using it for the rest of the visit, so the
// buyer isn't left waiting on a provider that won't answer.

let broken = false;
const listeners = new Set<() => void>();

const markBroken = (reason: string, detail?: unknown) => {
  if (broken) return;
  broken = true;
  console.warn(`[maps] Google Maps disabled for this visit: ${reason}. Using the fallback address search.`, detail ?? "");
  listeners.forEach((fn) => fn());
};

/** True while Google is configured and hasn't failed. */
export const isGoogleMapsEnabled = () => Boolean(API_KEY) && !broken;

/** Called once if Google stops working (to hide the map). Returns an unsubscribe. */
export const onGoogleMapsFailure = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};

// ─── Loader ─────────────────────────────────────────────────────────────────

let loading: Promise<void> | null = null;

const loadGoogleMaps = (): Promise<void> => {
  if (!isGoogleMapsEnabled()) return Promise.reject(new Error("Google Maps not available"));
  if ((window as { google?: typeof google }).google?.maps?.importLibrary) return Promise.resolve();
  if (loading) return loading;

  loading = new Promise<void>((resolve, reject) => {
    // Google calls this when the key is rejected (bad key, referrer not
    // allowed, billing disabled). The map shows an error overlay; we hide it.
    window.gm_authFailure = () => markBroken("the API key was rejected");
    window.__syncGmapsReady = () => resolve();

    const params = new URLSearchParams({
      key: API_KEY,
      v: "weekly",
      loading: "async",
      callback: "__syncGmapsReady",
      language: "en",
    });
    const script = document.createElement("script");
    script.src = `https://maps.googleapis.com/maps/api/js?${params}`;
    script.async = true;
    script.onerror = () => {
      markBroken("the script could not load");
      loading = null;
      reject(new Error("Google Maps script failed to load"));
    };
    document.head.appendChild(script);
  });

  // Never hang checkout on a slow network: give up after 10 s.
  return Promise.race([
    loading,
    new Promise<void>((_, reject) => setTimeout(() => reject(new Error("Google Maps load timed out")), 10_000)),
  ]);
};

/** Start loading early (when the address form opens) so the first search isn't slowed by it. */
export const preloadGoogleMaps = () => {
  if (isGoogleMapsEnabled()) loadGoogleMaps().catch(() => undefined);
};

/** Resolves to `fallback` if `promise` takes longer than `ms`. */
const withTimeout = <T,>(promise: Promise<T>, ms: number, fallback: T): Promise<T> =>
  Promise.race([promise, new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms))]);

/** Loads one Google library, or throws (callers fall back). */
export const importGoogleLibrary = async <T>(name: string): Promise<T> => {
  await loadGoogleMaps();
  return (await google.maps.importLibrary(name)) as T;
};

/** Runs a Google call; a refusal (billing, permission, quota) switches Google off for the visit. */
const guarded = async <T>(what: string, run: () => Promise<T>): Promise<T | null> => {
  if (!isGoogleMapsEnabled()) return null;
  try {
    return await run();
  } catch (error) {
    const message = String((error as Error)?.message || error);
    // Zero results / bad input are normal; anything else means Google can't serve us.
    if (!/ZERO_RESULTS|INVALID_REQUEST|NOT_FOUND/i.test(message)) markBroken(`${what} failed`, message);
    return null;
  }
};

// ─── Shared mapping ─────────────────────────────────────────────────────────

type Component = { long: string; short: string; types: string[] };

const pick = (parts: Component[], ...types: string[]) =>
  types.map((type) => parts.find((p) => p.types.includes(type))).find(Boolean);

const normalizeStateName = (name?: string) => (name || "").replace(/\s+state$/i, "").trim();

const toSuggestion = (
  id: string,
  parts: Component[],
  formatted: string,
  lat: number,
  lng: number,
  precision: string,
): GeocodeSuggestion => {
  const streetNumber = pick(parts, "street_number")?.long || "";
  const route = pick(parts, "route")?.long || "";
  const premise = pick(parts, "premise", "establishment", "point_of_interest")?.long || "";
  const state = pick(parts, "administrative_area_level_1");
  const country = pick(parts, "country");
  const streetLine = [streetNumber, route].filter(Boolean).join(" ") || premise || formatted.split(",")[0] || "";
  return {
    id,
    label: formatted || streetLine,
    address: streetLine,
    city:
      pick(parts, "locality", "postal_town", "administrative_area_level_2", "sublocality", "neighborhood")?.long || "",
    state: normalizeStateName(state?.long),
    // Google's short form is often the ISO code ("LA"), sometimes just the name again.
    stateCode: state && state.short.length <= 3 ? state.short.toUpperCase() : "",
    country: country?.long || "",
    countryCode: (country?.short || "").toUpperCase(),
    latitude: lat.toFixed(6),
    longitude: lng.toFixed(6),
    precision,
  };
};

// ─── Address search (Places API (New), session billed) ──────────────────────
// One session token covers the keystrokes of one search plus the single place
// details call made when a suggestion is picked. Picking ends the session; a new
// token starts the next one. Abandoned sessions are billed per request, which is
// why we debounce and need 3+ characters before asking.

let sessionToken: google.maps.places.AutocompleteSessionToken | null = null;

export const googleAddressSuggestions = async (
  query: string,
  countryCode?: string,
): Promise<GeocodeSuggestion[] | null> =>
  // A slow answer (> 3 s) gets the fallback for this search; Google stays on for the next.
  withTimeout(searchGoogle(query, countryCode), 3000, null);

const searchGoogle = (query: string, countryCode?: string): Promise<GeocodeSuggestion[] | null> =>
  guarded("address search", async () => {
    const { AutocompleteSuggestion, AutocompleteSessionToken } =
      await importGoogleLibrary<google.maps.PlacesLibrary>("places");
    sessionToken ??= new AutocompleteSessionToken();

    const { suggestions } = await AutocompleteSuggestion.fetchAutocompleteSuggestions({
      input: query,
      sessionToken,
      language: "en",
      ...(countryCode ? { includedRegionCodes: [countryCode.toLowerCase()] } : {}),
    });

    return suggestions
      .map((s) => s.placePrediction)
      .filter((p): p is google.maps.places.PlacePrediction => Boolean(p))
      .slice(0, 6)
      .map((prediction, index): GeocodeSuggestion => {
        const main = prediction.mainText?.toString() || prediction.text.toString();
        const secondary = prediction.secondaryText?.toString() || "";
        return {
          id: prediction.placeId || String(index),
          label: prediction.text.toString(),
          address: main,
          // Shown under the street in the dropdown until the pick resolves it.
          city: secondary,
          state: "",
          stateCode: "",
          country: "",
          countryCode: "",
          latitude: "",
          longitude: "",
          precision: "google",
          // Coordinates come from the place details call, made only on pick.
          resolve: async () => {
            const place = prediction.toPlace();
            const done = await guarded("place details", () =>
              place.fetchFields({ fields: ["location", "addressComponents", "formattedAddress", "types"] }),
            );
            sessionToken = null; // the pick ends this billing session
            const location = place.location;
            if (!done || !location) return null;
            const parts = (place.addressComponents || []).map((c) => ({
              long: c.longText || "",
              short: c.shortText || "",
              types: c.types,
            }));
            return toSuggestion(
              place.id,
              parts,
              place.formattedAddress || prediction.text.toString(),
              location.lat(),
              location.lng(),
              (place.types || [])[0] || "google",
            );
          },
        };
      });
  });

// ─── Reverse geocoding (pin → readable address) ─────────────────────────────
// Only after the pin settles (GPS fix, tap, drag end), never during a drag,
// and cached by ~1 m so re-dropping the same spot is free.

const reverseCache = new Map<string, GeocodeSuggestion | null>();

export const googleReverseGeocode = async (lat: number, lng: number): Promise<GeocodeSuggestion | null | undefined> => {
  const key = `${lat.toFixed(5)},${lng.toFixed(5)}`;
  if (reverseCache.has(key)) return reverseCache.get(key);

  const result = await withTimeout<GeocodeSuggestion | null | undefined>(guarded("reverse geocoding", async () => {
    const { Geocoder } = await importGoogleLibrary<google.maps.GeocodingLibrary>("geocoding");
    const { results } = await new Geocoder().geocode({ location: { lat, lng }, language: "en" });
    // Skip bare plus codes ("6FR5+2X Lagos"): a street or building reads better.
    const best = results.find((r) => !r.types.includes("plus_code")) || results[0];
    if (!best) return null;
    const parts = best.address_components.map((c) => ({ long: c.long_name, short: c.short_name, types: c.types }));
    // Keep the PIN's coordinates, not the result's: the buyer placed the pin.
    return toSuggestion(best.place_id, parts, best.formatted_address, lat, lng, best.types[0] || "google");
  }), 5000, undefined);

  // Too slow: let the caller use the fallback this time (and don't cache it).
  if (result === undefined) return undefined;

  // undefined = Google unavailable (caller falls back); null = Google found nothing.
  if (result === null && !isGoogleMapsEnabled()) return undefined;
  reverseCache.set(key, result);
  return result;
};
