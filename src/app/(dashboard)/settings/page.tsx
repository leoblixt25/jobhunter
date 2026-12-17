import type { Metadata } from "next";
import { Settings } from "lucide-react";
import { ModulePlaceholder } from "@/components/common/module-placeholder";

export const metadata: Metadata = { title: "Settings" };

export default function SettingsPage() {
  return (
    <ModulePlaceholder
      title="Settings"
      description="Manage account, workspace, and privacy settings."
      icon={Settings}
      plannedFeatures={[
        {
          title: "Account settings",
          description: "Manage profile identity, sign-in methods, and session controls.",
        },
        {
          title: "Privacy controls",
          description:
            "Request data export or account deletion with clear status tracking.",
        },
        {
          title: "Notification preferences",
          description: "Choose which events trigger in-app or email notifications.",
        },
        {
          title: "Environment visibility",
          description:
            "Show non-sensitive configuration status (e.g., database configured) for admins/devs.",
        },
      ]}
    />
  );
}
