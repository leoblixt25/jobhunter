import type { Metadata } from "next";
import { Bell } from "lucide-react";
import { ModulePlaceholder } from "@/components/common/module-placeholder";

export const metadata: Metadata = { title: "Notifications" };

export default function NotificationsPage() {
  return (
    <ModulePlaceholder
      title="Notifications"
      description="Stay informed about search runs, new matches, and application updates."
      icon={Bell}
      plannedFeatures={[
        {
          title: "In-app notifications",
          description:
            "Receive updates for new matches, completed runs, and submission status changes.",
        },
        {
          title: "Read state",
          description: "Track unread/read notifications per user.",
        },
        {
          title: "Action links",
          description: "Jump directly to the related job, run, or application.",
        },
        {
          title: "Configurable delivery",
          description:
            "Control notification preferences (in-app/email where configured).",
        },
      ]}
    />
  );
}
