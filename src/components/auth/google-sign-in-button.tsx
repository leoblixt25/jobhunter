"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";
import { establishServerSession, loginWithGoogle } from "@/lib/firebase/auth-client";

export function GoogleSignInButton() {
  const router = useRouter();
  const search = useSearchParams();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function signIn() {
    setError(null);
    setLoading(true);
    try {
      const credential = await loginWithGoogle();
      await establishServerSession();
      const destination = search.get("next") || "/dashboard";
      if (!credential.user.emailVerified) {
        router.push("/verify-email");
        return;
      }
      router.push(destination);
      router.refresh();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not sign in with Google. Please try again.",
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-3">
      {error ? <FormMessage type="error" message={error} /> : null}
      <Button
        type="button"
        variant="outline"
        className="w-full"
        onClick={() => void signIn()}
        disabled={loading}
      >
        {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
        Continue with Google
      </Button>
      <div className="relative py-1 text-center">
        <div className="absolute inset-0 flex items-center">
          <span className="border-border w-full border-t" />
        </div>
        <span className="bg-card text-muted-foreground relative px-2 text-xs">
          or continue with email
        </span>
      </div>
    </div>
  );
}
