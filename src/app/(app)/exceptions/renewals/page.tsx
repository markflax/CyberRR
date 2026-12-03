import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState, ExceptionStatusBadge, PageHeader, Panel, RatingBadge, StatusBadge, ValidityBadge } from "@/components/ui";
import { fmtDate } from "@/lib/format";
import { getContext } from "@/server/auth/session";
import { daysBetween } from "@/server/domains/exception/lifecycle";
import { todayUtc } from "@/server/validation";
import { listRenewalRequests } from "@/server/domains/exception/service";

export const metadata: Metadata = { title: "Renewal Requests" };

export default async function RenewalRequestsPage() {
  const ctx = await getContext();
  const rows = await listRenewalRequests(ctx);
  return (
    <>
      <PageHeader
        title="Renewal Requests"
        description="Requests to continue an exception beyond its expiration date. A renewal is a new request: it is reassessed and approved like the original, it does not extend the authorization while it is pending, and it never backdates a lapse. Original dates and cumulative age are kept. Open requests are listed first."
      />
      <Panel>
        <div className="border-b border-line px-3 py-1.5 text-muted" data-testid="result-count">
          {rows.length} {rows.length === 1 ? "renewal request" : "renewal requests"}{rows.length === 200 && " (most recent 200)"}
        </div>
        {rows.length === 0 ? (
          <EmptyState title="No renewal requests">A renewal can be requested from an active exception.</EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  {["Exception", "Renewal", "Request status", "Exception status", "Authorization", "Residual", "Current expiry", "Renewed period", "Cumulative span", "Requested by"].map((h) => (
                    <th key={h} scope="col" className="th">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="align-top hover:bg-surface-2">
                    <td className="td min-w-56">
                      <Link className="link font-mono text-xs" href={`/exceptions/${r.exception.exceptionNumber}?tab=lifecycle`}>{r.exception.exceptionNumber}</Link>
                      <div>{r.exception.title}</div>
                    </td>
                    <td className="td whitespace-nowrap">
                      R{r.sequence}
                      {r.version && <span className="ml-1 text-xs text-muted">v{r.version.version}</span>}
                    </td>
                    <td className="td"><StatusBadge value={r.status} /></td>
                    <td className="td"><ExceptionStatusBadge status={r.exception.effectiveStatus} /></td>
                    <td className="td"><ValidityBadge valid={r.exception.valid} /></td>
                    <td className="td"><RatingBadge rating={r.exception.assessment?.residualRating} score={r.exception.assessment?.residualScore} /></td>
                    <td className="td whitespace-nowrap">{fmtDate(r.exception.currentExpirationDate)}</td>
                    <td className="td whitespace-nowrap">{r.period ? `${fmtDate(r.period.effectiveFrom)} to ${fmtDate(r.period.expiresOn)}` : "—"}</td>
                    <td className="td whitespace-nowrap text-xs">
                      {r.exception.firstAuthorizedAt && r.exception.currentExpirationDate ? `${daysBetween(todayUtc(r.exception.firstAuthorizedAt), r.exception.currentExpirationDate)} days since first authorized` : "—"}
                      <div className="text-muted">Originally to {fmtDate(r.exception.originalExpirationDate)}</div>
                    </td>
                    <td className="td whitespace-nowrap">{r.requestedBy.name}, {fmtDate(r.requestedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </>
  );
}
