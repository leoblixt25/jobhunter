import { getApp, getApps, initializeApp, type FirebaseApp } from "firebase/app";
import { getAuth, type Auth, connectAuthEmulator } from "firebase/auth";
import {
  getStorage,
  type FirebaseStorage,
  connectStorageEmulator,
} from "firebase/storage";
import { getClientEnv } from "@/env";

export type FirebaseClientServices = {
  app: FirebaseApp;
  auth: Auth;
  storage: FirebaseStorage;
};

let services: FirebaseClientServices | null = null;

/**
 * Returns initialized Firebase client services.
 * Safe to call in client components only.
 *
 * Requires NEXT_PUBLIC_FIREBASE_* environment variables.
 */
export function getFirebaseClient(): FirebaseClientServices {
  if (services) return services;

  const env = getClientEnv();
  const config = {
    apiKey: env.NEXT_PUBLIC_FIREBASE_API_KEY,
    authDomain: env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
    projectId: env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    storageBucket: env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
    appId: env.NEXT_PUBLIC_FIREBASE_APP_ID,
  };

  const app = getApps().length > 0 ? getApp() : initializeApp(config);
  const auth = getAuth(app);
  const storage = getStorage(app);

  if (env.NEXT_PUBLIC_USE_FIREBASE_EMULATORS === "true") {
    const authUrl = env.NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_URL ?? "http://127.0.0.1:9099";
    connectAuthEmulator(auth, authUrl, { disableWarnings: true });

    const storageHost = env.NEXT_PUBLIC_STORAGE_EMULATOR_HOST ?? "127.0.0.1";
    const storagePort = 9199;
    connectStorageEmulator(storage, storageHost, storagePort);
  }

  services = { app, auth, storage };
  return services;
}
