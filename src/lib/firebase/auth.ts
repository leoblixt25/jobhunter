import "server-only";

import type { DecodedIdToken } from "firebase-admin/auth";
import { getFirebaseAdmin } from "./server";

export type AuthenticatedUser = {
  uid: string;
  email: string | null;
  name: string | null;
  picture: string | null;
  emailVerified: boolean;
};

/**
 * Verifies a Firebase ID token. Server-side only.
 * Returns null when the token is missing or invalid.
 */
export async function verifyIdToken(
  idToken: string | undefined | null,
): Promise<AuthenticatedUser | null> {
  if (!idToken) return null;

  try {
    const { auth } = getFirebaseAdmin();
    const decoded = await auth.verifyIdToken(idToken, true);
    return mapDecodedToken(decoded);
  } catch {
    return null;
  }
}

export function getBearerToken(authorizationHeader: string | null): string | null {
  if (!authorizationHeader?.startsWith("Bearer ")) return null;
  const token = authorizationHeader.slice("Bearer ".length).trim();
  return token.length > 0 ? token : null;
}

function mapDecodedToken(token: DecodedIdToken): AuthenticatedUser {
  return {
    uid: token.uid,
    email: token.email ?? null,
    name: typeof token.name === "string" ? token.name : null,
    picture: typeof token.picture === "string" ? token.picture : null,
    emailVerified: token.email_verified === true,
  };
}
