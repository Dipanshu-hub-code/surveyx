import { NextRequest, NextResponse } from "next/server";

export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const sessionCookie = req.cookies.get("pb_survey_session")?.value;

  if ((pathname.startsWith("/surveyor") || pathname.startsWith("/admin")) && !sessionCookie) {
    const loginUrl = new URL("/login", req.url);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/surveyor/:path*", "/admin/:path*"],
};
