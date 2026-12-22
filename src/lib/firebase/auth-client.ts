"use client";

import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
} from "firebase/auth";
import { getFirebaseClient } from "./client";

export async function registerWithEmail(input: {
  name: string;
  email: string;
  password: string;
}) {
  const { auth } = getFirebaseClient();
  const credential = await createUserWithEmailAndPassword(
    auth,
    input.email.trim(),
    input.password,
  );

  if (input.name.trim()) {
    await updateProfile(credential.user, { displayName: input.name.trim() });
  }
  await sendEmailVerification(credential.user);
  return credential.user;
}

export async function loginWithEmail(input: { email: string; password: string }) {
  const { auth } = getFirebaseClient();
  return signInWithEmailAndPassword(auth, input.email.trim(), input.password);
}

export async function loginWithGoogle() {
  const { auth } = getFirebaseClient();
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  return signInWithPopup(auth, provider);
}

export async function sendPasswordReset(email: string) {
  const { auth } = getFirebaseClient();
  await sendPasswordResetEmail(auth, email.trim());
}

export async function sendVerificationEmail() {
  const { auth } = getFirebaseClient();
  if (!auth.currentUser) throw new Error("You must be signed in first.");
  await sendEmailVerification(auth.currentUser);
}

export async function refreshCurrentUser() {
  const { auth } = getFirebaseClient();
  if (!auth.currentUser) throw new Error("You must be signed in first.");
  await auth.currentUser.reload();
  return auth.currentUser;
}

export async function logoutClient() {
  const { auth } = getFirebaseClient();
  await signOut(auth);
}

export async function establishServerSession() {
  const { auth } = getFirebaseClient();
  if (!auth.currentUser) throw new Error("You must be signed in first.");
  const idToken = await auth.currentUser.getIdToken(true);

  const response = await fetch("/api/auth/session", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ idToken }),
  });

  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as {
      error?: { message?: string };
    } | null;
    throw new Error(payload?.error?.message ?? "Could not create a secure session.");
  }

  return response.json();
}
