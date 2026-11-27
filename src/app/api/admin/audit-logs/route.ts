import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { getDb } from "@/lib/db";

export async function GET() {
  const auth = await requireRole(["ADMIN"]);
  if ("error" in auth) return auth.error;

  const db = getDb();
  const logs = db
    .prepare(
      `SELECT
        al.id,
        al.actor_id,
        al.actor_role,
        u.full_name as actor_name,
        u.employee_code as actor_code,
        al.action,
        al.target_type,
        al.target_id,
        al.details_json,
        al.ip_address,
        al.created_at
      FROM audit_logs al
      LEFT JOIN users u ON u.id = al.actor_id
      ORDER BY al.id DESC
      LIMIT 200`
    )
    .all() as Array<Record<string, unknown>>;

  return NextResponse.json({
    logs: logs.map((l) => ({
      ...l,
      details: JSON.parse(String(l.details_json || "{}")),
    })),
  });
}
