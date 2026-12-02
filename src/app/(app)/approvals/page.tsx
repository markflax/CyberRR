import type { Metadata } from "next";
import Link from "next/link";
import { ApprovalDecision } from "@/components/ApprovalDecision";
import { Alert, AppetiteBadge, EmptyState, PageHeader, Panel, Prose, RatingBadge, StatusBadge } from "@/components/ui";
import { fmtDateTime, label } from "@/lib/format";
import { getContext } from "@/server/auth/session";
import { listApprovals } from "@/server/domains/assessment/service";
import { countMyExceptionApprovals } from "@/server/domains/exception/service";

export const metadata: Metadata = { title: "Approvals" };

export default async function ApprovalsPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const ctx = await getContext();
  const view = (await searchParams).view === "decided" ? "DECIDED" : "PENDING";
  const [rows, exceptionSteps] = await Promise.all([listApprovals(ctx, view), countMyExceptionApprovals(ctx)]);

  return (
    <>
      <PageHeader
        title="Approvals"
        description="Assessments submitted for approval. An assessor, submitter or risk owner cannot approve their own assessment; Critical or outside-tolerance results require the CISO."
      />
      {exceptionSteps > 0 && (
        <div className="mb-3">
          <Alert tone="info">
            {exceptionSteps} exception approval {exceptionSteps === 1 ? "step is" : "steps are"} also waiting for you.{" "}
            <Link className="underline" href="/exceptions/approvals">Review exception approvals</Link>
          </Alert>
        </div>
      )}
      <nav aria-label="Approval views" className="mb-3 flex gap-1">
        {(["PENDING", "DECIDED"] as const).map((v) => (
          <Link key={v} href={v === "PENDING" ? "/approvals" : "/approvals?view=decided"} aria-current={view === v ? "page" : undefined} className={`btn h-7 ${view === v ? "border-accent text-accent" : ""}`}>
            {v === "PENDING" ? "Pending" : "Decided"}
          </Link>
        ))}
      </nav>

      {rows.length === 0 ? (
        <div className="panel">
          <EmptyState title={view === "PENDING" ? "Nothing is waiting for approval" : "No decisions have been recorded"}>
            {view === "PENDING" ? "Submitted assessments that you are permitted to see appear here." : undefined}
          </EmptyState>
        </div>
      ) : (
        <div className="space-y-3">
          {rows.map((row) => (
            <Panel
              key={row.id}
              title={
                <>
                  <Link className="link font-mono" href={`/risks/${row.risk.riskNumber}?tab=assessment`}>
                    {row.risk.riskNumber}
                  </Link>{" "}
                  <span className="normal-case tracking-normal">{row.risk.title}</span>
                </>
              }
              actions={<StatusBadge value={row.status} />}
            >
              <div className="grid gap-3 p-3 lg:grid-cols-[1fr_22rem]">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
                    <span>Inherent <RatingBadge rating={row.assessment.inherentRating} score={row.assessment.inherentScore} /></span>
                    <span>Residual <RatingBadge rating={row.assessment.residualRating} score={row.assessment.residualScore} /></span>
                    <span>Target <RatingBadge rating={row.assessment.targetRating} score={row.assessment.targetScore} /></span>
                    <AppetiteBadge status={row.assessment.appetiteStatus} />
                    <span>Strategy: {label(row.assessment.treatmentStrategy) || "not selected"}</span>
                  </div>
                  <p className="text-muted">
                    Assessment v{row.assessment.version} · Owner: {row.risk.owner?.name ?? "not assigned"} · Submitted by {row.requestedBy.name} on {fmtDateTime(row.requestedAt)}
                  </p>
                  <div>
                    <span className="text-xs font-semibold uppercase text-muted">Assessment rationale</span>
                    <p><Prose>{row.assessment.rationale}</Prose></p>
                  </div>
                </div>
                <div>
                  {row.status !== "PENDING" ? (
                    <div className="space-y-1">
                      <p>
                        {label(row.status)} by {row.decidedBy?.name ?? "unknown"} on {fmtDateTime(row.decidedAt)}
                      </p>
                      <p><Prose>{row.decisionRationale}</Prose></p>
                    </div>
                  ) : row.blocker ? (
                    <p className="rounded border border-line bg-surface-2 px-3 py-2 text-muted">You cannot decide this request. {row.blocker}</p>
                  ) : (
                    <ApprovalDecision approvalId={row.id} riskNumber={row.risk.riskNumber} />
                  )}
                </div>
              </div>
            </Panel>
          ))}
        </div>
      )}
    </>
  );
}
