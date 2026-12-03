import { NextResponse } from "next/server";
import { z } from "zod";
import { getClientIp, requireRole } from "@/lib/auth";
import { getDb, writeAuditLog } from "@/lib/db";

export async function GET() {
  const auth = await requireRole(["ADMIN"]);
  if ("error" in auth) return auth.error;

  const db = getDb();
  const policy = db.prepare("SELECT * FROM retention_policies WHERE id = 1").get();
  const stats = db
    .prepare(
      `SELECT
        COUNT(*) as totalSurveys,
        SUM(CASE WHEN gps_lat_encrypted IS NOT NULL THEN 1 ELSE 0 END) as surveysWithPreciseGps,
        SUM(CASE WHEN is_anonymized = 1 THEN 1 ELSE 0 END) as anonymizedSurveys
       FROM surveys`
    )
    .get();

  return NextResponse.json({ policy, stats });
}

const PolicySchema = z.object({
  gpsRetentionDays: z.number().int().min(1).max(365),
  surveyRetentionDays: z.number().int().min(30).max(1825),
  autoAnonymizeEnabled: z.boolean(),
});

export async function PATCH(req: Request) {
  const auth = await requireRole(["ADMIN"]);
  if ("error" in auth) return auth.error;

  const ip = await getClientIp();
  const body = await req.json().catch(() => null);
  const parsed = PolicySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid retention policy values" }, { status: 400 });
  }

  const db = getDb();
  const nowIso = new Date().toISOString();
  db.prepare(
    `UPDATE retention_policies
     SET gps_retention_days = ?, survey_retention_days = ?, auto_anonymize_enabled = ?, updated_at = ?
     WHERE id = 1`
  ).run(
    parsed.data.gpsRetentionDays,
    parsed.data.surveyRetentionDays,
    parsed.data.autoAnonymizeEnabled ? 1 : 0,
    nowIso
  );

  writeAuditLog({
    actorId: auth.session.userId,
    actorRole: auth.session.role,
    action: "RETENTION_POLICY_UPDATED",
    targetType: "retention_policies",
    targetId: "1",
    details: parsed.data,
    ipAddress: ip,
  });

  return NextResponse.json({ ok: true });
}

export async function POST() {
  const auth = await requireRole(["ADMIN"]);
  if ("error" in auth) return auth.error;

  const ip = await getClientIp();
  const db = getDb();
  const nowIso = new Date().toISOString();

  const gpsRes = db
    .prepare(
      `UPDATE surveys
       SET gps_lat_encrypted = NULL, gps_lng_encrypted = NULL
       WHERE gps_expires_at <= ? AND gps_lat_encrypted IS NOT NULL`
    )
    .run(nowIso);

  const locRes = db
    .prepare("DELETE FROM surveyor_locations WHERE expires_at <= ?")
    .run(nowIso);

  const routeRes = db
    .prepare("DELETE FROM route_points WHERE expires_at <= ?")
    .run(nowIso);

  db.prepare("UPDATE retention_policies SET last_purge_at = ? WHERE id = 1").run(nowIso);

  writeAuditLog({
    actorId: auth.session.userId,
    actorRole: auth.session.role,
    action: "EXPIRED_GPS_PURGED",
    targetType: "retention_policies",
    targetId: "1",
    details: {
      purgedSurveyGps: gpsRes.changes,
      purgedLocationPings: locRes.changes,
      purgedRoutePoints: routeRes.changes,
    },
    ipAddress: ip,
  });

  return NextResponse.json({
    ok: true,
    purgedSurveyGps: gpsRes.changes,
    purgedLocationPings: locRes.changes,
  });
}
