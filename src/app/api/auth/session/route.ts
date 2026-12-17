import { NextRequest } from "next/server";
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

export async function POST(request: NextRequest) {
  try {
    const body = bodySchema.parse(await request.json());
    const { auth } = getFirebaseAdmin();
    const decoded = await auth.verifyIdToken(body.idToken, true);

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
    await ensureProfileRecords(user.id);

    const sessionCookie = await createSessionCookie(body.idToken);
    const response = apiSuccess({
      uid: decoded.uid,
      emailVerified: decoded.email_verified === true,
    });
    response.cookies.set(SESSION_COOKIE, sessionCookie, sessionCookieOptions());
    return response;
  } catch (error) {
    return apiError(error);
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
