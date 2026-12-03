import type { Metadata } from "next";
import Link from "next/link";
import { FilterSelect } from "@/components/FilterSelect";
import { Alert, EmptyState, PageHeader, Panel } from "@/components/ui";
import { fmtDate, label, qs } from "@/lib/format";
import { DEADLINE_KIND_LABEL, OBLIGATION_TYPE_OPTIONS, periodText } from "@/lib/frameworks";
import { flatParams, type SearchParams } from "@/lib/register";
import { getContext } from "@/server/auth/session";
import { AppError } from "@/server/errors";
import { listObligations } from "@/server/domains/framework/service";

export const metadata: Metadata = { title: "Compliance Obligations" };

const STATE: Record<string, { text: string; className: string }> = {
  OVERDUE: { text: "Overdue", className: "font-medium text-critical" },
  DUE_SOON: { text: "Due within 30 days", className: "font-medium text-moderate" },
  SCHEDULED: { text: "Scheduled", className: "" },
  NOT_SCHEDULED: { text: "No due date set", className: "font-medium text-moderate" },
  ON_EVENT: { text: "Runs from its event", className: "text-muted" },
  RETENTION: { text: "Retention period", className: "text-muted" },
};

export default async function ObligationsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = flatParams(await searchParams);
  const ctx = await getContext();
  let data: Awaited<ReturnType<typeof listObligations>>;
  try {
    data = await listObligations(ctx, params);
  } catch (e) {
    if (e instanceof AppError && e.code === "VALIDATION") {
      return (
        <>
          <PageHeader title="Compliance Obligations" />
          <Alert tone="error">The filters are not valid. <Link className="link" href="/obligations">Clear them</Link>.</Alert>
        </>
      );
    }
    throw e;
  }
  const { rows, frameworks, filters, counts } = data;
  return (
    <>
      <PageHeader
        title="Compliance Obligations"
        description="Obligations of the regulations in the Framework Library, from their public text, with the regulator, the deadlines and when each falls due. Deadlines that run from an event are recorded, not triggered: the platform never decides that an event has occurred or that an incident is material."
      />
      <div className="mb-3 flex flex-wrap gap-2 text-sm" data-testid="obligation-counts">
        <Link className="btn" href={`/obligations${qs({ ...filters, due: "OVERDUE" })}`}>Overdue: {counts.overdue}</Link>
        <Link className="btn" href={`/obligations${qs({ ...filters, due: "DUE_SOON" })}`}>Due within 30 days: {counts.dueSoon}</Link>
        <Link className="btn" href={`/obligations${qs({ ...filters, due: "NOT_SCHEDULED" })}`}>Recurring with no due date: {counts.notScheduled}</Link>
      </div>
      <form className="mb-3 flex flex-wrap items-end gap-2" action="/obligations">
        <FilterSelect name="framework" labelText="Regulation" value={filters.framework} options={frameworks.map((f) => [f.key, f.name] as const)} />
        <FilterSelect name="type" labelText="Type" value={filters.type} options={OBLIGATION_TYPE_OPTIONS.map((o) => [o.id, o.name] as const)} />
        <FilterSelect name="due" labelText="Due" value={filters.due} options={[["OVERDUE", "Overdue"], ["DUE_SOON", "Due within 30 days"], ["NOT_SCHEDULED", "No due date set"]]} />
        <div className="min-w-56">
          <label className="label" htmlFor="f-q">Search</label>
          <input id="f-q" name="q" defaultValue={filters.q ?? ""} className="input" placeholder="Identifier or title" />
        </div>
        <button type="submit" className="btn">Filter</button>
        <Link className="link" href="/obligations">Clear</Link>
      </form>
      <Panel title="Obligations" actions={`${rows.length}${rows.length === 500 ? " (first 500)" : ""} shown`}>
        {rows.length === 0 ? (
          <EmptyState title={frameworks.length === 0 ? "No regulation has an active version" : "No obligations match"}>
            {frameworks.length === 0 && <>Add GDPR, the HIPAA Security Rule or the SEC cybersecurity disclosure rules in the <Link className="link" href="/frameworks">Framework Library</Link>.</>}
          </EmptyState>
        ) : (
          <table className="w-full border-collapse" data-testid="obligation-list">
            <thead>
              <tr>{["Regulation", "Requirement", "Regulator", "Type", "Owner", "Deadlines", "Approved mappings"].map((h) => <th key={h} scope="col" className="th">{h}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((o) => {
                const fw = o.requirement.frameworkVersion.framework;
                return (
                  <tr key={o.id} data-obligation={o.requirement.identifier}>
                    <td className="td">
                      {fw.name}
                      <span className="block text-xs text-muted">{fw.applicability ? label(fw.applicability.status) : "Applicability not decided"}</span>
                    </td>
                    <td className="td min-w-64">
                      <Link className="link font-mono text-xs" href={`/frameworks/${fw.key}/requirements/${o.requirement.id}`}>{o.requirement.identifier}</Link> {o.requirement.title}
                    </td>
                    <td className="td">{o.regulator}<span className="block text-xs text-muted">{o.jurisdiction}</span></td>
                    <td className="td">{label(o.obligationType)}</td>
                    <td className="td">{o.owner?.name ?? <span className="text-moderate">Not assigned</span>}</td>
                    <td className="td min-w-72">
                      {o.deadlines.length === 0 ? (
                        <span className="text-muted">None recorded</span>
                      ) : (
                        <ul className="space-y-1">
                          {o.deadlines.map((d) => (
                            <li key={d.id}>
                              {d.label}: {DEADLINE_KIND_LABEL[d.kind]}
                              {periodText(d.periodValue, d.periodUnit) && `, ${periodText(d.periodValue, d.periodUnit)}`}
                              {d.trigger && ` from ${d.trigger}`}
                              {d.nextDueOn && `, next due ${fmtDate(d.nextDueOn)}`}
                              {d.state && <span className={`ml-1 ${STATE[d.state]?.className ?? ""}`}>({STATE[d.state]?.text})</span>}
                            </li>
                          ))}
                        </ul>
                      )}
                    </td>
                    <td className="td tabular-nums">{o.requirement._count.mappings || <span className="text-muted">Not mapped</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Panel>
    </>
  );
}
