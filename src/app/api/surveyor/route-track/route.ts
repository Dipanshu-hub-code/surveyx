import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { GeoPolygon, haversineDistanceMeters, isPointInPolygon } from "@/lib/geo";
import { checkRateLimit } from "@/lib/rate-limit";

const RoutePointSchema = z.object({
  pointUid: z.string().min(4).max(80),
  assignmentId: z.string().optional(),
  surveyAreaId: z.string().optional(),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  accuracyMeters: z.number().min(0).max(10000).optional(),
  speedMps: z.number().min(0).max(200).nullable().optional(),
  recordedAt: z.string().min(10),
});

const RouteBatchSchema = z.object({
  consentConfirmed: z.literal(true),
  points: z.array(RoutePointSchema).min(1).max(200),
});

export async function POST(req: Request) {
  const auth = await requireRole(["SURVEYOR", "SUPERVISOR", "ADMIN"]);
  if ("error" in auth) return auth.error;

  const rl = checkRateLimit(`route:${auth.session.userId}`, 120, 60_000);
  if (!rl.allowed) {
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

  const body = await req.json().catch(() => null);
  const parsed = RouteBatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Explicit consent and valid route points are required" },
      { status: 400 }
    );
  }

  const db = getDb();
  const policy = db
    .prepare("SELECT gps_retention_days FROM retention_policies WHERE id = 1")
    .get() as { gps_retention_days: number } | undefined;
  const retentionDays = policy?.gps_retention_days ?? 30;
  const expiresAt = new Date(Date.now() + retentionDays * 86400_000).toISOString();
  const nowIso = new Date().toISOString();

  // Cache area polygons during batch
  const polyCache = new Map<string, GeoPolygon>();
  const getPoly = (areaId?: string) => {
    if (!areaId) return null;
    if (polyCache.has(areaId)) return polyCache.get(areaId)!;
    const row = db
      .prepare("SELECT boundary_geojson FROM survey_areas WHERE id = ?")
      .get(areaId) as { boundary_geojson: string } | undefined;
    if (!row) return null;
    const poly = JSON.parse(row.boundary_geojson) as GeoPolygon;
    polyCache.set(areaId, poly);
    return poly;
  };

  let lastPt = db
    .prepare(
      `SELECT latitude, longitude, recorded_at
       FROM route_points WHERE surveyor_id = ?
       ORDER BY recorded_at DESC LIMIT 1`
    )
    .get(auth.session.userId) as
    | { latitude: number; longitude: number; recorded_at: string }
    | undefined;

  const insertStmt = db.prepare(
    `INSERT OR IGNORE INTO route_points (
      id, point_uid, surveyor_id, assignment_id, survey_area_id,
      latitude, longitude, accuracy_meters, speed_mps, inside_assigned_zone,
      recorded_at, synced_at, expires_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  const acceptedUids: string[] = [];
  let skippedCount = 0;

  const sorted = [...parsed.data.points].sort(
    (a, b) => new Date(a.recordedAt).getTime() - new Date(b.recordedAt).getTime()
  );

  for (const pt of sorted) {
    // Filter out grossly inaccurate readings (>150m)
    if (pt.accuracyMeters !== undefined && pt.accuracyMeters > 150) {
      acceptedUids.push(pt.pointUid);
      skippedCount += 1;
      continue;
    }

    // Prevent near-duplicate stationary points (< 5m within < 300s)
    if (lastPt) {
      const dist = haversineDistanceMeters(
        { lat: lastPt.latitude, lng: lastPt.longitude },
        { lat: pt.latitude, lng: pt.longitude }
      );
      const dtSec = Math.abs(
        (new Date(pt.recordedAt).getTime() - new Date(lastPt.recorded_at).getTime()) / 1000
      );
      if (dist < 5 && dtSec < 300) {
        acceptedUids.push(pt.pointUid);
        skippedCount += 1;
        continue;
      }
    }

    const poly = getPoly(pt.surveyAreaId);
    const insideZone = poly
      ? isPointInPolygon({ lat: pt.latitude, lng: pt.longitude }, poly)
      : true;

    insertStmt.run(
      crypto.randomUUID(),
      pt.pointUid,
      auth.session.userId,
      pt.assignmentId || null,
      pt.surveyAreaId || null,
      pt.latitude,
      pt.longitude,
      pt.accuracyMeters ?? null,
      pt.speedMps ?? null,
      insideZone ? 1 : 0,
      pt.recordedAt,
      nowIso,
      expiresAt
    );

    acceptedUids.push(pt.pointUid);
    lastPt = {
      latitude: pt.latitude,
      longitude: pt.longitude,
      recorded_at: pt.recordedAt,
    };
  }

  db.prepare("UPDATE users SET last_seen_at = ? WHERE id = ?").run(
    nowIso,
    auth.session.userId
  );

  return NextResponse.json({
    ok: true,
    acceptedUids,
    skippedCount,
  });
}
