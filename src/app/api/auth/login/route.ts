import { NextResponse } from "next/server";
import { z } from "zod";
import { getClientIp, SESSION_COOKIE_NAME } from "@/lib/auth";
import { signSessionToken, verifyPassword } from "@/lib/crypto";
import { getDb, writeAuditLog } from "@/lib/db";
import { checkRateLimit } from "@/lib/rate-limit";

const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export async function POST(req: Request) {
  const ip = await getClientIp();
  const rl = checkRateLimit(`login:${ip}`, 20, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: `Too many login attempts. Retry in ${rl.retryAfterSeconds}s.` },
      { status: 429 }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = LoginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Valid email and password are required" }, { status: 400 });
  }

  const { email, password } = parsed.data;
  const db = getDb();
  const user = db
    .prepare(
      `SELECT id, employee_code, email, password_hash, full_name, role, preferred_lang, is_active, failed_login_attempts, locked_until
       FROM users WHERE lower(email) = lower(?)`
    )
    .get(email) as
    | {
        id: string;
        employee_code: string;
        email: string;
        password_hash: string;
        full_name: string;
        role: "ADMIN" | "SUPERVISOR" | "SURVEYOR";
        preferred_lang: string;
        is_active: number;
        failed_login_attempts: number;
        locked_until: string | null;
      }
    | undefined;

  if (!user || user.is_active !== 1) {
    writeAuditLog({
      actorId: null,
      actorRole: null,
      action: "LOGIN_FAILED",
      targetType: "user",
      targetId: email,
      details: { reason: "unknown_or_inactive" },
      ipAddress: ip,
    });
    return NextResponse.json({ error: "Invalid credentials" }, { status: 401 });
  }

  if (user.locked_until && new Date(user.locked_until).getTime() > Date.now()) {
    return NextResponse.json(
      { error: "Account temporarily locked due to repeated failed attempts." },
      { status: 423 }
    );
  }

  if (!verifyPassword(password, user.password_hash)) {
    const attempts = user.failed_login_attempts + 1;
    const lockedUntil =
      attempts >= 5 ? new Date(Date.now() + 15 * 60_000).toISOString() : null;
    db.prepare(
      "UPDATE users SET failed_login_attempts = ?, locked_until = ? WHERE id = ?"
    ).run(attempts, lockedUntil, user.id);

    writeAuditLog({
      actorId: user.id,
      actorRole: user.role,
      action: "LOGIN_FAILED",
      targetType: "user",
      targetId: user.id,
      details: { attempts },
      ipAddress: ip,
    });
    return NextResponse.json({ error: "Invalid credentials" }, { status: 401 });
  }

  db.prepare(
    "UPDATE users SET failed_login_attempts = 0, locked_until = NULL, last_seen_at = ? WHERE id = ?"
  ).run(new Date().toISOString(), user.id);

  const ttlSeconds = user.role === "ADMIN" ? 8 * 3600 : 12 * 3600;
  const token = signSessionToken(
    {
      userId: user.id,
      role: user.role,
      email: user.email,
      fullName: user.full_name,
      employeeCode: user.employee_code,
    },
    ttlSeconds
  );

  writeAuditLog({
    actorId: user.id,
    actorRole: user.role,
    action: "LOGIN_SUCCESS",
    targetType: "user",
    targetId: user.id,
    details: { employeeCode: user.employee_code },
    ipAddress: ip,
  });

  const res = NextResponse.json({
    user: {
      id: user.id,
      employeeCode: user.employee_code,
      email: user.email,
      fullName: user.full_name,
      role: user.role,
      preferredLang: user.preferred_lang,
    },
  });

  res.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: ttlSeconds,
  });

  return res;
}
