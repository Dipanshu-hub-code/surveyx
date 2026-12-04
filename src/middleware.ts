import { NextRequest, NextResponse } from "next/server";

const AUTH_SECRET =
  process.env.AUTH_SECRET || "punjab-survey-dev-auth-secret-change-in-production-2026";

function base64UrlToUint8Array(b64url: string): Uint8Array {
  const b64 = b64url.replace(/-/g, "+").replace(/_/g, "/");
  const pad = b64.length % 4 === 0 ? "" : "=".repeat(4 - (b64.length % 4));
  const binary = atob(b64 + pad);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function decodeBase64UrlJson(b64url: string): Record<string, unknown> | null {
  try {
    const bytes = base64UrlToUint8Array(b64url);
    const json = new TextDecoder().decode(bytes);
    return JSON.parse(json) as Record<string, unknown>;
  } catch {
    return null;
  }
}

async function verifyEdgeSession(
  token: string | undefined
): Promise<{ role?: string; exp?: number } | null> {
  if (!token || !token.includes(".")) return null;
  const [encoded, sig] = token.split(".");
  if (!encoded || !sig) return null;

  try {
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey(
      "raw",
      enc.encode(AUTH_SECRET),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"]
    );
    const sigBytes = base64UrlToUint8Array(sig);
    const valid = await crypto.subtle.verify(
      "HMAC",
      key,
      sigBytes.buffer as ArrayBuffer,
      enc.encode(encoded)
    );
    if (!valid) return null;

    const payload = decodeBase64UrlJson(encoded);
    if (!payload) return null;
    const exp = Number(payload.exp || 0);
    if (!exp || exp < Math.floor(Date.now() / 1000)) return null;

    return {
      role: typeof payload.role === "string" ? payload.role : undefined,
      exp,
    };
  } catch {
    return null;
  }
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const sessionCookie = req.cookies.get("pb_survey_session")?.value;

  if (pathname.startsWith("/surveyor") || pathname.startsWith("/admin")) {
    const session = await verifyEdgeSession(sessionCookie);
    if (!session) {
      const loginUrl = new URL("/login", req.url);
      return NextResponse.redirect(loginUrl);
    }

    if (pathname.startsWith("/admin") && session.role === "SURVEYOR") {
      const surveyorUrl = new URL("/surveyor", req.url);
      return NextResponse.redirect(surveyorUrl);
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/surveyor/:path*", "/admin/:path*"],
};
