import { NextResponse } from "next/server";
import { z } from "zod";
import { getClientIp, requireRole } from "@/lib/auth";
import { getDb, writeAuditLog } from "@/lib/db";

const PatchSchema = z.object({
  action: z.enum(["VERIFY", "FLAG", "ANONYMIZE"]),
  reason: z.string().max(250).optional(),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole(["ADMIN"]);
  if ("error" in auth) return auth.error;

  const { id } = await context.params;
  const ip = await getClientIp();
  const body = await req.json().catch(() => null);
  const parsed = PatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  }

  const db = getDb();
  const existing = db
    .prepare("SELECT id, survey_uid FROM surveys WHERE id = ?")
    .get(id) as { id: string; survey_uid: string } | undefined;

  if (!existing) {
    return NextResponse.json({ error: "Survey not found" }, { status: 404 });
  }

  if (parsed.data.action === "VERIFY") {
    db.prepare(
      "UPDATE surveys SET verification_status = 'VERIFIED' WHERE id = ?"
    ).run(id);
  } else if (parsed.data.action === "FLAG") {
    db.prepare(
      "UPDATE surveys SET verification_status = 'SUSPICIOUS_PATTERN' WHERE id = ?"
    ).run(id);
  } else if (parsed.data.action === "ANONYMIZE") {
    db.prepare(
      `UPDATE surveys
       SET gps_lat_encrypted = NULL,
           gps_lng_encrypted = NULL,
           feedback_encrypted = NULL,
           is_anonymized = 1
       WHERE id = ?`
    ).run(id);
  }

  writeAuditLog({
    actorId: auth.session.userId,
    actorRole: auth.session.role,
    action: `SURVEY_${parsed.data.action}`,
    targetType: "survey",
    targetId: existing.survey_uid,
    details: { reason: parsed.data.reason || "Admin review" },
    ipAddress: ip,
  });

  return NextResponse.json({ ok: true });
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole(["ADMIN"]);
  if ("error" in auth) return auth.error;

  const { id } = await context.params;
  const ip = await getClientIp();
  const db = getDb();

  const existing = db
    .prepare("SELECT id, survey_uid FROM surveys WHERE id = ?")
    .get(id) as { id: string; survey_uid: string } | undefined;

  if (!existing) {
    return NextResponse.json({ error: "Survey not found" }, { status: 404 });
  }

  db.prepare("DELETE FROM surveys WHERE id = ?").run(id);

  writeAuditLog({
    actorId: auth.session.userId,
    actorRole: auth.session.role,
    action: "SURVEY_DELETED",
    targetType: "survey",
    targetId: existing.survey_uid,
    ipAddress: ip,
  });

  return NextResponse.json({ ok: true });
}
