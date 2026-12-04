import { NextResponse } from "next/server";
import { z } from "zod";
import { getClientIp, requireRole } from "@/lib/auth";
import { getDb, writeAuditLog } from "@/lib/db";

export async function GET() {
  const auth = await requireRole(["SURVEYOR", "SUPERVISOR", "ADMIN"]);
  if ("error" in auth) return auth.error;

  const db = getDb();
  const userId = auth.session.userId;

  const user = db
    .prepare(
      `SELECT id, employee_code, full_name, role, work_status, last_seen_at
       FROM users WHERE id = ?`
    )
    .get(userId) as {
    id: string;
    employee_code: string;
    full_name: string;
    role: string;
    work_status: string;
    last_seen_at: string | null;
  };

  // Only fetch THIS surveyor's assigned areas & daily tasks (never other surveyors)
  const assignments = db
    .prepare(
      `SELECT
        sa.id as assignment_id,
        sa.assigned_date,
        sa.target_surveys,
        sa.status as assignment_status,
        c.id as campaign_id,
        c.code as campaign_code,
        c.title_en as campaign_title_en,
        c.title_pa as campaign_title_pa,
        c.title_hi as campaign_title_hi,
        c.questionnaire_json as campaign_questionnaire_json,
        ar.id as area_id,
        ar.code as area_code,
        ar.name_en as area_name_en,
        ar.name_pa as area_name_pa,
        ar.name_hi as area_name_hi,
        ar.village_or_ward,
        ar.area_type,
        ar.boundary_geojson,
        ar.center_lat,
        ar.center_lng,
        ac.id as constituency_id,
        ac.name_en as constituency_name_en,
        ac.name_pa as constituency_name_pa,
        ac.name_hi as constituency_name_hi,
        d.id as district_id,
        d.name_en as district_name_en,
        d.name_pa as district_name_pa,
        d.name_hi as district_name_hi,
        (SELECT COUNT(*) FROM surveys s WHERE s.surveyor_id = sa.surveyor_id AND s.survey_area_id = sa.survey_area_id) as completed_count
      FROM surveyor_assignments sa
      JOIN campaigns c ON c.id = sa.campaign_id
      JOIN survey_areas ar ON ar.id = sa.survey_area_id
      JOIN constituencies ac ON ac.id = ar.constituency_id
      JOIN districts d ON d.id = ac.district_id
      WHERE sa.surveyor_id = ?
      ORDER BY sa.assigned_date DESC`
    )
    .all(userId);

  const ownSurveys = db
    .prepare(
      `SELECT
        s.survey_uid,
        s.village_or_ward,
        s.age_range,
        s.gender,
        s.voting_likelihood,
        s.verification_status,
        s.collected_at,
        s.synced_at,
        ar.name_en as area_name_en
      FROM surveys s
      JOIN survey_areas ar ON ar.id = s.survey_area_id
      WHERE s.surveyor_id = ?
      ORDER BY s.collected_at DESC
      LIMIT 30`
    )
    .all(userId);

  return NextResponse.json({
    surveyor: user,
    assignments: assignments.map((a: Record<string, unknown>) => ({
      ...a,
      boundary: JSON.parse(String(a.boundary_geojson)),
      questionnaire: JSON.parse(String(a.campaign_questionnaire_json || "{}")),
    })),
    recentOwnSurveys: ownSurveys,
  });
}

const TaskStatusSchema = z.object({
  assignmentId: z.string().min(1),
  status: z.enum(["IN_PROGRESS", "COMPLETED"]),
});

export async function PATCH(req: Request) {
  const auth = await requireRole(["SURVEYOR", "SUPERVISOR", "ADMIN"]);
  if ("error" in auth) return auth.error;

  const ip = await getClientIp();
  const body = await req.json().catch(() => null);
  const parsed = TaskStatusSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid task status payload" }, { status: 400 });
  }

  const db = getDb();
  const res = db
    .prepare(
      "UPDATE surveyor_assignments SET status = ? WHERE id = ? AND surveyor_id = ?"
    )
    .run(parsed.data.status, parsed.data.assignmentId, auth.session.userId);

  if (res.changes === 0) {
    return NextResponse.json({ error: "Assigned task not found" }, { status: 404 });
  }

  writeAuditLog({
    actorId: auth.session.userId,
    actorRole: auth.session.role,
    action: "TASK_STATUS_UPDATED",
    targetType: "surveyor_assignment",
    targetId: parsed.data.assignmentId,
    details: { status: parsed.data.status },
    ipAddress: ip,
  });

  return NextResponse.json({ ok: true });
}
