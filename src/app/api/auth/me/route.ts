import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getDb } from "@/lib/db";

export async function GET() {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ user: null }, { status: 401 });
  }

  const db = await getDb();
  const user = await db.get<{
    id: string;
    employee_code: string;
    email: string;
    full_name: string;
    role: string;
    preferred_lang: string;
    work_status: string;
    last_seen_at: string | null;
  }>(
    `SELECT id, employee_code, email, full_name, role, preferred_lang, work_status, last_seen_at
     FROM users WHERE id = ?`,
    session.userId
  );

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
