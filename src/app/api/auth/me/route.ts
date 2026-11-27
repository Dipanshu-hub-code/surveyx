import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getDb } from "@/lib/db";

export async function GET() {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ user: null }, { status: 401 });
  }

  const db = getDb();
  const user = db
    .prepare(
      `SELECT id, employee_code, email, full_name, role, preferred_lang, work_status, last_seen_at
       FROM users WHERE id = ?`
    )
    .get(session.userId) as
    | {
        id: string;
        employee_code: string;
        email: string;
        full_name: string;
        role: string;
        preferred_lang: string;
        work_status: string;
        last_seen_at: string | null;
      }
    | undefined;

  if (!user) {
    return NextResponse.json({ user: null }, { status: 401 });
  }

  return NextResponse.json({
    user: {
      id: user.id,
      employeeCode: user.employee_code,
      email: user.email,
      fullName: user.full_name,
      role: user.role,
      preferredLang: user.preferred_lang,
      workStatus: user.work_status,
      lastSeenAt: user.last_seen_at,
    },
  });
}
