import { NextResponse } from "next/server";
import { getClientIp, getSession, SESSION_COOKIE_NAME } from "@/lib/auth";
import { writeAuditLog } from "@/lib/db";

export async function POST() {
  const session = await getSession();
  const ip = await getClientIp();

  if (session) {
    writeAuditLog({
      actorId: session.userId,
      actorRole: session.role,
      action: "LOGOUT",
      targetType: "user",
      targetId: session.userId,
      ipAddress: ip,
    });
  }

  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return res;
}
