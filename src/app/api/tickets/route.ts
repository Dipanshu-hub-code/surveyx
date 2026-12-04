import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getClientIp, requireRole } from "@/lib/auth";
import { getDb, writeAuditLog } from "@/lib/db";

export async function GET() {
  const auth = await requireRole(["ADMIN", "SUPERVISOR", "SURVEYOR"]);
  if ("error" in auth) return auth.error;

  const db = getDb();
  const isSurveyor = auth.session.role === "SURVEYOR";

  const rows = db
    .prepare(
      `SELECT
        t.*,
        u.full_name as surveyor_name,
        u.employee_code as surveyor_code,
        ar.name_en as area_name,
        ar.code as area_code
      FROM support_tickets t
      JOIN users u ON u.id = t.surveyor_id
      LEFT JOIN survey_areas ar ON ar.id = t.survey_area_id
      ${isSurveyor ? "WHERE t.surveyor_id = ?" : ""}
      ORDER BY t.created_at DESC
      LIMIT 100`
    )
    .all(...(isSurveyor ? [auth.session.userId] : []));

  return NextResponse.json({ tickets: rows });
}

const CreateTicketSchema = z.object({
  category: z.enum(["GPS_SIGNAL", "ZONE_BOUNDARY", "FORM_ISSUE", "DEVICE_SYNC", "OTHER"]),
  subject: z.string().min(3).max(140),
  description: z.string().min(5).max(800),
  surveyAreaId: z.string().optional(),
});

export async function POST(req: Request) {
  const auth = await requireRole(["SURVEYOR", "SUPERVISOR", "ADMIN"]);
  if ("error" in auth) return auth.error;

  const ip = await getClientIp();
  const body = await req.json().catch(() => null);
  const parsed = CreateTicketSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid support ticket fields" }, { status: 400 });
  }

  const db = getDb();
  const id = `tkt-${crypto.randomUUID().slice(0, 8)}`;
  const ticketUid = `TKT-${Math.floor(10000 + Math.random() * 89999)}`;
  const nowIso = new Date().toISOString();

  db.prepare(
    `INSERT INTO support_tickets (
      id, ticket_uid, surveyor_id, survey_area_id, category, subject, description, status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'OPEN', ?, ?)`
  ).run(
    id,
    ticketUid,
    auth.session.userId,
    parsed.data.surveyAreaId || null,
    parsed.data.category,
    parsed.data.subject.trim(),
    parsed.data.description.trim(),
    nowIso,
    nowIso
  );

  writeAuditLog({
    actorId: auth.session.userId,
    actorRole: auth.session.role,
    action: "SUPPORT_TICKET_CREATED",
    targetType: "support_ticket",
    targetId: ticketUid,
    details: { category: parsed.data.category },
    ipAddress: ip,
  });

  return NextResponse.json({ ok: true, id, ticketUid }, { status: 201 });
}

const PatchTicketSchema = z.object({
  id: z.string().min(1),
  status: z.enum(["OPEN", "IN_REVIEW", "RESOLVED"]),
  adminNote: z.string().max(400).optional(),
});

export async function PATCH(req: Request) {
  const auth = await requireRole(["ADMIN", "SUPERVISOR"]);
  if ("error" in auth) return auth.error;

  const ip = await getClientIp();
  const body = await req.json().catch(() => null);
  const parsed = PatchTicketSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid ticket update" }, { status: 400 });
  }

  const db = getDb();
  const existing = db
    .prepare("SELECT id, ticket_uid FROM support_tickets WHERE id = ?")
    .get(parsed.data.id) as { id: string; ticket_uid: string } | undefined;

  if (!existing) {
    return NextResponse.json({ error: "Ticket not found" }, { status: 404 });
  }

  db.prepare(
    "UPDATE support_tickets SET status = ?, admin_note = COALESCE(?, admin_note), updated_at = ? WHERE id = ?"
  ).run(
    parsed.data.status,
    parsed.data.adminNote?.trim() || null,
    new Date().toISOString(),
    parsed.data.id
  );

  writeAuditLog({
    actorId: auth.session.userId,
    actorRole: auth.session.role,
    action: "SUPPORT_TICKET_UPDATED",
    targetType: "support_ticket",
    targetId: existing.ticket_uid,
    details: { status: parsed.data.status },
    ipAddress: ip,
  });

  return NextResponse.json({ ok: true });
}
