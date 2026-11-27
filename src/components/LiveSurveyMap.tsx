"use client";

import { useEffect, useRef, useState } from "react";
import type LType from "leaflet";
import { Compass, Globe2, MapPin } from "lucide-react";

export interface MapAreaPolygon {
  id: string;
  code: string;
  name_en: string;
  center_lat: number;
  center_lng: number;
  boundary: {
    type: "Polygon";
    coordinates: number[][][];
  };
}

export interface MapSurveyorMarker {
  id: string;
  employee_code: string;
  full_name: string;
  work_status: string;
  last_seen_at: string | null;
  survey_count: number;
  flagged_count: number;
  latitude: number | null;
  longitude: number | null;
  inside_assigned_zone: number | null;
  distance_to_zone_meters: number | null;
  assigned_area_name: string | null;
}

export interface MapSurveyPoint {
  id: string;
  surveyUid: string;
  verificationStatus: string;
  distanceToZoneMeters: number;
  collectedAt: string;
  surveyorName: string;
  areaName: string;
  lat: number;
  lng: number;
}

interface LiveSurveyMapProps {
  mode: "admin" | "surveyor";
  areas: MapAreaPolygon[];
  surveyors?: MapSurveyorMarker[];
  surveyPoints?: MapSurveyPoint[];
  selfLocation?: { lat: number; lng: number; insideZone: boolean } | null;
  heightClass?: string;
}

type GeoJsonCollection = {
  type: "FeatureCollection";
  features: Array<{
    type: "Feature";
    properties?: { name?: string };
    geometry: {
      type: "Polygon" | "MultiPolygon";
      coordinates: number[][][] | number[][][][];
    };
  }>;
};

let indiaBoundaryPromise: Promise<GeoJsonCollection | null> | null = null;
let indiaStatesPromise: Promise<GeoJsonCollection | null> | null = null;

function loadOfficialIndiaBoundary(): Promise<GeoJsonCollection | null> {
  if (!indiaBoundaryPromise) {
    indiaBoundaryPromise = fetch("/geo/india-official-boundary.geojson")
      .then((res) => (res.ok ? (res.json() as Promise<GeoJsonCollection>) : null))
      .catch(() => null);
  }
  return indiaBoundaryPromise;
}

function loadIndiaStates(): Promise<GeoJsonCollection | null> {
  if (!indiaStatesPromise) {
    indiaStatesPromise = fetch("/geo/india-states.geojson")
      .then((res) => (res.ok ? (res.json() as Promise<GeoJsonCollection>) : null))
      .catch(() => null);
  }
  return indiaStatesPromise;
}

