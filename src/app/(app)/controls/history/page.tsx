import type { Metadata } from "next";
import { AuditHistory, type Params } from "@/components/AuditHistory";
import { CHANGE_HISTORY_RECORD_TYPES } from "@/server/domains/control/schemas";

export const metadata: Metadata = { title: "Policy and control change history" };

export default function ControlChangeHistoryPage({ searchParams }: { searchParams: Promise<Params> }) {
  return (
    <AuditHistory
      basePath="/controls/history"
      title="Change history"
      description="Every change to controls, policies and evidence: creation, edits, designations, applicability, compensating controls, approvals, publication, reviews and exports. Append-only: the application database role cannot update or delete these entries; this is a control against alteration, not a guarantee against a database administrator."
      recordTypes={[...CHANGE_HISTORY_RECORD_TYPES]}
      restricted
      searchParams={searchParams}
    />
  );
}
