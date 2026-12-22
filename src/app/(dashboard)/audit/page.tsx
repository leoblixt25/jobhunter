import type { Metadata } from "next";
import { PageHeader } from "@/components/common/page-header";
import { AuditLog } from "@/components/audit/audit-log";

export const metadata: Metadata = { title: "Audit Log" };

export default function AuditPage() {
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        title="Audit Log"
        description="Review important account and application activity for transparency and support."
      />
      <AuditLog />
    </div>
  );
}
