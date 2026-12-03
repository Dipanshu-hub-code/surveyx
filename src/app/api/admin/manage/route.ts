import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getClientIp, requireRole } from "@/lib/auth";
import { hashPassword, validatePasswordStrength } from "@/lib/crypto";
import { getDb, writeAuditLog } from "@/lib/db";

export async function GET() {
  const auth = await requireRole(["ADMIN", "SUPERVISOR"]);
  if ("error" in auth) return auth.error;

  const db = getDb();
  const campaigns = db.prepare("SELECT * FROM campaigns ORDER BY created_at DESC").all();
  const districts = db.prepare("SELECT * FROM districts ORDER BY name_en").all();
  const constituencies = db
    .prepare(
      `SELECT ac.*, d.name_en as district_name
       FROM constituencies ac JOIN districts d ON d.id = ac.district_id
       ORDER BY ac.ac_number`
    )
    .all();
  const areas = db
    .prepare(
      `SELECT ar.*, ac.name_en as constituency_name, d.name_en as district_name
       FROM survey_areas ar
       JOIN constituencies ac ON ac.id = ar.constituency_id
       JOIN districts d ON d.id = ac.district_id
       ORDER BY ar.code`
    )
    .all();
  const users = db
    .prepare(
      `SELECT id, employee_code, email, full_name, role, preferred_lang, is_active, work_status, last_seen_at, created_at
       FROM users ORDER BY role, full_name`
    )
    .all();
  const assignments = db
    .prepare(
      `SELECT sa.*, u.full_name as surveyor_name, ar.name_en as area_name, c.title_en as campaign_title
       FROM surveyor_assignments sa
       JOIN users u ON u.id = sa.surveyor_id
       JOIN survey_areas ar ON ar.id = sa.survey_area_id
       JOIN campaigns c ON c.id = sa.campaign_id
       ORDER BY sa.assigned_date DESC`
    )
    .all();

  return NextResponse.json({
    campaigns,
    districts,
    constituencies,
    areas,
    users,
    assignments,
  });
}

const CreateCampaignSchema = z.object({
  type: z.literal("campaign"),
  code: z.string().min(3).max(40),
  titleEn: z.string().min(3).max(200),
  titlePa: z.string().min(1).max(200).optional(),
  titleHi: z.string().min(1).max(200).optional(),
  description: z.string().min(5).max(500),
  electionType: z.enum(["VIDHAN_SABHA", "LOK_SABHA", "LOCAL_BODY", "CIVIC_RESEARCH"]).optional(),
  startDate: z.string().min(8),
  endDate: z.string().min(8),
});

const CreateUserSchema = z.object({
  type: z.literal("user"),
  employeeCode: z.string().min(3).max(32),
  email: z.string().email(),
  fullName: z.string().min(2).max(150),
  role: z.enum(["ADMIN", "SUPERVISOR", "SURVEYOR"]),
  password: z.string().min(10),
});

const CreateAssignmentSchema = z.object({
  type: z.literal("assignment"),
  surveyorId: z.string().min(1),
  campaignId: z.string().min(1),
  surveyAreaId: z.string().min(1),
  targetSurveys: z.number().int().min(1).max(500),
});

const CreateConstituencySchema = z.object({
  type: z.literal("constituency"),
  districtId: z.string().min(1),
  acNumber: z.number().int().min(1).max(500),
  nameEn: z.string().min(2).max(150),
  namePa: z.string().max(150).optional(),
  nameHi: z.string().max(150).optional(),
});

const CreateAreaSchema = z.object({
  type: z.literal("area"),
  constituencyId: z.string().min(1),
  code: z.string().min(3).max(32),
  nameEn: z.string().min(3).max(150),
  villageOrWard: z.string().min(2).max(150),
  areaType: z.enum(["URBAN_WARD", "RURAL_VILLAGE"]),
  centerLat: z.number().min(29).max(33),
  centerLng: z.number().min(73).max(77.5),
  radiusKm: z.number().min(0.3).max(15).optional(),
  campaignId: z.string().optional(),
  surveyorId: z.string().optional(),
  targetSurveys: z.number().int().min(1).max(500).optional(),
});

