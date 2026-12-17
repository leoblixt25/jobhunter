"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, MailCheck } from "lucide-react";
import { AuthCard } from "@/components/auth/auth-card";
import { FormMessage } from "@/components/auth/form-message";
import { Button } from "@/components/ui/button";
import {
  establishServerSession,
  refreshCurrentUser,
  sendVerificationEmail,
} from "@/lib/firebase/auth-client";

export default function VerifyEmailPage() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function resend() {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await sendVerificationEmail();
      setMessage("Verification email sent. Check your inbox.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send verification email.");
    } finally {
      setBusy(false);
    }
  }

  async function checkVerification() {
    setBusy(true);
    setError(null);
    try {
      const user = await refreshCurrentUser();
      if (!user.emailVerified) {
        setError("Your email is not verified yet. Please check your inbox.");
        return;
      }
      await establishServerSession();
      router.push("/onboarding");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not verify your email.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthCard
      title="Verify your email"
      description="Please verify your email address before continuing to your workspace."
      footer={<p>Verification is required to protect your account.</p>}
    >
      <div className="space-y-4">
        {error ? <FormMessage type="error" message={error} /> : null}
        {message ? <FormMessage type="success" message={message} /> : null}

        <div className="border-border bg-muted/30 flex items-start gap-3 rounded-lg border p-4">
          <MailCheck
            className="text-primary mt-0.5 h-5 w-5 shrink-0"
            aria-hidden="true"
          />
          <p className="text-muted-foreground text-sm">
            Open the verification email we sent, then come back and continue below.
          </p>
        </div>

        <Button variant="outline" className="w-full" onClick={resend} disabled={busy}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          Resend verification email
        </Button>
        <Button className="w-full" onClick={checkVerification} disabled={busy}>
          I&apos;ve verified — continue
        </Button>
      </div>
    </AuthCard>
  );
}
