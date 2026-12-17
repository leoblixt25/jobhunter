import "server-only";

import {
  cert,
  getApps,
  initializeApp,
  type App,
  applicationDefault,
} from "firebase-admin/app";
import { getAuth, type Auth } from "firebase-admin/auth";
import { getStorage, type Storage } from "firebase-admin/storage";
import { getServerEnv } from "@/env";

export type FirebaseAdminServices = {
  app: App;
  auth: Auth;
  storage: Storage;
};

let services: FirebaseAdminServices | null = null;

/**
 * Initializes Firebase Admin SDK for server-side use.
 *
 * Uses service account credentials when provided; otherwise falls back to
 * Application Default Credentials (recommended for managed environments).
 */
export function getFirebaseAdmin(): FirebaseAdminServices {
  if (services) return services;

  const env = getServerEnv();
  const existing = getApps()[0];

  const app =
    existing ??
    initializeApp(
      env.FIREBASE_CLIENT_EMAIL && env.FIREBASE_PRIVATE_KEY
        ? {
            credential: cert({
              projectId: env.FIREBASE_PROJECT_ID,
              clientEmail: env.FIREBASE_CLIENT_EMAIL,
              privateKey: env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, "\n"),
            }),
            projectId: env.FIREBASE_PROJECT_ID,
            storageBucket: env.FIREBASE_STORAGE_BUCKET,
          }
        : {
            credential: applicationDefault(),
            projectId: env.FIREBASE_PROJECT_ID,
            storageBucket: env.FIREBASE_STORAGE_BUCKET,
          },
    );

  services = {
    app,
    auth: getAuth(app),
    storage: getStorage(app),
  };

  return services;
}
