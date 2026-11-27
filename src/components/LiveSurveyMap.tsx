"use client";

import { useEffect, useRef } from "react";
import type LType from "leaflet";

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
  const layerGroupRef = useRef<LType.LayerGroup | null>(null);

  useEffect(() => {
    let mounted = true;
    async function init() {
      if (!containerRef.current || mapRef.current) return;
      const L = (await import("leaflet")).default;
      if (!mounted || !containerRef.current) return;

      const initialCenter: [number, number] =
        areas.length > 0
          ? [areas[0].center_lat, areas[0].center_lng]
          : [31.1471, 75.3412]; // Punjab center

      const map = L.map(containerRef.current, {
        center: initialCenter,
        zoom: mode === "surveyor" ? 13 : 8,
      });

      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "&copy; OpenStreetMap contributors",
        maxZoom: 18,
      }).addTo(map);

      layerGroupRef.current = L.layerGroup().addTo(map);
      mapRef.current = map;
      renderLayers(L);
    }

    async function renderLayers(LParam?: typeof LType) {
      const L = LParam || (await import("leaflet")).default;
      const group = layerGroupRef.current;
      const map = mapRef.current;
      if (!group || !map) return;

      group.clearLayers();
      const boundsPoints: [number, number][] = [];

      // Draw assigned zone polygons
      for (const area of areas) {
        const ring = area.boundary?.coordinates?.[0];
        if (!ring) continue;
        const latLngs = ring.map(([lng, lat]) => [lat, lng] as [number, number]);
        latLngs.forEach((pt) => boundsPoints.push(pt));

        L.polygon(latLngs, {
          color: "#1e40af",
          weight: 2,
          fillColor: "#3b82f6",
          fillOpacity: 0.14,
        })
          .bindPopup(
            `<div style="font-size:12px"><strong>${area.name_en}</strong><br/>Code: ${area.code}</div>`
          )
          .addTo(group);
      }

      if (mode === "admin") {
        // Draw surveyor latest positions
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

        // Draw survey GPS points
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
            fillOpacity: 0.7,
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

      if (boundsPoints.length > 0) {
        map.fitBounds(boundsPoints, { padding: [24, 24], maxZoom: 14 });
      }
    }

    if (!mapRef.current) {
      init();
    } else {
      renderLayers();
    }

    return () => {
      mounted = false;
    };
  }, [mode, areas, surveyors, surveyPoints, selfLocation]);

  useEffect(() => {
    return () => {
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
  }, []);

  return (
    <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
      <div ref={containerRef} className={`w-full ${heightClass}`} />
      <div className="flex flex-wrap items-center gap-4 border-t border-slate-200 bg-white px-4 py-2 text-xs text-slate-600">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm border border-blue-800 bg-blue-400/40" />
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
