import "server-only";

import { cookies } from "next/headers";
import { AppError } from "@/lib/errors";
import { getFirebaseAdmin } from "@/lib/firebase/server";

import { SESSION_COOKIE } from "./session-cookie";

export { SESSION_COOKIE };

export type SessionUser = {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  name: string | null;
  picture: string | null;
};

const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 5;

export async function createSessionCookie(idToken: string): Promise<string> {
  const { auth } = getFirebaseAdmin();
  return auth.createSessionCookie(idToken, {
    expiresIn: SESSION_MAX_AGE_SECONDS * 1000,
  });
}

export function sessionCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  };
}

/**
 * Verifies the session cookie on the server.
 * Throws UNAUTHORIZED for missing/invalid sessions.
 */
export async function requireSessionUser(): Promise<SessionUser> {
  const cookieStore = await cookies();
  const sessionCookie = cookieStore.get(SESSION_COOKIE)?.value;

  if (!sessionCookie) {
    throw new AppError("UNAUTHORIZED", "You must be signed in.");
  }

  try {
    const { auth } = getFirebaseAdmin();
    const decoded = await auth.verifySessionCookie(sessionCookie, true);

    return {
      uid: decoded.uid,
      email: decoded.email ?? null,
      emailVerified: decoded.email_verified === true,
      name: typeof decoded.name === "string" ? decoded.name : null,
      picture: typeof decoded.picture === "string" ? decoded.picture : null,
    };
  } catch {
    throw new AppError("UNAUTHORIZED", "Your session is invalid or expired.");
  }
}

/**
 * Email verification is required for protected application routes.
 */
export async function requireVerifiedSessionUser(): Promise<SessionUser> {
  const user = await requireSessionUser();
  if (!user.emailVerified) {
    throw new AppError(
      "FORBIDDEN",
      "Please verify your email address before continuing.",
    );
  }
  return user;
}
