import type { Metadata } from "next";
import { AuditHistory, type Params } from "@/components/AuditHistory";

export const metadata: Metadata = { title: "Exception audit history" };

export default function ExceptionAuditPage({ searchParams }: { searchParams: Promise<Params> }) {
  return (
    <AuditHistory
      basePath="/exceptions/audit"
      title="Exception audit history"
      description="Every change to every exception: creation, edits, submissions, decisions, risk acceptance and derived status changes. Append-only: the application database role cannot update or delete these entries; this is a control against alteration, not a guarantee against a database administrator."
      recordTypes={["Exception"]}
      searchParams={searchParams}
    />
  );
}
