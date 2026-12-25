import "server-only";

import {
  getApps,
  initializeApp,
  type App,
  type Credential,
  type GoogleOAuthAccessToken,
} from "firebase-admin/app";
import { getAuth, type Auth } from "firebase-admin/auth";
import { getStorage, type Storage } from "firebase-admin/storage";
import { getServerEnv } from "@/env";
import { getServiceAccountAccessToken } from "@/lib/firebase/service-account-token";

export type FirebaseAdminServices = {
  app: App;
  auth: Auth;
  /** Lazily initialized; @google-cloud/storage can fail in workerd contexts where Auth still works. */
  storage: Storage;
};

/**
 * Workerd-compatible Firebase Admin credential.
 *
 * The default `cert()` credential uses google-auth-library/gaxios with
 * node:crypto/node:https, which cannot refresh OAuth tokens in Cloudflare
 * Workers. WebCrypto RS256 + global fetch works in both Node and workerd.
 */
class WorkersServiceAccountCredential implements Credential {
  async getAccessToken(): Promise<GoogleOAuthAccessToken> {
    return getServiceAccountAccessToken();
  }
}

let services: FirebaseAdminServices | null = null;

/**
 * Initializes Firebase Admin SDK for server-side use on Cloudflare Workers.
 * Requires FIREBASE_CLIENT_EMAIL and FIREBASE_PRIVATE_KEY Worker secrets;
 * Application Default Credentials are unavailable on Workers.
 */
export function getFirebaseAdmin(): FirebaseAdminServices {
  if (services) return services;

  const env = getServerEnv();
  const missing = [
    !env.FIREBASE_CLIENT_EMAIL ? "FIREBASE_CLIENT_EMAIL" : null,
    !env.FIREBASE_PRIVATE_KEY ? "FIREBASE_PRIVATE_KEY" : null,
  ].filter(Boolean);
  if (missing.length > 0) {
    console.error("[firebase/server] missing_admin_credentials", {
      scope: "firebase/server",
      step: "missing_admin_credentials",
      missing,
      hasProjectId: Boolean(env.FIREBASE_PROJECT_ID),
      hasStorageBucket: Boolean(env.FIREBASE_STORAGE_BUCKET),
    });
    throw new Error(`Firebase Admin credentials are missing (${missing.join(", ")}).`);
  }

  const existing = getApps()[0];

  const app =
    existing ??
    initializeApp({
      credential: new WorkersServiceAccountCredential(),
      projectId: env.FIREBASE_PROJECT_ID,
      storageBucket: env.FIREBASE_STORAGE_BUCKET,
    });

  let storageInstance: Storage | null = null;
  services = {
    app,
    auth: getAuth(app),
    get storage() {
      if (!storageInstance) storageInstance = getStorage(app);
      return storageInstance;
    },
  };

  return services;
}