export function LiveSurveyMap({
  mode,
  areas,
  surveyors = [],
  surveyPoints = [],
  selfLocation,
  heightClass = "h-[460px]",
}: LiveSurveyMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<LType.Map | null>(null);
  const initializingRef = useRef(false);
  const satLayerRef = useRef<LType.TileLayer | null>(null);
  const streetLayerRef = useRef<LType.TileLayer | null>(null);
  const vectorLayerRef = useRef<LType.LayerGroup | null>(null);
  const dataLayerRef = useRef<LType.LayerGroup | null>(null);
  const boundsRef = useRef<[number, number][]>([]);
  const [activeView, setActiveView] = useState<"zone" | "punjab" | "jk" | "india">("zone");
  const [zoomLevel, setZoomLevel] = useState<number>(mode === "surveyor" ? 13 : 8);

  useEffect(() => {
    let cancelled = false;

    async function init() {
      if (!containerRef.current || mapRef.current || initializingRef.current) return;
      initializingRef.current = true;

      try {
        const L = (await import("leaflet")).default;
        if (cancelled || !containerRef.current || mapRef.current) return;

        const initialCenter: [number, number] =
          areas.length > 0
            ? [areas[0].center_lat, areas[0].center_lng]
            : [31.1471, 75.3412];

        const initialZoom = mode === "surveyor" ? 13 : 8;
        const map = L.map(containerRef.current, {
          center: initialCenter,
          zoom: initialZoom,
          minZoom: 4,
        });

        // Satellite terrain base for zoom <= 10 (has zero disputed political border lines)
        const satLayer = L.tileLayer(
          "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
          {
            attribution:
              "Official India Boundary: Survey of India / DataMeet (ODbL) | Imagery: Esri",
            maxZoom: 18,
            opacity: initialZoom < 11 ? 1 : 0,
          }
        ).addTo(map);

        // Street navigation layer for local ward/city zoom >= 11
        const streetLayer = L.tileLayer(
          "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
          {
            attribution:
              '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
            maxZoom: 18,
            opacity: initialZoom >= 11 ? 1 : 0,
          }
        ).addTo(map);

        satLayerRef.current = satLayer;
        streetLayerRef.current = streetLayer;
        vectorLayerRef.current = L.layerGroup().addTo(map);
        dataLayerRef.current = L.layerGroup().addTo(map);
        mapRef.current = map;

        const syncZoomVisibility = () => {
          const z = map.getZoom();
          setZoomLevel(z);
          if (satLayerRef.current) satLayerRef.current.setOpacity(z < 11 ? 1 : 0);
          if (streetLayerRef.current) streetLayerRef.current.setOpacity(z >= 11 ? 1 : 0);
        };
        map.on("zoomend", syncZoomVisibility);

        // Load Official Survey of India outer boundary & Indian States vector layers
        const [indiaGeo, statesGeo] = await Promise.all([
          loadOfficialIndiaBoundary(),
          loadIndiaStates(),
        ]);

        if (!cancelled && vectorLayerRef.current && mapRef.current) {
          if (statesGeo) {
            L.geoJSON(statesGeo as unknown as GeoJSON.GeoJsonObject, {
              style: (feature) => {
                const name = String(feature?.properties?.name || "");
                const isPunjab = name === "Punjab";
                const isJK = name.includes("Jammu") || name.includes("Ladakh");
                return {
                  color: "#f8fafc",
                  weight: 1.2,
                  opacity: 0.85,
                  fillColor: isPunjab ? "#3b82f6" : isJK ? "#60a5fa" : "#93c5fd",
                  fillOpacity: isPunjab ? 0.22 : isJK ? 0.16 : 0.08,
                };
              },
              onEachFeature: (feature, layer) => {
                const name = feature?.properties?.name;
                if (name) {
                  layer.bindTooltip(String(name), { sticky: true, direction: "center" });
                }
              },
            }).addTo(vectorLayerRef.current);
          }

          if (indiaGeo) {
            L.geoJSON(indiaGeo as unknown as GeoJSON.GeoJsonObject, {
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
        }

        renderDataLayers(L);
      } finally {
        initializingRef.current = false;
      }
    }

    async function renderDataLayers(LParam?: typeof LType) {
      const L = LParam || (await import("leaflet")).default;
      const group = dataLayerRef.current;
      const map = mapRef.current;
      if (!group || !map) return;

      group.clearLayers();
      const boundsPoints: [number, number][] = [];

      for (const area of areas) {
        const ring = area.boundary?.coordinates?.[0];
        if (!ring) continue;
        const latLngs = ring.map(([lng, lat]) => [lat, lng] as [number, number]);
        latLngs.forEach((pt) => boundsPoints.push(pt));

        L.polygon(latLngs, {
          color: "#1d4ed8",
          weight: 2,
          fillColor: "#3b82f6",
          fillOpacity: 0.22,
        })
          .bindPopup(
            `<div style="font-size:12px"><strong>${area.name_en}</strong><br/>Code: ${area.code}</div>`
          )
          .addTo(group);
      }

      if (mode === "admin") {
        for (const s of surveyors) {
          if (s.latitude === null || s.longitude === null) continue;
          const pt: [number, number] = [s.latitude, s.longitude];
          boundsPoints.push(pt);
          const color =
            s.work_status !== "ACTIVE"
              ? "#64748b"
              : s.inside_assigned_zone === 1
                ? "#059669"
                : "#dc2626";

          L.circleMarker(pt, {
            radius: 9,
            color: "#ffffff",
            weight: 2,
            fillColor: color,
            fillOpacity: 0.95,
          })
            .bindPopup(
              `<div style="font-size:12px;line-height:1.4">
                <strong>${s.full_name}</strong> (${s.employee_code})<br/>
                Status: <b>${s.work_status}</b><br/>
                Zone: ${s.assigned_area_name || "N/A"}<br/>
                Inside Zone: ${s.inside_assigned_zone === 1 ? "Yes" : `No (${s.distance_to_zone_meters ?? 0}m away)`}<br/>
                Surveys: <b>${s.survey_count}</b> (Flagged: ${s.flagged_count})<br/>
                Last Seen: ${s.last_seen_at ? new Date(s.last_seen_at).toLocaleString() : "N/A"}
              </div>`
            )
            .addTo(group);
        }

        for (const p of surveyPoints) {
          const pt: [number, number] = [p.lat, p.lng];
          const color =
            p.verificationStatus === "VERIFIED"
              ? "#10b981"
              : p.verificationStatus === "LOW_ACCURACY"
                ? "#f59e0b"
                : "#ef4444";

          L.circleMarker(pt, {
            radius: 5,
            color,
            weight: 1.5,
            fillColor: color,
            fillOpacity: 0.75,
          })
            .bindPopup(
              `<div style="font-size:12px">
                <strong>${p.surveyUid}</strong><br/>
                Status: <b>${p.verificationStatus}</b><br/>
                Surveyor: ${p.surveyorName}<br/>
                Area: ${p.areaName}<br/>
                Dist outside zone: ${Math.round(p.distanceToZoneMeters || 0)}m
              </div>`
            )
            .addTo(group);
        }
      } else if (selfLocation) {
        const pt: [number, number] = [selfLocation.lat, selfLocation.lng];
        boundsPoints.push(pt);
        L.circleMarker(pt, {
          radius: 9,
          color: "#ffffff",
          weight: 2,
          fillColor: selfLocation.insideZone ? "#059669" : "#dc2626",
          fillOpacity: 0.95,
        })
          .bindPopup(
            `<div style="font-size:12px"><strong>Your Current Position</strong><br/>${
              selfLocation.insideZone ? "Inside Assigned Zone" : "Outside Assigned Zone"
            }</div>`
          )
          .addTo(group);
      }

      boundsRef.current = boundsPoints;
      if (activeView === "zone" && boundsPoints.length > 0) {
        map.fitBounds(boundsPoints, { padding: [24, 24], maxZoom: 14 });
      }
    }

    if (!mapRef.current) {
      init();
    } else {
      renderDataLayers();
    }

    return () => {
      cancelled = true;
    };
  }, [mode, areas, surveyors, surveyPoints, selfLocation, activeView]);

  useEffect(() => {
    return () => {
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
      initializingRef.current = false;
    };
  }, []);

  function jumpToView(view: "zone" | "punjab" | "jk" | "india") {
    setActiveView(view);
    const map = mapRef.current;
    if (!map) return;

    if (view === "zone" && boundsRef.current.length > 0) {
      map.fitBounds(boundsRef.current, { padding: [24, 24], maxZoom: 14 });
    } else if (view === "punjab") {
      map.setView([31.1471, 75.3412], 8);
    } else if (view === "jk") {
      map.setView([34.3, 76.6], 6);
    } else if (view === "india") {
      map.setView([22.8, 82.8], 4);
    }
  }

  return (
    <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-2">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-blue-950">
          <Globe2 className="h-3.5 w-3.5 text-blue-800" />
          Official India Map (Survey of India) •{" "}
          <span className="font-normal text-slate-500">
            {zoomLevel >= 11 ? "Local Street Navigation" : "Official India Boundary & States"}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          {[
            { id: "zone", label: "Assigned Zone" },
            { id: "punjab", label: "Punjab" },
            { id: "jk", label: "J&K & Ladakh" },
            { id: "india", label: "All India" },
          ].map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => jumpToView(preset.id as typeof activeView)}
              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold transition ${
                activeView === preset.id
                  ? "bg-blue-900 text-white"
                  : "border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
              }`}
            >
              {preset.id === "zone" ? (
                <MapPin className="h-3 w-3" />
              ) : (
                <Compass className="h-3 w-3" />
              )}
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      <div ref={containerRef} className={`w-full ${heightClass}`} />

      <div className="flex flex-wrap items-center gap-4 border-t border-slate-200 bg-white px-4 py-2 text-xs text-slate-600">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm border-2 border-yellow-400 bg-blue-100" />
          Official India Boundary (incl. J&amp;K &amp; Ladakh)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm border border-blue-700 bg-blue-400/40" />
          Assigned Zone Boundary
        </span>
        {mode === "admin" ? (
          <>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-600" />
              Active Surveyor / Verified Survey
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-amber-500" />
              Low GPS Accuracy
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-red-600" />
              Outside Zone / Suspicious Pattern
            </span>
          </>
        ) : (
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-600" />
            Your GPS Position (Other surveyors hidden for privacy)
          </span>
        )}
      </div>
    </div>
  );
}