export async function POST(req: Request) {
  const auth = await requireRole(["ADMIN"]);
  if ("error" in auth) return auth.error;

  const ip = await getClientIp();
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const db = getDb();
  const recordType = (body as { type?: string }).type;

  if (recordType === "campaign") {
    const parsed = CreateCampaignSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid campaign fields" }, { status: 400 });
    }
    const id = `camp-${crypto.randomUUID().slice(0, 8)}`;
    db.prepare(
      `INSERT INTO campaigns (id, code, title_en, title_pa, title_hi, description, election_type, status, start_date, end_date, questionnaire_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?, ?)`
    ).run(
      id,
      parsed.data.code,
      parsed.data.titleEn,
      parsed.data.titlePa || parsed.data.titleEn,
      parsed.data.titleHi || parsed.data.titleEn,
      parsed.data.description,
      parsed.data.electionType || "VIDHAN_SABHA",
      parsed.data.startDate,
      parsed.data.endDate,
      JSON.stringify({ version: "2026.1" })
    );
    writeAuditLog({
      actorId: auth.session.userId,
      actorRole: auth.session.role,
      action: "CAMPAIGN_CREATED",
      targetType: "campaign",
      targetId: id,
      details: { code: parsed.data.code },
      ipAddress: ip,
    });
    return NextResponse.json({ ok: true, id }, { status: 201 });
  }

  if (recordType === "user") {
    const parsed = CreateUserSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid user fields" }, { status: 400 });
    }
    const pwErr = validatePasswordStrength(parsed.data.password);
    if (pwErr) {
      return NextResponse.json({ error: pwErr }, { status: 400 });
    }
    const id = `usr-${crypto.randomUUID().slice(0, 8)}`;
    db.prepare(
      `INSERT INTO users (id, employee_code, email, password_hash, full_name, role, preferred_lang, is_active, work_status)
       VALUES (?, ?, ?, ?, ?, ?, 'en', 1, 'OFF_DUTY')`
    ).run(
      id,
      parsed.data.employeeCode,
      parsed.data.email,
      hashPassword(parsed.data.password),
      parsed.data.fullName,
      parsed.data.role
    );
    writeAuditLog({
      actorId: auth.session.userId,
      actorRole: auth.session.role,
      action: "USER_CREATED",
      targetType: "user",
      targetId: id,
      details: { role: parsed.data.role, employeeCode: parsed.data.employeeCode },
      ipAddress: ip,
    });
    return NextResponse.json({ ok: true, id }, { status: 201 });
  }

  if (recordType === "assignment") {
    const parsed = CreateAssignmentSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid assignment fields" }, { status: 400 });
    }
    const id = `asgn-${crypto.randomUUID().slice(0, 8)}`;
    const today = new Date().toISOString().slice(0, 10);
    db.prepare(
      `INSERT INTO surveyor_assignments (id, surveyor_id, campaign_id, survey_area_id, assigned_date, target_surveys, status)
       VALUES (?, ?, ?, ?, ?, ?, 'ASSIGNED')`
    ).run(
      id,
      parsed.data.surveyorId,
      parsed.data.campaignId,
      parsed.data.surveyAreaId,
      today,
      parsed.data.targetSurveys
    );
    writeAuditLog({
      actorId: auth.session.userId,
      actorRole: auth.session.role,
      action: "ASSIGNMENT_CREATED",
      targetType: "surveyor_assignment",
      targetId: id,
      details: parsed.data,
      ipAddress: ip,
    });
    return NextResponse.json({ ok: true, id }, { status: 201 });
  }

  if (recordType === "constituency") {
    const parsed = CreateConstituencySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid constituency fields" }, { status: 400 });
    }
    const id = `ac-${crypto.randomUUID().slice(0, 8)}`;
    try {
      db.prepare(
        `INSERT INTO constituencies (id, district_id, ac_number, name_en, name_pa, name_hi)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        parsed.data.districtId,
        parsed.data.acNumber,
        parsed.data.nameEn,
        parsed.data.namePa || parsed.data.nameEn,
        parsed.data.nameHi || parsed.data.nameEn
      );
    } catch {
      return NextResponse.json(
        { error: "AC number already exists or invalid district" },
        { status: 409 }
      );
    }
    writeAuditLog({
      actorId: auth.session.userId,
      actorRole: auth.session.role,
      action: "CONSTITUENCY_CREATED",
      targetType: "constituency",
      targetId: id,
      details: { acNumber: parsed.data.acNumber, nameEn: parsed.data.nameEn },
      ipAddress: ip,
    });
    return NextResponse.json({ ok: true, id }, { status: 201 });
  }

  if (recordType === "area") {
    const parsed = CreateAreaSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid area fields (must be inside Punjab bounds)" }, { status: 400 });
    }
    const id = `area-${crypto.randomUUID().slice(0, 8)}`;
    const { centerLat: lat, centerLng: lng } = parsed.data;
    const radiusKm = parsed.data.radiusKm ?? 1.5;
    const dLat = radiusKm / 110.574;
    const dLng = radiusKm / (111.32 * Math.cos((lat * Math.PI) / 180));
    const poly = {
      type: "Polygon",
      coordinates: [
        [
          [lng - dLng, lat - dLat],
          [lng + dLng, lat - dLat],
          [lng + dLng, lat + dLat],
          [lng - dLng, lat + dLat],
          [lng - dLng, lat - dLat],
        ],
      ],
    };
    db.prepare(
      `INSERT INTO survey_areas (id, constituency_id, code, name_en, name_pa, name_hi, village_or_ward, area_type, boundary_geojson, center_lat, center_lng)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      parsed.data.constituencyId,
      parsed.data.code,
      parsed.data.nameEn,
      parsed.data.nameEn,
      parsed.data.nameEn,
      parsed.data.villageOrWard,
      parsed.data.areaType,
      JSON.stringify(poly),
      lat,
      lng
    );
    writeAuditLog({
      actorId: auth.session.userId,
      actorRole: auth.session.role,
      action: "SURVEY_AREA_CREATED",
      targetType: "survey_area",
      targetId: id,
      details: { code: parsed.data.code, centerLat: lat, centerLng: lng, radiusKm },
      ipAddress: ip,
    });

    if (parsed.data.campaignId && parsed.data.surveyorId) {
      const asgnId = `asgn-${crypto.randomUUID().slice(0, 8)}`;
      const today = new Date().toISOString().slice(0, 10);
      db.prepare(
        `INSERT INTO surveyor_assignments (id, surveyor_id, campaign_id, survey_area_id, assigned_date, target_surveys, status)
         VALUES (?, ?, ?, ?, ?, ?, 'ASSIGNED')`
      ).run(
        asgnId,
        parsed.data.surveyorId,
        parsed.data.campaignId,
        id,
        today,
        parsed.data.targetSurveys ?? 25
      );
      writeAuditLog({
        actorId: auth.session.userId,
        actorRole: auth.session.role,
        action: "ASSIGNMENT_CREATED",
        targetType: "surveyor_assignment",
        targetId: asgnId,
        details: {
          surveyorId: parsed.data.surveyorId,
          campaignId: parsed.data.campaignId,
          surveyAreaId: id,
        },
        ipAddress: ip,
      });
    }

    return NextResponse.json({ ok: true, id }, { status: 201 });
  }

  return NextResponse.json({ error: "Unsupported management entity type" }, { status: 400 });
}
