"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ProfileEditor } from "./profile-editor";
import { PreferencesForm } from "./preferences-form";

export function OnboardingWizard() {
  const router = useRouter();
  const [step, setStep] = useState(1);

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle className="text-base">Welcome to JobHunter</CardTitle>
            <p className="text-muted-foreground mt-1 text-sm">
              A few details help us match roles without inventing qualifications.
            </p>
          </div>
          <Badge variant="secondary">Step {step} of 2</Badge>
        </CardHeader>
        <CardContent>
          <div className="flex items-center gap-2 text-sm">
            <span
              className={
                step === 1 ? "text-primary font-medium" : "text-muted-foreground"
              }
            >
              1. Profile
            </span>
            <ChevronRight className="text-muted-foreground h-4 w-4" />
            <span
              className={
                step === 2 ? "text-primary font-medium" : "text-muted-foreground"
              }
            >
              2. Preferences
            </span>
          </div>
        </CardContent>
      </Card>

      {step === 1 ? (
        <ProfileEditor onSaved={() => setStep(2)} />
      ) : (
        <div className="space-y-4">
          <PreferencesForm
            completeOnboarding
            onSaved={() => {
              router.push("/dashboard");
              router.refresh();
            }}
          />
          <Button variant="ghost" onClick={() => setStep(1)}>
            Back to profile
          </Button>
        </div>
      )}

      {step === 2 ? (
        <p className="text-muted-foreground flex items-center gap-2 text-sm">
          <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden="true" />
          Finishing setup records that onboarding is complete.
        </p>
      ) : null}
    </div>
  );
}
