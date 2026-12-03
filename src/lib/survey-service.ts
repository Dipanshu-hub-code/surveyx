import crypto from "node:crypto";
import { z } from "zod";
import { decryptText, encryptText } from "./crypto";
import { getDb } from "./db";
import { evaluateSurveyVerification, GeoPolygon } from "./geo";

export const SurveyCreateSchema = z.object({
  surveyUid: z.string().min(4).max(64).optional(),
  campaignId: z.string().min(1),
  surveyAreaId: z.string().min(1),
  villageOrWard: z.string().min(1).max(150),
  ageRange: z.enum(["18-25", "26-35", "36-45", "46-60", "60+"]),
  gender: z.enum(["Female", "Male", "Non-binary / Other", "Prefer not to say"]),
  occupation: z.string().min(1).max(80),
  educationLevel: z.string().max(80).optional(),
  householdBand: z.string().max(40).optional(),
  votingLikelihood: z.string().min(1).max(60),
  preferredParty: z.string().min(1).max(100),
  previousParty: z.string().max(100).optional(),
  localIssues: z.array(z.string().max(60)).min(1).max(10),
  feedback: z.string().max(1000).optional(),
  customAnswers: z.record(z.string().max(300)).optional(),
  surveyorConsent: z.literal(true),
  respondentConsent: z.literal(true),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  accuracyMeters: z.number().min(0).max(10000),
  collectedAt: z.string().optional(),
});

export function insertVerifiedSurvey(params: {
  input: z.infer<typeof SurveyCreateSchema>;
  surveyorId: string;
}) {
  const db = getDb();
  const { input, surveyorId } = params;

  const surveyUid =
    input.surveyUid || `PB-2026-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;

  const existing = db
    .prepare("SELECT id FROM surveys WHERE survey_uid = ?")
    .get(surveyUid) as { id: string } | undefined;
  if (existing) {
    return { status: "duplicate" as const, surveyUid };
  }

  const area = db
    .prepare(
      `SELECT ar.id, ar.boundary_geojson, ar.constituency_id, ac.district_id
       FROM survey_areas ar
       JOIN constituencies ac ON ac.id = ar.constituency_id
       WHERE ar.id = ?`
    )
    .get(input.surveyAreaId) as
    | {
        id: string;
        boundary_geojson: string;
        constituency_id: string;
        district_id: string;
      }
    | undefined;

  if (!area) {
    throw new Error("Assigned survey area not found");
  }

  const prevRow = db
    .prepare(
      `SELECT gps_lat_encrypted, gps_lng_encrypted, collected_at
       FROM surveys
       WHERE surveyor_id = ? AND gps_lat_encrypted IS NOT NULL
       ORDER BY collected_at DESC LIMIT 1`
    )
    .get(surveyorId) as
    | { gps_lat_encrypted: string; gps_lng_encrypted: string; collected_at: string }
    | undefined;

  const previousSurvey = prevRow
    ? {
        lat: Number(decryptText(prevRow.gps_lat_encrypted)),
        lng: Number(decryptText(prevRow.gps_lng_encrypted)),
        collectedAt: prevRow.collected_at,
      }
    : null;

  const collectedAt = input.collectedAt || new Date().toISOString();
  const polygon = JSON.parse(area.boundary_geojson) as GeoPolygon;
  const ver = evaluateSurveyVerification({
    point: { lat: input.latitude, lng: input.longitude },
    accuracyMeters: input.accuracyMeters,
    polygon,
    previousSurvey,
    collectedAt,
  });

  const policy = db
    .prepare("SELECT gps_retention_days FROM retention_policies WHERE id = 1")
    .get() as { gps_retention_days: number } | undefined;
  const retentionDays = policy?.gps_retention_days ?? 30;
  const gpsExpiresAt = new Date(Date.now() + retentionDays * 86400_000).toISOString();
  const nowIso = new Date().toISOString();

  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO surveys (
      id, survey_uid, campaign_id, surveyor_id, district_id, constituency_id, survey_area_id,
      village_or_ward, age_range, gender, occupation, education_level, household_band,
      voting_likelihood, preferred_party, previous_party, local_issues_json, feedback_encrypted, custom_answers_json,
      surveyor_consent, respondent_consent, consent_timestamp,
      gps_lat_encrypted, gps_lng_encrypted, gps_accuracy_meters, distance_to_zone_meters,
      verification_status, verification_flags_json, is_anonymized, collected_at, synced_at, gps_expires_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`
  ).run(
    id,
    surveyUid,
    input.campaignId,
    surveyorId,
    area.district_id,
    area.constituency_id,
    area.id,
    input.villageOrWard,
    input.ageRange,
    input.gender,
    input.occupation,
    input.educationLevel || null,
    input.householdBand || null,
    input.votingLikelihood,
    input.preferredParty,
    input.previousParty || null,
    JSON.stringify(input.localIssues),
    input.feedback ? encryptText(input.feedback) : null,
    JSON.stringify(input.customAnswers || {}),
    collectedAt,
    encryptText(String(input.latitude)),
    encryptText(String(input.longitude)),
    input.accuracyMeters,
    ver.distanceToZoneMeters,
    ver.status,
    JSON.stringify(ver.flags),
    collectedAt,
    nowIso,
    gpsExpiresAt
  );

  return {
    status: "created" as const,
    id,
    surveyUid,
    verificationStatus: ver.status,
    distanceToZoneMeters: ver.distanceToZoneMeters,
    flags: ver.flags,
  };
}
