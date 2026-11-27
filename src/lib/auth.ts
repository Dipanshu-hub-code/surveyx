import { cookies, headers } from "next/headers";
import { NextResponse } from "next/server";
import { SessionPayload, verifySessionToken } from "./crypto";
import { getDb } from "./db";

export const SESSION_COOKIE_NAME = "pb_survey_session";

export async function getSession(): Promise<SessionPayload | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const session = verifySessionToken(token);
  if (!session) return null;

  // Verify user is still active in DB
  const db = getDb();
  const user = db
    .prepare("SELECT id, is_active, role FROM users WHERE id = ?")
    .get(session.userId) as { id: string; is_active: number; role: string } | undefined;

  if (!user || user.is_active !== 1) return null;
  return session;
}

export async function requireRole(
  allowedRoles: Array<"ADMIN" | "SUPERVISOR" | "SURVEYOR">
): Promise<{ session: SessionPayload } | { error: NextResponse }> {
  const session = await getSession();
  if (!session) {
    return {
      error: NextResponse.json({ error: "Authentication required" }, { status: 401 }),
    };
  }
  if (!allowedRoles.includes(session.role)) {
    return {
      error: NextResponse.json({ error: "Forbidden: insufficient role permissions" }, { status: 403 }),
    };
  }
  return { session };
}

export async function getClientIp(): Promise<string> {
  const hdrs = await headers();
  const fwd = hdrs.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return hdrs.get("x-real-ip") || "127.0.0.1";
}
