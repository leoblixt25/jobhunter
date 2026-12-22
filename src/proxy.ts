import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "@/lib/auth/session-cookie";

export function proxy(request: NextRequest) {
  const hasSession = Boolean(request.cookies.get(SESSION_COOKIE)?.value);

  if (!hasSession) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("next", request.nextUrl.pathname);
    return NextResponse.redirect(loginUrl);
  }

  // Full verification (including email verification and DB ownership checks)
  // happens in server components/route handlers via requireVerifiedSessionUser().
  return NextResponse.next();
}

export const config = {
  matcher: [
    "/dashboard",
    "/dashboard/:path*",
    "/profile",
    "/profile/:path*",
    "/onboarding",
    "/onboarding/:path*",
    "/documents",
    "/documents/:path*",
    "/jobs",
    "/jobs/:path*",
    "/matches",
    "/matches/:path*",
    "/applications",
    "/applications/:path*",
    "/schedules",
    "/schedules/:path*",
    "/integrations",
    "/integrations/:path*",
    "/notifications",
    "/notifications/:path*",
    "/audit",
    "/audit/:path*",
    "/settings",
    "/settings/:path*",
  ],
};
