import type { Metadata } from "next";
import Link from "next/link";
import { DueBadge } from "@/app/(app)/controls/_components/TestingTabs";
import { Alert, Badge, EffectivenessBadge, EmptyState, PageHeader, Panel } from "@/components/ui";
import { designationLabel } from "@/lib/controls";
import { CLASSIFICATION_LABEL, ROLLUP_NOTE } from "@/lib/controltests";
import { fmtDate, label } from "@/lib/format";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { getTestingOverview } from "@/server/domains/controltest/service";
import { deficiencyCounts } from "@/server/domains/finding/deficiency";

export const metadata: Metadata = { title: "Controls overview" };

function Count({ name, value, href, hint }: { name: string; value: number; href?: string; hint?: string }) {
  return (
    <div className="panel p-3">
      <p className="text-xs text-muted">{name}</p>
      <p className="text-2xl font-semibold tabular-nums">{href ? <Link className="hover:underline" href={href}>{value}</Link> : value}</p>
      {hint && <p className="text-xs text-muted">{hint}</p>}
    </div>
  );
}

export default async function ControlsOverviewPage() {
  const ctx = await getContext();
  if (!can(ctx, "control.view")) return <Alert tone="error">Your role does not include viewing the control library.</Alert>;
  const [o, deficiencies] = await Promise.all([getTestingOverview(ctx), deficiencyCounts(ctx)]);
  const { counts } = o;
  return (
    <>
      <PageHeader
        title="Controls overview"
        description="Where each control stands on testing: its plan, when the next test is due, and the design and operating results of its newest independently reviewed test, shown separately. A control that has never been tested is counted as not tested, never as effective."
      />
      <p className="mb-3 text-xs text-muted">{ROLLUP_NOTE}</p>

      <section aria-label="Testing schedule" className="mb-3 grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Count name="Controls in use" value={counts.controls} />
        <Count name="With a test plan" value={counts.withPlan} />
        <Count name="Without a test plan" value={counts.withoutPlan} hint="No test falls due" />
        <Count name="Tests overdue" value={counts.overdue} />
        <Count name="Due within 30 days" value={counts.dueSoon} />
        <Count name="Awaiting review" value={counts.pendingReview} href="/controls/tests?status=PENDING_REVIEW" />
      </section>

      <section aria-label="Newest reviewed results" className="mb-3 grid gap-3 lg:grid-cols-2">
        <Panel title="Design (newest reviewed test)">
          <dl className="grid grid-cols-4 gap-2 p-3 text-sm">
            <div><dt className="text-muted">Effective</dt><dd className="text-xl tabular-nums">{counts.design.EFFECTIVE}</dd></div>
            <div><dt className="text-muted">Partially effective</dt><dd className="text-xl tabular-nums">{counts.design.PARTIALLY_EFFECTIVE}</dd></div>
            <div><dt className="text-muted">Ineffective</dt><dd className="text-xl tabular-nums">{counts.design.INEFFECTIVE}</dd></div>
            <div><dt className="text-muted">Not tested</dt><dd className="text-xl tabular-nums">{counts.designNotTested}</dd></div>
          </dl>
        </Panel>
        <Panel title="Operation (newest reviewed test)">
          <dl className="grid grid-cols-4 gap-2 p-3 text-sm">
            <div><dt className="text-muted">Effective</dt><dd className="text-xl tabular-nums">{counts.operating.EFFECTIVE}</dd></div>
            <div><dt className="text-muted">Partially effective</dt><dd className="text-xl tabular-nums">{counts.operating.PARTIALLY_EFFECTIVE}</dd></div>
            <div><dt className="text-muted">Ineffective</dt><dd className="text-xl tabular-nums">{counts.operating.INEFFECTIVE}</dd></div>
            <div><dt className="text-muted">Not tested</dt><dd className="text-xl tabular-nums">{counts.operatingNotTested}</dd></div>
          </dl>
        </Panel>
      </section>

      {deficiencies ? (
        <section aria-label="Open control deficiencies" className="mb-3 grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <Count name="Open deficiencies" value={deficiencies.total} href="/controls/deficiencies?notClosed=1" />
          <Count name="Not yet classified" value={deficiencies.unclassified} href="/controls/deficiencies?notClosed=1&unclassified=1" />
          <Count name="Awaiting retest" value={deficiencies.retestPending} href="/controls/deficiencies?retestPending=1" />
          {(["DEFICIENCY", "SIGNIFICANT_DEFICIENCY", "MATERIAL_WEAKNESS"] as const).map((c) => (
            <Count key={c} name={CLASSIFICATION_LABEL[c] ?? c} value={deficiencies.byClass[c]} hint="Open, final classification" />
          ))}
        </section>
      ) : (
        <Alert tone="info">Deficiency counts are not shown: your role does not include viewing findings.</Alert>
      )}

      <Panel title="Controls">
        {o.rows.length === 0 ? (
          <EmptyState title="No controls in use">Controls appear here once they are in the library.</EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  {["Control", "Key", "SOX", "Plan", "Next test due", "Design", "Operation", "Overall (project rule)", "Newest test", "Open deficiencies"].map((h) => (
                    <th key={h} scope="col" className="th">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {o.rows.map((r) => (
                  <tr key={r.id}>
                    <td className="td min-w-56">
                      <Link className="link font-mono text-xs" href={`/controls/${r.controlCode}?tab=testing`}>
                        {r.controlCode}
                      </Link>{" "}
                      {r.name}
                    </td>
                    <td className="td">{designationLabel(r.keyControl)}</td>
                    <td className="td">{designationLabel(r.soxRelevant)}</td>
                    <td className="td whitespace-nowrap">{r.schedule ? label(r.schedule.plan.frequency) : <span className="text-muted">No plan</span>}</td>
                    <td className="td whitespace-nowrap">
                      {r.schedule ? (
                        <>
                          {fmtDate(r.schedule.due)} <DueBadge state={r.schedule.state} />
                        </>
                      ) : (
                        <span className="text-muted">Not scheduled</span>
                      )}
                    </td>
                    <td className="td">
                      <EffectivenessBadge value={r.latest?.design} />
                    </td>
                    <td className="td">
                      <EffectivenessBadge value={r.latest?.operating} />
                    </td>
                    <td className="td">
                      <EffectivenessBadge value={r.latest?.overall} />
                    </td>
                    <td className="td whitespace-nowrap font-mono text-xs">
                      {r.latest ? (
                        <Link className="link" href={`/controls/tests/${r.latest.testNumber}`}>
                          {r.latest.testNumber}
                        </Link>
                      ) : (
                        <span className="text-muted">Never tested</span>
                      )}
                    </td>
                    <td className="td tabular-nums">{r.openDeficiencies > 0 ? <Badge className="bg-critical-bg text-critical border-critical/40">{r.openDeficiencies}</Badge> : 0}</td>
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
