/// <reference types="google.maps" />
import { useEffect, useRef, useState } from "react";
import { MAP_ID, importGoogleLibrary, isGoogleMapsEnabled, onGoogleMapsFailure } from "../utils/googleMaps";

interface PinMapProps {
  /** The current pin, as the form stores it ("" when none yet). */
  latitude?: string;
  longitude?: string;
  /** Where to open when there is no pin yet (city/state centroid, else Lagos). */
  fallbackCenter?: { lat: number; lng: number } | null;
  /** The buyer tapped the map or finished dragging the pin. */
  onPin: (lat: number, lng: number) => void;
}

const LAGOS = { lat: 6.5244, lng: 3.3792 };
const PIN_ZOOM = 17;

const toNumber = (v?: string) => {
  const n = Number(v);
  return v && Number.isFinite(n) ? n : null;
};

/**
 * Google map with one draggable pin: the buyer's last word on where the door is.
 * Renders nothing without a working Google key, so the form simply looks as it
 * did before the map existed.
 */
const PinMap = ({ latitude, longitude, fallbackCenter, onPin }: PinMapProps) => {
  const [available, setAvailable] = useState(isGoogleMapsEnabled());
  const [ready, setReady] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<google.maps.Map | null>(null);
  const markerRef = useRef<google.maps.marker.AdvancedMarkerElement | null>(null);
  const onPinRef = useRef(onPin);
  onPinRef.current = onPin;

  const lat = toNumber(latitude);
  const lng = toNumber(longitude);
  const hasPin = lat !== null && lng !== null;

  useEffect(() => onGoogleMapsFailure(() => setAvailable(false)), []);

  // Build the map once.
  useEffect(() => {
    if (!available || !boxRef.current || mapRef.current) return;
    let cancelled = false;

    (async () => {
      try {
        const { Map } = await importGoogleLibrary<google.maps.MapsLibrary>("maps");
        const { AdvancedMarkerElement } = await importGoogleLibrary<google.maps.MarkerLibrary>("marker");
        if (cancelled || !boxRef.current) return;

        const map = new Map(boxRef.current, {
          center: hasPin ? { lat: lat!, lng: lng! } : fallbackCenter || LAGOS,
          zoom: hasPin ? PIN_ZOOM : 12,
          mapId: MAP_ID,
          gestureHandling: "greedy",
          disableDefaultUI: true,
          zoomControl: true,
          clickableIcons: false,
        });
        const marker = new AdvancedMarkerElement({
          map: hasPin ? map : null,
          position: hasPin ? { lat: lat!, lng: lng! } : null,
          gmpDraggable: true,
          title: "Your delivery spot",
        });

        const report = (position: google.maps.LatLng | google.maps.LatLngLiteral | null | undefined) => {
          if (!position) return;
          const p = typeof (position as google.maps.LatLng).lat === "function"
            ? { lat: (position as google.maps.LatLng).lat(), lng: (position as google.maps.LatLng).lng() }
            : (position as google.maps.LatLngLiteral);
          onPinRef.current(p.lat, p.lng);
        };

        // Reverse geocoding happens upstream on these two events only, never mid-drag.
        marker.addListener("dragend", () => report(marker.position));
        map.addListener("click", (e: google.maps.MapMouseEvent) => {
          if (!e.latLng) return;
          marker.position = e.latLng;
          marker.map = map;
          report(e.latLng);
        });

        mapRef.current = map;
        markerRef.current = marker;
        setReady(true);
      } catch {
        if (!cancelled) setAvailable(false);
      }
    })();

    return () => {
      cancelled = true;
    };
    // Built once; later pin changes are applied by the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [available]);

  // Follow pins set elsewhere (search pick, GPS fix) and zoom in so small errors show.
  useEffect(() => {
    const map = mapRef.current;
    const marker = markerRef.current;
    if (!ready || !map || !marker) return;
    if (!hasPin) {
      marker.map = null;
      if (fallbackCenter) map.panTo(fallbackCenter);
      return;
    }
    const current = marker.position as google.maps.LatLngLiteral | null;
    const moved = !current || Math.abs(Number(current.lat) - lat!) > 1e-6 || Math.abs(Number(current.lng) - lng!) > 1e-6;
    marker.position = { lat: lat!, lng: lng! };
    marker.map = map;
    if (moved) {
      map.panTo({ lat: lat!, lng: lng! });
      if ((map.getZoom() ?? 0) < PIN_ZOOM - 1) map.setZoom(PIN_ZOOM);
    }
  }, [ready, hasPin, lat, lng, fallbackCenter]);

  if (!available) return null;

  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <label className="block text-xs font-medium text-gray-700">
          {hasPin ? "Check the pin: drag it to your exact gate" : "Or tap the map to drop a pin"}
        </label>
        {hasPin && <span className="shrink-0 text-[10px] text-gray-400">Pinch or use + / − to zoom</span>}
      </div>
      <div className="relative h-56 sm:h-64 w-full overflow-hidden rounded-xl border border-gray-200 bg-gray-100">
        <div ref={boxRef} className="absolute inset-0" />
        {!ready && (
          <div className="absolute inset-0 flex items-center justify-center text-xs text-gray-500">
            <span className="mr-2 h-4 w-4 animate-spin rounded-full border-2 border-gray-300 border-t-gray-600" />
            Loading map…
          </div>
        )}
      </div>
      <p className="text-[11px] text-gray-500">
        The courier goes to the pin, so put it on your building or gate, not the middle of the road.
      </p>
    </div>
  );
};

export default PinMap;
