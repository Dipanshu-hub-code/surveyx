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

const QuestionPatchSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("ADD_QUESTION"),
    campaignId: z.string().min(1),
    labelEn: z.string().min(3).max(250),
    type: z.enum(["SINGLE_CHOICE", "YES_NO", "TEXT"]),
    options: z.array(z.string().min(1).max(80)).optional(),
    required: z.boolean().default(false),
  }),
  z.object({
    action: z.literal("DELETE_QUESTION"),
    campaignId: z.string().min(1),
    questionId: z.string().min(1),
  }),
  z.object({
    action: z.literal("UPDATE_ASSIGNMENT_STATUS"),
    assignmentId: z.string().min(1),
    status: z.enum(["ASSIGNED", "IN_PROGRESS", "COMPLETED"]),
  }),
]);

export async function PATCH(req: Request) {
  const auth = await requireRole(["ADMIN"]);
  if ("error" in auth) return auth.error;

  const ip = await getClientIp();
  const body = await req.json().catch(() => null);
  const parsed = QuestionPatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid management update payload" }, { status: 400 });
  }

  const db = getDb();

  if (parsed.data.action === "UPDATE_ASSIGNMENT_STATUS") {
    const res = db
      .prepare("UPDATE surveyor_assignments SET status = ? WHERE id = ?")
      .run(parsed.data.status, parsed.data.assignmentId);
    if (res.changes === 0) {
      return NextResponse.json({ error: "Assignment not found" }, { status: 404 });
    }
    writeAuditLog({
      actorId: auth.session.userId,
      actorRole: auth.session.role,
      action: "ASSIGNMENT_STATUS_UPDATED",
      targetType: "surveyor_assignment",
      targetId: parsed.data.assignmentId,
      details: { status: parsed.data.status },
      ipAddress: ip,
    });
    return NextResponse.json({ ok: true });
  }

  const camp = db
    .prepare("SELECT id, questionnaire_json FROM campaigns WHERE id = ?")
    .get(parsed.data.campaignId) as { id: string; questionnaire_json: string } | undefined;

  if (!camp) {
    return NextResponse.json({ error: "Campaign not found" }, { status: 404 });
  }

  const qObj = JSON.parse(camp.questionnaire_json || "{}") as {
    version?: string;
    questions?: unknown[];
    customQuestions?: Array<{
      id: string;
      labelEn: string;
      type: "SINGLE_CHOICE" | "YES_NO" | "TEXT";
      options?: string[];
      required: boolean;
    }>;
  };
  const customQuestions = Array.isArray(qObj.customQuestions) ? [...qObj.customQuestions] : [];

  if (parsed.data.action === "ADD_QUESTION") {
    const qId = `cq-${crypto.randomUUID().slice(0, 8)}`;
    const newQ = {
      id: qId,
      labelEn: parsed.data.labelEn.trim(),
      type: parsed.data.type,
      options:
        parsed.data.type === "SINGLE_CHOICE"
          ? (parsed.data.options || []).filter(Boolean)
          : parsed.data.type === "YES_NO"
            ? ["Yes", "No", "No Opinion"]
            : undefined,
      required: parsed.data.required,
    };
    customQuestions.push(newQ);
    qObj.customQuestions = customQuestions;

    db.prepare("UPDATE campaigns SET questionnaire_json = ? WHERE id = ?").run(
      JSON.stringify(qObj),
      camp.id
    );

    writeAuditLog({
      actorId: auth.session.userId,
      actorRole: auth.session.role,
      action: "CAMPAIGN_QUESTION_ADDED",
      targetType: "campaign",
      targetId: camp.id,
      details: { questionId: qId, labelEn: newQ.labelEn, type: newQ.type },
      ipAddress: ip,
    });

    return NextResponse.json({ ok: true, question: newQ, customQuestions });
  }

  const { questionId } = parsed.data;
  const beforeLen = customQuestions.length;
  qObj.customQuestions = customQuestions.filter((q) => q.id !== questionId);
  if (qObj.customQuestions.length === beforeLen) {
    return NextResponse.json({ error: "Question not found" }, { status: 404 });
  }

  db.prepare("UPDATE campaigns SET questionnaire_json = ? WHERE id = ?").run(
    JSON.stringify(qObj),
    camp.id
  );

  writeAuditLog({
    actorId: auth.session.userId,
    actorRole: auth.session.role,
    action: "CAMPAIGN_QUESTION_DELETED",
    targetType: "campaign",
    targetId: camp.id,
    details: { questionId },
    ipAddress: ip,
  });

  return NextResponse.json({ ok: true, customQuestions: qObj.customQuestions });
}
