import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getClientIp, requireRole } from "@/lib/auth";
import { getDb, writeAuditLog } from "@/lib/db";
import { distanceToPolygonMeters, GeoPolygon, isPointInPolygon } from "@/lib/geo";
import { checkRateLimit } from "@/lib/rate-limit";

const LocationSchema = z.object({
  action: z.enum(["START_FIELDWORK", "STOP_FIELDWORK", "PING"]),
  consentConfirmed: z.boolean(),
  surveyAreaId: z.string().optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  accuracyMeters: z.number().min(0).max(10000).optional(),
});

export async function POST(req: Request) {
  const auth = await requireRole(["SURVEYOR", "SUPERVISOR", "ADMIN"]);
  if ("error" in auth) return auth.error;

  const ip = await getClientIp();
  const rl = checkRateLimit(`loc:${auth.session.userId}`, 60, 60_000);
  if (!rl.allowed) {
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

  const body = await req.json().catch(() => null);
  const parsed = LocationSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid location payload" }, { status: 400 });
  }

  const data = parsed.data;
  const db = await getDb();
  const nowIso = new Date().toISOString();

  if (data.action === "STOP_FIELDWORK") {
    await db.run(
      "UPDATE users SET work_status = 'OFF_DUTY', last_seen_at = ? WHERE id = ?",
      nowIso,
      auth.session.userId
    );

    writeAuditLog({
      actorId: auth.session.userId,
      actorRole: auth.session.role,
      action: "FIELDWORK_STOPPED",
      targetType: "user",
      targetId: auth.session.userId,
      details: { trackingPaused: true },
      ipAddress: ip,
    });

    return NextResponse.json({
      workStatus: "OFF_DUTY",
      fieldworkActive: false,
      message: "Fieldwork stopped. Location tracking is paused.",
    });
  }

  if (!data.consentConfirmed) {
    return NextResponse.json(
      { error: "Explicit fieldwork location consent is required before sharing GPS." },
      { status: 400 }
    );
  }

  if (data.latitude === undefined || data.longitude === undefined) {
    return NextResponse.json(
      { error: "Latitude and longitude are required when fieldwork is active." },
      { status: 400 }
    );
  }

  let insideZone = true;
  let distanceMeters = 0;

  if (data.surveyAreaId) {
    const area = await db.get<{ boundary_geojson: string }>(
      "SELECT boundary_geojson FROM survey_areas WHERE id = ?",
      data.surveyAreaId
    );
    if (area) {
      const poly = JSON.parse(area.boundary_geojson) as GeoPolygon;
      const pt = { lat: data.latitude, lng: data.longitude };
      insideZone = isPointInPolygon(pt, poly);
      distanceMeters = insideZone ? 0 : distanceToPolygonMeters(pt, poly);
    }
  }

  const policy = await db.get<{ gps_retention_days: number }>(
    "SELECT gps_retention_days FROM retention_policies WHERE id = 1"
  );
  const retentionDays = policy?.gps_retention_days ?? 30;
  const expiresAt = new Date(Date.now() + retentionDays * 86400_000).toISOString();

  await db.run(
    `INSERT INTO surveyor_locations (
      id, surveyor_id, survey_area_id, latitude, longitude, accuracy_meters,
      inside_assigned_zone, distance_to_zone_meters, fieldwork_active, recorded_at, expires_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
    crypto.randomUUID(),
    auth.session.userId,
    data.surveyAreaId || null,
    data.latitude,
    data.longitude,
    data.accuracyMeters ?? 15,
    insideZone ? 1 : 0,
    distanceMeters,
    nowIso,
    expiresAt
  );

  await db.run(
    "UPDATE users SET work_status = 'ACTIVE', last_seen_at = ? WHERE id = ?",
    nowIso,
    auth.session.userId
  );

  writeAuditLog({
    actorId: auth.session.userId,
    actorRole: auth.session.role,
    action: data.action === "START_FIELDWORK" ? "FIELDWORK_STARTED" : "LOCATION_PING",
    targetType: "survey_area",
    targetId: data.surveyAreaId || auth.session.userId,
    details: { insideZone, distanceMeters },
    ipAddress: ip,
  });

  return NextResponse.json({
    workStatus: "ACTIVE",
    fieldworkActive: true,
    insideZone,
    distanceToZoneMeters: distanceMeters,
    recordedAt: nowIso,
  });
}
