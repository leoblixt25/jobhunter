import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { apiError, apiSuccess } from "@/lib/api-response";
import {
  createSessionCookie,
  requireSessionUser,
  sessionCookieOptions,
  SESSION_COOKIE,
} from "@/lib/auth/session";
import { ensureProfileRecords, upsertUser } from "@/lib/db/repositories/profile";
import { AppError } from "@/lib/errors";
import { getFirebaseAdmin } from "@/lib/firebase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({ idToken: z.string().min(10) });

type AuthSessionStep =
  | "request_received"
  | "body_parsed"
  | "admin_initialized"
  | "id_token_verified"
  | "user_upserted"
  | "profile_ensured"
  | "session_cookie_created"
  | "response_ready";

function logAuthSession(
  level: "info" | "error",
  step: AuthSessionStep,
  details: Record<string, unknown> = {},
) {
  // Never log ID tokens, session cookies, access tokens, or private keys.
  const payload = { scope: "auth/session", step, ...details };
  if (level === "error") console.error("[auth/session]", payload);
  else console.info("[auth/session]", payload);
}

type ErrorDetails = {
  name: string;
  code?: string;
  message: string;
  status?: number;
  cause?: ErrorDetails;
};

function sanitizeMessage(message: string): string {
  return message
    .replace(/-----BEGIN [A-Z ]+-----[\s\S]*?-----END [A-Z ]+-----/g, "[PRIVATE_KEY]")
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, "[TOKEN]")
    .replace(/Bearer\s+[^\s]+/gi, "Bearer [TOKEN]")
    .slice(0, 400);
}

function errorDetails(error: unknown): ErrorDetails {
  if (error instanceof AppError) {
    return {
      name: error.name,
      code: error.code,
      message: sanitizeMessage(error.message),
    };
  }
  if (error && typeof error === "object") {
    const e = error as {
      name?: unknown;
      code?: unknown;
      message?: unknown;
      status?: unknown;
      cause?: unknown;
    };
    return {
      name: typeof e.name === "string" ? e.name : "Error",
      code: typeof e.code === "string" ? e.code : undefined,
      message: sanitizeMessage(typeof e.message === "string" ? e.message : String(error)),
      status: typeof e.status === "number" ? e.status : undefined,
      cause: e.cause && typeof e.cause === "object" ? errorDetails(e.cause) : undefined,
    };
  }
  return { name: "Error", message: sanitizeMessage(String(error)) };
}

export async function POST(request: NextRequest) {
  let step: AuthSessionStep = "request_received";
  logAuthSession("info", step, { method: "POST" });
  try {
    const body = bodySchema.parse(await request.json());
    step = "body_parsed";
    logAuthSession("info", step, { idTokenLength: body.idToken.length });

    const { auth } = getFirebaseAdmin();
    step = "admin_initialized";
    logAuthSession("info", step);

    const decoded = await auth.verifyIdToken(body.idToken, true);
    step = "id_token_verified";
    logAuthSession("info", step, {
      uidPresent: typeof decoded.uid === "string" && decoded.uid.length > 0,
      hasEmail: typeof decoded.email === "string" && decoded.email.length > 0,
      emailVerified: decoded.email_verified === true,
    });

    if (!decoded.email) {
      throw new AppError(
        "PRECONDITION_FAILED",
        "An email address is required for this account.",
      );
    }

    const user = await upsertUser({
      firebaseUid: decoded.uid,
      email: decoded.email.toLowerCase(),
      displayName: typeof decoded.name === "string" ? decoded.name : null,
      photoUrl: typeof decoded.picture === "string" ? decoded.picture : null,
    });
    step = "user_upserted";
    logAuthSession("info", step, { userId: user.id });

    await ensureProfileRecords(user.id);
    step = "profile_ensured";
    logAuthSession("info", step, { userId: user.id });

    const sessionCookie = await createSessionCookie(body.idToken);
    step = "session_cookie_created";
    logAuthSession("info", step, { sessionCookieLength: sessionCookie.length });

    const response = apiSuccess({
      uid: decoded.uid,
      emailVerified: decoded.email_verified === true,
    });
    response.cookies.set(SESSION_COOKIE, sessionCookie, sessionCookieOptions());
    response.headers.set("x-auth-session-diagnostics", "webcrypto-v2");
    step = "response_ready";
    logAuthSession("info", step);
    return response;
  } catch (error) {
    // Presence flags only — never include environment values, tokens, or private keys.
    const envKeys = [
      "FIREBASE_PROJECT_ID",
      "FIREBASE_CLIENT_EMAIL",
      "FIREBASE_PRIVATE_KEY",
      "FIREBASE_STORAGE_BUCKET",
      "GEMINI_API_KEY",
      "APP_URL",
      "NEXT_PUBLIC_FIREBASE_PROJECT_ID",
    ];
    const envPresent = Object.fromEntries(
      envKeys.map((key) => [
        key,
        typeof process.env[key] === "string" && process.env[key].length > 0,
      ]),
    );
    const details = { step, error: errorDetails(error), envPresent };
    logAuthSession("error", step, { error: details.error });
    if (error instanceof AppError || error instanceof z.ZodError) {
      return apiError(error);
    }
    return NextResponse.json(
      {
        error: {
          code: "INTERNAL_ERROR",
          message: "An unexpected error occurred. Please try again.",
          diagnostics: details,
        },
      },
      {
        status: 500,
        headers: { "x-auth-session-diagnostics": "webcrypto-v2" },
      },
    );
  }
}

export async function GET() {
  try {
    const user = await requireSessionUser();
    return apiSuccess(user);
  } catch (error) {
    return apiError(error);
  }
}
