import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { decryptText } from "@/lib/crypto";
import { getDb } from "@/lib/db";

export async function GET() {
  const auth = await requireRole(["ADMIN", "SUPERVISOR"]);
  if ("error" in auth) return auth.error;

  const db = getDb();
  const isAdmin = auth.session.role === "ADMIN";

  const surveyors = db
    .prepare(
      `SELECT
        u.id,
        u.employee_code,
        u.full_name,
        u.work_status,
        u.last_seen_at,
        (SELECT COUNT(*) FROM surveys s WHERE s.surveyor_id = u.id) as survey_count,
        (SELECT COUNT(*) FROM surveys s WHERE s.surveyor_id = u.id AND s.verification_status != 'VERIFIED') as flagged_count,
        sl.latitude,
        sl.longitude,
        sl.accuracy_meters,
        sl.inside_assigned_zone,
        sl.distance_to_zone_meters,
        sl.recorded_at as location_recorded_at,
        ar.name_en as assigned_area_name,
        ar.code as assigned_area_code
      FROM users u
      LEFT JOIN surveyor_locations sl ON sl.id = (
        SELECT sl2.id FROM surveyor_locations sl2
        WHERE sl2.surveyor_id = u.id
        ORDER BY sl2.recorded_at DESC LIMIT 1
      )
      LEFT JOIN surveyor_assignments sa ON sa.id = (
        SELECT sa2.id FROM surveyor_assignments sa2
        WHERE sa2.surveyor_id = u.id
        ORDER BY sa2.assigned_date DESC LIMIT 1
      )
      LEFT JOIN survey_areas ar ON ar.id = COALESCE(sl.survey_area_id, sa.survey_area_id)
      WHERE u.role = 'SURVEYOR'
      ORDER BY u.last_seen_at DESC`
    )
    .all() as Array<Record<string, unknown>>;

  const areas = db
    .prepare(
      `SELECT ar.id, ar.code, ar.name_en, ar.center_lat, ar.center_lng, ar.boundary_geojson,
              ac.name_en as constituency_name, d.name_en as district_name
       FROM survey_areas ar
       JOIN constituencies ac ON ac.id = ar.constituency_id
       JOIN districts d ON d.id = ac.district_id`
    )
    .all() as Array<Record<string, unknown>>;

  const surveyPoints = db
    .prepare(
      `SELECT s.id, s.survey_uid, s.verification_status, s.gps_lat_encrypted, s.gps_lng_encrypted,
              s.distance_to_zone_meters, s.collected_at, u.full_name as surveyor_name, ar.name_en as area_name
       FROM surveys s
       JOIN users u ON u.id = s.surveyor_id
       JOIN survey_areas ar ON ar.id = s.survey_area_id
       WHERE s.gps_lat_encrypted IS NOT NULL AND s.is_anonymized = 0
       ORDER BY s.collected_at DESC LIMIT 200`
    )
    .all() as Array<Record<string, unknown>>;

  return NextResponse.json({
    surveyors: surveyors.map((s) => ({
      ...s,
      latitude:
        s.latitude !== null && s.latitude !== undefined
          ? isAdmin
            ? Number(s.latitude)
            : Number(Number(s.latitude).toFixed(2))
          : null,
      longitude:
        s.longitude !== null && s.longitude !== undefined
          ? isAdmin
            ? Number(s.longitude)
            : Number(Number(s.longitude).toFixed(2))
          : null,
    })),
    areas: areas.map((a) => ({
      ...a,
      boundary: JSON.parse(String(a.boundary_geojson)),
    })),
    surveyPoints: surveyPoints.map((p) => {
      const lat = Number(decryptText(String(p.gps_lat_encrypted)));
      const lng = Number(decryptText(String(p.gps_lng_encrypted)));
      return {
        id: p.id,
        surveyUid: p.survey_uid,
        verificationStatus: p.verification_status,
        distanceToZoneMeters: p.distance_to_zone_meters,
        collectedAt: p.collected_at,
        surveyorName: p.surveyor_name,
        areaName: p.area_name,
        lat: isAdmin ? lat : Number(lat.toFixed(2)),
        lng: isAdmin ? lng : Number(lng.toFixed(2)),
      };
    }),
  });
}
