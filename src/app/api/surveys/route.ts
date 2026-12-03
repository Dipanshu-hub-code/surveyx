import { NextResponse } from "next/server";
import { getClientIp, requireRole } from "@/lib/auth";
import { decryptText } from "@/lib/crypto";
import { getDb, writeAuditLog } from "@/lib/db";
import { checkRateLimit } from "@/lib/rate-limit";
import { insertVerifiedSurvey, SurveyCreateSchema } from "@/lib/survey-service";

export async function GET(req: Request) {
  const auth = await requireRole(["ADMIN", "SUPERVISOR", "SURVEYOR"]);
  if ("error" in auth) return auth.error;

  const url = new URL(req.url);
  const districtId = url.searchParams.get("districtId");
  const constituencyId = url.searchParams.get("constituencyId");
  const verificationStatus = url.searchParams.get("verificationStatus");
  const campaignId = url.searchParams.get("campaignId");

  const db = getDb();
  const where: string[] = [];
  const args: string[] = [];

  if (auth.session.role === "SURVEYOR") {
    where.push("s.surveyor_id = ?");
    args.push(auth.session.userId);
  }
  if (districtId) {
    where.push("s.district_id = ?");
    args.push(districtId);
  }
  if (constituencyId) {
    where.push("s.constituency_id = ?");
    args.push(constituencyId);
  }
  if (verificationStatus) {
    where.push("s.verification_status = ?");
    args.push(verificationStatus);
  }
  if (campaignId) {
    where.push("s.campaign_id = ?");
    args.push(campaignId);
  }

  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";

  const rows = db
    .prepare(
      `SELECT
        s.*,
        u.full_name as surveyor_name,
        u.employee_code as surveyor_code,
        d.name_en as district_name,
        ac.name_en as constituency_name,
        ar.name_en as area_name,
        ar.code as area_code
      FROM surveys s
      JOIN users u ON u.id = s.surveyor_id
      JOIN districts d ON d.id = s.district_id
      JOIN constituencies ac ON ac.id = s.constituency_id
      JOIN survey_areas ar ON ar.id = s.survey_area_id
      ${whereSql}
      ORDER BY s.collected_at DESC
      LIMIT 500`
    )
    .all(...args) as Array<Record<string, unknown>>;

  const isAdmin = auth.session.role === "ADMIN";

  const records = rows.map((r) => {
    const latRaw = r.gps_lat_encrypted ? decryptText(String(r.gps_lat_encrypted)) : null;
    const lngRaw = r.gps_lng_encrypted ? decryptText(String(r.gps_lng_encrypted)) : null;

    // Restrict precise GPS to ADMIN only
    const lat = latRaw !== null ? (isAdmin ? Number(latRaw) : Number(Number(latRaw).toFixed(2))) : null;
    const lng = lngRaw !== null ? (isAdmin ? Number(lngRaw) : Number(Number(lngRaw).toFixed(2))) : null;

    return {
      id: r.id,
      surveyUid: r.survey_uid,
      campaignId: r.campaign_id,
      surveyorId: r.surveyor_id,
      surveyorName: r.surveyor_name,
      surveyorCode: r.surveyor_code,
      districtId: r.district_id,
      districtName: r.district_name,
      constituencyId: r.constituency_id,
      constituencyName: r.constituency_name,
      surveyAreaId: r.survey_area_id,
      areaName: r.area_name,
      areaCode: r.area_code,
      villageOrWard: r.village_or_ward,
      ageRange: r.age_range,
      gender: r.gender,
      occupation: r.occupation,
      educationLevel: r.education_level,
      householdBand: r.household_band,
      votingLikelihood: r.voting_likelihood,
      preferredParty: r.preferred_party,
      previousParty: r.previous_party,
      localIssues: JSON.parse(String(r.local_issues_json || "[]")),
      feedback: r.feedback_encrypted ? decryptText(String(r.feedback_encrypted)) : "",
      customAnswers: JSON.parse(String(r.custom_answers_json || "{}")),
      gpsLat: lat,
      gpsLng: lng,
      gpsAccuracyMeters: r.gps_accuracy_meters,
      distanceToZoneMeters: r.distance_to_zone_meters,
      verificationStatus: r.verification_status,
      verificationFlags: JSON.parse(String(r.verification_flags_json || "[]")),
      isAnonymized: r.is_anonymized === 1,
      collectedAt: r.collected_at,
      syncedAt: r.synced_at,
    };
  });

  return NextResponse.json({ records });
}

export async function POST(req: Request) {
  const auth = await requireRole(["SURVEYOR", "SUPERVISOR", "ADMIN"]);
  if ("error" in auth) return auth.error;

  const ip = await getClientIp();
  const rl = checkRateLimit(`survey:${auth.session.userId}`, 40, 60_000);
  if (!rl.allowed) {
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

  const body = await req.json().catch(() => null);
  const parsed = SurveyCreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  try {
    const result = insertVerifiedSurvey({
      input: parsed.data,
      surveyorId: auth.session.userId,
    });

    if (result.status === "duplicate") {
      return NextResponse.json(
        { ok: true, duplicate: true, surveyUid: result.surveyUid },
        { status: 200 }
      );
    }

    writeAuditLog({
      actorId: auth.session.userId,
      actorRole: auth.session.role,
      action: "SURVEY_SUBMITTED",
      targetType: "survey",
      targetId: result.surveyUid,
      details: {
        verificationStatus: result.verificationStatus,
        distanceToZoneMeters: result.distanceToZoneMeters,
        flags: result.flags,
      },
      ipAddress: ip,
    });

    return NextResponse.json({ ok: true, ...result }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save survey" },
      { status: 400 }
    );
  }
}
