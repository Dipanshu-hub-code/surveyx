"use client";

import { useEffect, useRef } from "react";
import type LType from "leaflet";
import { LocateFixed } from "lucide-react";

interface AreaPickerMapProps {
  lat: number;
  lng: number;
  radiusKm: number;
  onSelect: (lat: number, lng: number) => void;
}

export function AreaPickerMap({ lat, lng, radiusKm, onSelect }: AreaPickerMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<LType.Map | null>(null);
  const initializingRef = useRef(false);
  const previewLayerRef = useRef<LType.LayerGroup | null>(null);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  useEffect(() => {
    let cancelled = false;

    async function init() {
      if (!containerRef.current || mapRef.current || initializingRef.current) return;
      initializingRef.current = true;

      try {
        const L = (await import("leaflet")).default;
        if (cancelled || !containerRef.current || mapRef.current) return;

        const map = L.map(containerRef.current, {
          center: [lat, lng],
          zoom: 12,
          minZoom: 6,
          maxBounds: [
            [28.5, 72.5],
            [33.5, 78.0],
          ],
        });

        L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
          attribution: "&copy; OpenStreetMap contributors",
          maxZoom: 18,
        }).addTo(map);

        previewLayerRef.current = L.layerGroup().addTo(map);
        mapRef.current = map;

        map.on("click", (e: LType.LeafletMouseEvent) => {
          const clickedLat = Number(e.latlng.lat.toFixed(5));
          const clickedLng = Number(e.latlng.lng.toFixed(5));
          onSelectRef.current(clickedLat, clickedLng);
        });

        setTimeout(() => mapRef.current?.invalidateSize(), 80);
      } finally {
        initializingRef.current = false;
      }
    }

    init();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let mounted = true;
    async function drawPreview() {
      const L = (await import("leaflet")).default;
      const group = previewLayerRef.current;
      if (!mounted || !group) return;

      group.clearLayers();
      const dLat = radiusKm / 110.574;
      const dLng = radiusKm / (111.32 * Math.cos((lat * Math.PI) / 180));

      const bounds: [number, number][] = [
        [lat - dLat, lng - dLng],
        [lat - dLat, lng + dLng],
        [lat + dLat, lng + dLng],
        [lat + dLat, lng - dLng],
      ];

      L.polygon(bounds, {
        color: "#1e3a8a",
        weight: 2,
        fillColor: "#3b82f6",
        fillOpacity: 0.22,
      }).addTo(group);

      L.circleMarker([lat, lng], {
        radius: 7,
        color: "#ffffff",
        weight: 2,
        fillColor: "#1d4ed8",
        fillOpacity: 1,
      })
        .bindPopup(`Selected Center: ${lat.toFixed(5)}, ${lng.toFixed(5)}`)
        .addTo(group);
    }

    drawPreview();
    return () => {
      mounted = false;
    };
  }, [lat, lng, radiusKm]);

  useEffect(() => {
    return () => {
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
      initializingRef.current = false;
    };
  }, []);

  function useCurrentGps() {
    if (!("geolocation" in navigator)) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const nextLat = Number(pos.coords.latitude.toFixed(5));
        const nextLng = Number(pos.coords.longitude.toFixed(5));
        onSelect(nextLat, nextLng);
        mapRef.current?.setView([nextLat, nextLng], 13);
      },
      () => undefined,
      { enableHighAccuracy: true, timeout: 6000 }
    );
  }

  return (
    <div className="overflow-hidden rounded-xl border border-slate-300 bg-slate-100">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2 text-[11px]">
        <span className="font-semibold text-slate-700">
          Click anywhere on the map to pick Survey Area GPS center ({lat.toFixed(5)}, {lng.toFixed(5)})
        </span>
        <button
          type="button"
          onClick={useCurrentGps}
          className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 font-semibold text-blue-900 hover:bg-blue-50"
        >
          <LocateFixed className="h-3.5 w-3.5" />
          Use My GPS
        </button>
      </div>
      <div ref={containerRef} className="h-[280px] w-full cursor-crosshair" />
    </div>
  );
}
