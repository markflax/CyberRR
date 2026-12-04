import type { Metadata } from "next";
import Link from "next/link";
import { AppetiteBadge, EmptyState, PageHeader, Panel, RatingBadge, ValidityBadge } from "@/components/ui";
import { fmtDate, type RatingKey } from "@/lib/format";
import { getContext } from "@/server/auth/session";
import { listRiskAcceptanceRecords } from "@/server/domains/exception/service";
import { todayUtc } from "@/server/validation";

export const metadata: Metadata = { title: "Risk acceptance records" };

export default async function RiskAcceptanceRecordsPage() {
  const ctx = await getContext();
  const records = await listRiskAcceptanceRecords(ctx);
  const today = todayUtc().getTime();
  return (
    <>
      <PageHeader
        title="Risk Acceptance Records"
        description="Formal acceptances of residual risk made when an exception was approved. Each record names who accepted, under which authority, the risk position and appetite at the time, the scoring model and policy versions, and the period. Records are append-only. Accepting a risk does not take it out of appetite breach counts."
      />
      <Panel>
        <div className="border-b border-line px-3 py-1.5 text-muted" data-testid="result-count">
          {records.length} {records.length === 1 ? "record" : "records"}{records.length === 200 && " (most recent 200)"}
        </div>
        {records.length === 0 ? (
          <EmptyState title="No risk acceptance records yet" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr>{["Accepted", "Exception", "Accepted by", "Authority", "Residual accepted", "Appetite at acceptance", "Valid", "In force", "Versions"].map((h) => <th key={h} scope="col" className="th">{h}</th>)}</tr>
              </thead>
              <tbody>
                {records.map((r) => {
                  if (!r.exception || !r.exceptionVersion || !r.policyVersion) return null;
                  return (
                  <tr key={r.id} className="align-top hover:bg-surface-2">
                    <td className="td whitespace-nowrap">{fmtDate(r.acceptedAt)}</td>
                    <td className="td min-w-56">
                      <Link className="link font-mono text-xs" href={`/exceptions/${r.exception.exceptionNumber}?tab=approvals`}>{r.exception.exceptionNumber}</Link>
                      <div>{r.exception.title}</div>
                    </td>
                    <td className="td">{r.acceptedBy.name}</td>
                    <td className="td max-w-xs text-xs">{r.decisionAuthority}</td>
                    <td className="td"><RatingBadge rating={r.acceptedRating as RatingKey | null} score={r.acceptedScore} /></td>
                    <td className="td"><AppetiteBadge status={r.appetiteStatus} /></td>
                    <td className="td whitespace-nowrap">{fmtDate(r.validFrom)} to {fmtDate(r.validTo)}</td>
                    <td className="td"><ValidityBadge valid={r.validFrom.getTime() <= today && r.validTo.getTime() >= today && (["APPROVED", "ACTIVE", "RENEWAL_PENDING"].includes(r.exception.status) || (r.exception.status === "PENDING_CLOSURE_VALIDATION" && r.exception.statusBeforeClosure === "ACTIVE"))} /></td>
                    <td className="td whitespace-nowrap text-xs">
                      Exception v{r.exceptionVersion.version}
                      <div>{r.scoringModelVersion.scoringModel.name} v{r.scoringModelVersion.version}</div>
                      <div>Policy v{r.policyVersion.version}</div>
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
