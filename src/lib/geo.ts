export interface LatLng {
  lat: number;
  lng: number;
}

export interface GeoPolygon {
  type: "Polygon";
  coordinates: number[][][]; // [ [ [lng, lat], ... ] ]
}

const EARTH_RADIUS_M = 6371000;

export function haversineDistanceMeters(a: LatLng, b: LatLng): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);

  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Ray-casting point-in-polygon check on [lng, lat] GeoJSON ring.
 */
export function isPointInPolygon(point: LatLng, polygon: GeoPolygon): boolean {
  const ring = polygon.coordinates?.[0];
  if (!ring || ring.length < 3) return false;

  let inside = false;
  const x = point.lng;
  const y = point.lat;

  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];

    const intersect =
      yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }

  return inside;
}

/**
 * Approximate minimum distance in meters from point to polygon boundary segments.
 * Returns 0 if inside polygon.
 */
export function distanceToPolygonMeters(point: LatLng, polygon: GeoPolygon): number {
  if (isPointInPolygon(point, polygon)) return 0;
  const ring = polygon.coordinates?.[0];
  if (!ring || ring.length < 2) return 999999;

  let minDist = Infinity;
  for (let i = 0; i < ring.length - 1; i++) {
    const a: LatLng = { lng: ring[i][0], lat: ring[i][1] };
    const b: LatLng = { lng: ring[i + 1][0], lat: ring[i + 1][1] };
    const d = pointToSegmentDistanceMeters(point, a, b);
    if (d < minDist) minDist = d;
  }
  return Math.round(minDist);
}

function pointToSegmentDistanceMeters(p: LatLng, a: LatLng, b: LatLng): number {
  // Local equirectangular projection around point p
  const cosLat = Math.cos((p.lat * Math.PI) / 180);
  const toXY = (pt: LatLng) => ({
    x: (pt.lng - a.lng) * cosLat * 111320,
    y: (pt.lat - a.lat) * 110540,
  });

  const P = toXY(p);
  const B = toXY(b);
  const lenSq = B.x * B.x + B.y * B.y;
  if (lenSq === 0) return haversineDistanceMeters(p, a);

  const t = Math.max(0, Math.min(1, (P.x * B.x + P.y * B.y) / lenSq));
  const projX = t * B.x;
  const projY = t * B.y;
  return Math.hypot(P.x - projX, P.y - projY);
}

export type VerificationStatus =
  | "VERIFIED"
  | "OUTSIDE_ZONE"
  | "LOW_ACCURACY"
  | "SUSPICIOUS_PATTERN";

export interface VerificationResult {
  insideZone: boolean;
  distanceToZoneMeters: number;
  status: VerificationStatus;
  flags: string[];
}

export function evaluateSurveyVerification(params: {
  point: LatLng;
  accuracyMeters: number;
  polygon: GeoPolygon;
  previousSurvey?: { lat: number; lng: number; collectedAt: string } | null;
  collectedAt: string;
}): VerificationResult {
  const insideZone = isPointInPolygon(params.point, params.polygon);
  const distanceToZoneMeters = insideZone
    ? 0
    : distanceToPolygonMeters(params.point, params.polygon);
  const flags: string[] = [];

  if (!insideZone) {
    flags.push(`OUTSIDE_ASSIGNED_ZONE_${distanceToZoneMeters}M`);
  }

  if (params.accuracyMeters > 100) {
    flags.push(`LOW_GPS_ACCURACY_${Math.round(params.accuracyMeters)}M`);
  }

  if (params.previousSurvey) {
    const prevMs = new Date(params.previousSurvey.collectedAt).getTime();
    const currMs = new Date(params.collectedAt).getTime();
    const diffSec = Math.abs(currMs - prevMs) / 1000;

    if (diffSec < 60) {
      flags.push("RAPID_SUBMISSION_UNDER_60S");
    }

    if (diffSec > 0) {
      const distM = haversineDistanceMeters(params.point, {
        lat: params.previousSurvey.lat,
        lng: params.previousSurvey.lng,
      });
      const speedKmh = (distM / 1000) / (diffSec / 3600);
      if (distM > 1500 && speedKmh > 120) {
        flags.push(`IMPOSSIBLE_TRAVEL_${Math.round(speedKmh)}KMH`);
      }
    }
  }

  let status: VerificationStatus = "VERIFIED";
  if (flags.some((f) => f.startsWith("RAPID_") || f.startsWith("IMPOSSIBLE_"))) {
    status = "SUSPICIOUS_PATTERN";
  } else if (!insideZone) {
    status = "OUTSIDE_ZONE";
  } else if (params.accuracyMeters > 100) {
    status = "LOW_ACCURACY";
  }

  return {
    insideZone,
    distanceToZoneMeters,
    status,
    flags,
  };
}
