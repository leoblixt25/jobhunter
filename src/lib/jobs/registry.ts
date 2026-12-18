import { AppError } from "@/lib/errors";
import { GreenhouseProvider } from "./greenhouse";
import { LeverProvider } from "./lever";
import { ManualFeedProvider } from "./manual-feed";
import type { JobSourceProvider, JobSourceProviderId } from "./types";

const providers: Record<JobSourceProviderId, JobSourceProvider> = {
  greenhouse: new GreenhouseProvider(),
  lever: new LeverProvider(),
  manual_feed: new ManualFeedProvider(),
};

export function getJobSourceProvider(id: string): JobSourceProvider {
  const provider = providers[id as JobSourceProviderId];
  if (!provider) throw new AppError("VALIDATION_ERROR", `Unsupported job source: ${id}`);
  return provider;
}

export function listJobSourceProviders(): Array<{
  id: JobSourceProviderId;
  description: string;
}> {
  return [
    {
      id: "greenhouse",
      description: "Public Greenhouse boards API; requires only a board token.",
    },
    {
      id: "lever",
      description: "Public Lever postings API; requires only a company identifier.",
    },
    {
      id: "manual_feed",
      description: "User-authorised HTTPS JSON feed for an employer career page.",
    },
  ];
}
