import type { Metadata } from "next";
import Link from "next/link";
import { Alert, AppetiteBadge, EmptyState, PageHeader, Panel, RatingBadge } from "@/components/ui";
import { fmtDate } from "@/lib/format";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { STEP_LABEL } from "@/server/domains/exception/routing";
import { listMyExceptionApprovalSteps } from "@/server/domains/exception/service";
import { todayUtc } from "@/server/validation";

export const metadata: Metadata = { title: "My exception approvals" };

export default async function MyExceptionApprovalsPage() {
  const ctx = await getContext();
  if (!can(ctx, "exception.securityReview") && !can(ctx, "exception.accept")) {
    return <Alert tone="error">Your role does not review or accept exceptions.</Alert>;
  }
  const items = await listMyExceptionApprovalSteps(ctx);
  const today = todayUtc();
  return (
    <>
      <PageHeader
        title="My Approvals"
        description="Exception approval steps you can decide now. Steps for requests you submitted, requested or assessed are not shown: nobody approves their own exception. Open a request to review it and record your decision."
      />
      <Panel>
        <div className="border-b border-line px-3 py-1.5 text-muted" data-testid="result-count">
          {items.length} {items.length === 1 ? "step" : "steps"} waiting for you
        </div>
        {items.length === 0 ? (
          <EmptyState title="Nothing is waiting for your decision" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr>{["Exception", "Title", "Step", "Residual", "Appetite", "Requested by", "Requested period", "Waiting since", "Due"].map((h) => <th key={h} scope="col" className="th">{h}</th>)}</tr>
              </thead>
              <tbody>
                {items.map(({ exception: ex, step }) => {
                  const overdue = step.slaDueAt && step.slaDueAt.getTime() < today.getTime();
                  return (
                    <tr key={step.id} className="hover:bg-surface-2">
                      <td className="td whitespace-nowrap font-mono text-xs">
                        <Link className="link" href={`/exceptions/${ex.exceptionNumber}?tab=approvals`}>{ex.exceptionNumber}</Link>
                      </td>
                      <td className="td min-w-64">
                        <Link className="hover:underline" href={`/exceptions/${ex.exceptionNumber}?tab=approvals`}>{ex.title}</Link>
                        <div className="text-xs text-muted">{ex.category.name}</div>
                      </td>
                      <td className="td">
                        {STEP_LABEL[step.kind]}
                        {ex.status === "RENEWAL_PENDING" && <div className="text-xs text-muted">Renewal {ex.renewalCount + 1}, current expiry {fmtDate(ex.currentExpirationDate)}</div>}
                        {ex.emergency && <div className="text-xs font-semibold uppercase text-high">Emergency</div>}
                      </td>
                      <td className="td"><RatingBadge rating={ex.assessment?.residualRating} score={ex.assessment?.residualScore} /></td>
                      <td className="td"><AppetiteBadge status={ex.assessment?.appetiteStatus ?? "NOT_EVALUATED"} /></td>
                      <td className="td">{ex.requester.name}</td>
                      <td className="td whitespace-nowrap">{fmtDate(ex.requestedEffectiveDate)} to {fmtDate(ex.requestedExpirationDate)}</td>
                      <td className="td whitespace-nowrap">{fmtDate(step.activatedAt)}</td>
                      <td className="td whitespace-nowrap">
                        {fmtDate(step.slaDueAt)}
                        {overdue && <span className="ml-1 text-xs font-semibold text-critical">overdue</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </>
  );
}
