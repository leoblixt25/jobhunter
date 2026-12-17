"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/common/error-state";

export default function RootError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="mx-auto max-w-3xl px-4 py-10">
      <ErrorState
        title="Unexpected error"
        message="The page could not be loaded. You can try again. If the problem continues, check the server logs."
        action={<Button onClick={reset}>Try again</Button>}
      />
    </div>
  );
}
