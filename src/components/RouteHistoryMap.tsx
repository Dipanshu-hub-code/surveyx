"use client";

import { useEffect, useRef } from "react";
import type LType from "leaflet";
import { Route as RouteIcon } from "lucide-react";

export interface RoutePointItem {
  id: string;
  latitude: number;
  longitude: number;
  accuracyMeters: number | null;
  speedMps: number | null;
  insideAssignedZone: boolean;
  recordedAt: string;
}

export interface RouteSessionItem {
  routeId: string;
  surveyorName: string;
  surveyorCode: string;
  areaName: string;
  areaCode: string;
  areaBoundary: {
    type: "Polygon";
    coordinates: number[][][];
  } | null;
  startTime: string;
  endTime: string;
  durationSeconds: number;
  totalDistanceMeters: number;
  pointCount: number;
  points: RoutePointItem[];
}

export function RouteHistoryMap({ route }: { route: RouteSessionItem | null }) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<LType.Map | null>(null);
  const initializingRef = useRef(false);
  const satLayerRef = useRef<LType.TileLayer | null>(null);
  const streetLayerRef = useRef<LType.TileLayer | null>(null);
  const vectorLayerRef = useRef<LType.LayerGroup | null>(null);
  const routeLayerRef = useRef<LType.LayerGroup | null>(null);

  useEffect(() => {
    let unmounted = false;

    const syncZoomVisibility = (map: LType.Map) => {
      const z = map.getZoom();
      if (satLayerRef.current) satLayerRef.current.setOpacity(z < 11 ? 1 : 0);
      if (streetLayerRef.current) streetLayerRef.current.setOpacity(z >= 11 ? 1 : 0);
    };

    async function init() {
      if (!containerRef.current || mapRef.current || initializingRef.current) return;
      initializingRef.current = true;

      try {
        const L = (await import("leaflet")).default;
        if (unmounted || !containerRef.current || mapRef.current) return;

        const map = L.map(containerRef.current, {
          center: [31.1471, 75.3412],
          zoom: 8,
          minZoom: 4,
          maxBounds: [
            [-5, 50],
            [42, 110],
          ],
          maxBoundsViscosity: 0.7,
        });

        const satLayer = L.tileLayer(
          "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
          {
            attribution:
              "Official India Boundary: Survey of India / DataMeet (ODbL) | Imagery: Esri",
            maxZoom: 18,
            opacity: 1,
          }
        ).addTo(map);

        const streetLayer = L.tileLayer(
          "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
          {
            attribution:
              '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
            maxZoom: 18,
            opacity: 0,
          }
        ).addTo(map);

        satLayerRef.current = satLayer;
        streetLayerRef.current = streetLayer;
        vectorLayerRef.current = L.layerGroup().addTo(map);
        routeLayerRef.current = L.layerGroup().addTo(map);
        mapRef.current = map;

        map.on("zoomend", () => syncZoomVisibility(map));

        const [indiaMod, statesMod] = await Promise.all([
          import("@/lib/geo-india-boundary.json"),
          import("@/lib/geo-india-states.json"),
        ]);

        if (!unmounted && vectorLayerRef.current && mapRef.current) {
          L.geoJSON(statesMod.default as unknown as GeoJSON.GeoJsonObject, {
            interactive: false,
            style: {
              color: "#f8fafc",
              weight: 1,
              opacity: 0.65,
              fillColor: "transparent",
              fillOpacity: 0,
            },
          }).addTo(vectorLayerRef.current);

          L.geoJSON(indiaMod.default as unknown as GeoJSON.GeoJsonObject, {
            interactive: false,
            style: {
              color: "#facc15",
              weight: 2.5,
              opacity: 1,
              fillColor: "transparent",
              fillOpacity: 0,
            },
          }).addTo(vectorLayerRef.current);
        }

        setTimeout(() => {
          mapRef.current?.invalidateSize();
        }, 80);
      } finally {
        initializingRef.current = false;
      }
    }

    init();

    return () => {
      unmounted = true;
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
      initializingRef.current = false;
    };
  }, []);

  useEffect(() => {
    async function drawRoute() {
      const L = (await import("leaflet")).default;
      const group = routeLayerRef.current;
      const map = mapRef.current;
      if (!group || !map) return;

      group.clearLayers();
      if (!route || route.points.length === 0) return;

      const bounds: [number, number][] = [];

      if (route.areaBoundary?.coordinates?.[0]) {
        const zoneLatLngs = route.areaBoundary.coordinates[0].map(
          ([lng, lat]) => [lat, lng] as [number, number]
        );
        zoneLatLngs.forEach((pt) => bounds.push(pt));
        L.polygon(zoneLatLngs, {
          color: "#1d4ed8",
          weight: 2,
          dashArray: "5,5",
          fillColor: "#3b82f6",
          fillOpacity: 0.12,
        })
          .bindPopup(`<strong>Assigned Zone:</strong> ${route.areaName} (${route.areaCode})`)
          .addTo(group);
      }

      const pathLatLngs = route.points.map(
        (p) => [p.latitude, p.longitude] as [number, number]
      );
      pathLatLngs.forEach((pt) => bounds.push(pt));

      L.polyline(pathLatLngs, {
        color: "#2563eb",
        weight: 4,
        opacity: 0.9,
      }).addTo(group);

      route.points.forEach((pt, idx) => {
        const isFirst = idx === 0;
        const isLast = idx === route.points.length - 1;
        const color = isFirst
          ? "#059669"
          : isLast
            ? "#dc2626"
            : pt.insideAssignedZone
              ? "#2563eb"
              : "#f59e0b";

        const label = isFirst ? "START" : isLast ? "END / LATEST" : `Point #${idx + 1}`;
        const marker = L.circleMarker([pt.latitude, pt.longitude], {
          radius: isFirst || isLast ? 8 : 4,
          color: "#ffffff",
          weight: 2,
          fillColor: color,
          fillOpacity: 0.95,
        })
          .bindPopup(
            `<div style="font-size:12px;line-height:1.4">
              <strong>${label}</strong><br/>
              Time: ${new Date(pt.recordedAt).toLocaleString()}<br/>
              Accuracy: ${pt.accuracyMeters !== null ? `±${Math.round(pt.accuracyMeters)}m` : "N/A"}<br/>
              Speed: ${pt.speedMps !== null ? `${(pt.speedMps * 3.6).toFixed(1)} km/h` : "N/A"}<br/>
              Zone: ${pt.insideAssignedZone ? "Inside Assigned Zone" : "Outside Zone"}
            </div>`,
            { offset: [0, -8] }
          )
          .addTo(group);
        if (isLast) marker.bringToFront();
      });

      if (bounds.length > 0) {
        map.fitBounds(bounds, { padding: [28, 28], maxZoom: 15 });
        setTimeout(() => {
          const z = map.getZoom();
          if (satLayerRef.current) satLayerRef.current.setOpacity(z < 11 ? 1 : 0);
          if (streetLayerRef.current) streetLayerRef.current.setOpacity(z >= 11 ? 1 : 0);
        }, 120);
      }
    }

    drawRoute();
  }, [route]);

  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-2 text-xs">
        <div className="flex items-center gap-1.5 font-semibold text-blue-950">
          <RouteIcon className="h-4 w-4 text-blue-800" />
          {route
            ? `${route.surveyorName} (${route.surveyorCode}) • ${route.areaName}`
            : "Select a route from the history list"}
        </div>
        <div className="flex items-center gap-3 text-[11px] text-slate-600">
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-600" /> Start
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-full bg-red-600" /> End / Latest
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-0.5 w-4 bg-blue-600" /> Travel Path
          </span>
        </div>
      </div>
      <div ref={containerRef} className="h-[420px] w-full" />
    </div>
  );
}
