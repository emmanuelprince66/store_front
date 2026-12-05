/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Geoapify address search: the fallback when Google is not set up. */
  readonly VITE_GEOAPIFY_KEY?: string;
  /** Google Maps Platform key (Maps JavaScript, Places (New), Geocoding). Optional. */
  readonly VITE_GOOGLE_MAPS_API_KEY?: string;
  /** Google Map ID for the draggable pin. Optional: DEMO_MAP_ID is used without it. */
  readonly VITE_GOOGLE_MAPS_MAP_ID?: string;
}
