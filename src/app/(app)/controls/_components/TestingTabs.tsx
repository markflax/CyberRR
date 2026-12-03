import Link from "next/link";
import { RetirePlanButton } from "@/components/ControlTestForms";
import { Alert, Badge, EffectivenessBadge, EmptyState, Field, Panel, Prose, StatusBadge } from "@/components/ui";
import { CLASSIFICATION_LABEL, DUE_STATE_LABEL, ROLLUP_NOTE, TEST_STATUS_LABEL } from "@/lib/controltests";
import { fmtDate, label, RATING_CLASS } from "@/lib/format";
import { can, type RequestContext } from "@/server/authz/authorize";
import { getControlTesting, visibleDeficiency } from "@/server/domains/controltest/service";
import { listDeficiencies } from "@/server/domains/finding/deficiency";

const DUE_CLASS: Record<string, string> = { OVERDUE: RATING_CLASS.CRITICAL, DUE_SOON: RATING_CLASS.MODERATE, SCHEDULED: "border-line bg-surface-2 text-fg" };

export function DueBadge({ state }: { state: string }) {
  return <Badge className={DUE_CLASS[state] ?? "border-line bg-surface-2 text-fg"}>{DUE_STATE_LABEL[state] ?? label(state)}</Badge>;
}

/** The Testing tab of a control: plan, schedule, newest reviewed result and tests. */
export async function ControlTestingTab({ ctx, controlId, controlCode }: { ctx: RequestContext; controlId: string; controlCode: string }) {
  const t = await getControlTesting(ctx, controlId);
  const plan = t.schedule?.plan ?? null;
  return (
    <div className="space-y-3">
      <Panel
        title="Test plan"
        actions={
          t.can.plan && (
            <span className="flex flex-wrap gap-2">
              <Link className="btn h-7" href={`/controls/${controlCode}/plan`}>
                {plan ? "Edit plan" : "Create a test plan"}
              </Link>
              {plan && <RetirePlanButton planId={plan.id} rowVersion={plan.rowVersion} />}
            </span>
          )
        }
      >
        {plan && t.schedule ? (
          <dl>
            <Field name="Frequency">{label(plan.frequency)}</Field>
            <Field name="Next test due">
              {fmtDate(t.schedule.due)} <DueBadge state={t.schedule.state} />
            </Field>
            <Field name="Tests">{[plan.testsDesign && "Design", plan.testsOperating && "Operation"].filter(Boolean).join(" and ")}</Field>
            <Field name="Procedure">
              <Prose>{plan.procedure}</Prose>
            </Field>
            <Field name="Population">{plan.population ?? <span className="text-muted">Not recorded</span>}</Field>
            <Field name="Sampling">{[plan.samplingMethod, plan.sampleSize ? `sample of ${plan.sampleSize}` : null].filter(Boolean).join(", ") || <span className="text-muted">Not recorded</span>}</Field>
            <Field name="Usual tester">{plan.tester?.name ?? <span className="text-muted">Not assigned</span>}</Field>
          </dl>
        ) : (
          <EmptyState title="No test plan">
            {t.retiredPlans > 0 ? `${t.retiredPlans} retired plan${t.retiredPlans === 1 ? "" : "s"}. ` : ""}Without a plan no test falls due, so the control is not counted as overdue. It is counted as having no plan.
          </EmptyState>
        )}
      </Panel>

      <Panel title="Newest reviewed result" actions={t.openDeficiencies > 0 ? `${t.openDeficiencies} open deficienc${t.openDeficiencies === 1 ? "y" : "ies"}` : undefined}>
        {t.latest ? (
          <dl>
            <Field name="Test">
              <Link className="link font-mono text-xs" href={`/controls/tests/${t.latest.testNumber}`}>
                {t.latest.testNumber}
              </Link>{" "}
              reviewed {fmtDate(t.latest.reviewedAt)}, period ending {fmtDate(t.latest.periodEnd)}
            </Field>
            <Field name="Design">
              <EffectivenessBadge value={t.latest.design} />
            </Field>
            <Field name="Operation">
              <EffectivenessBadge value={t.latest.operating} />
            </Field>
            <Field name="Overall (project rule)">
              <EffectivenessBadge value={t.latest.overall} />
            </Field>
          </dl>
        ) : (
          <EmptyState title="Not tested">No reviewed test of this control yet. Not tested is not the same as effective.</EmptyState>
        )}
        <p className="px-3 pb-3 text-xs text-muted">{ROLLUP_NOTE}</p>
      </Panel>

      <Panel
        title="Tests"
        actions={
          t.can.test ? (
            <Link className="btn btn-primary h-7" href={`/controls/tests/new?control=${controlCode}`}>
              Record a test
            </Link>
          ) : t.can.operatesControl ? (
            "You operate this control, so you cannot test it."
          ) : undefined
        }
      >
        {t.tests.length === 0 ? (
          <EmptyState title="No tests recorded">Tests of this control appear here.</EmptyState>
        ) : (
          <table className="w-full border-collapse">
            <thead>
              <tr>
                {["Test", "Status", "Period", "Design", "Operation", "Tester", "Reviewer", "Deficiency"].map((h) => (
                  <th key={h} scope="col" className="th">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {t.tests.map((x) => {
                const deficiency = visibleDeficiency(ctx, x.result);
                return (
                  <tr key={x.id}>
                    <td className="td font-mono text-xs">
                      <Link className="link" href={`/controls/tests/${x.testNumber}`}>
                        {x.testNumber}
                      </Link>
                    </td>
                    <td className="td">{TEST_STATUS_LABEL[x.status] ?? x.status}</td>
                    <td className="td whitespace-nowrap">
                      {fmtDate(x.periodStart)} to {fmtDate(x.periodEnd)}
                    </td>
                    <td className="td">
                      <EffectivenessBadge value={x.designConclusion} />
                    </td>
                    <td className="td">
                      <EffectivenessBadge value={x.operatingConclusion} />
                    </td>
                    <td className="td">{x.tester.name}</td>
                    <td className="td">{x.reviewer?.name ?? <span className="text-muted">Not reviewed</span>}</td>
                    <td className="td font-mono text-xs">
                      {deficiency ? (
                        <Link className="link" href={`/findings/${deficiency}`}>
                          {deficiency}
                        </Link>
                      ) : (
                        <span className="text-muted">None</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Panel>
    </div>
  );
}

/** The Deficiencies tab of a control: its control deficiencies the caller can see. */
export async function ControlDeficienciesTab({ ctx, controlCode }: { ctx: RequestContext; controlCode: string }) {
  if (!can(ctx, "finding.view")) return <Alert tone="info">Your role does not include viewing findings, so this control&apos;s deficiencies are not shown.</Alert>;
  const { rows } = await listDeficiencies(ctx, { controlCode, pageSize: 100 });
  return (
    <Panel title="Control deficiencies" actions={<Link className="link" href={`/controls/deficiencies?controlCode=${controlCode}`}>Open in the deficiency register</Link>}>
      {rows.length === 0 ? (
        <EmptyState title="No deficiencies you can see">A reviewed test that finds the control not effective records a deficiency here.</EmptyState>
      ) : (
        <table className="w-full border-collapse">
          <thead>
            <tr>
              {["Deficiency", "Severity", "Status", "Classification", "Retest", "Owner"].map((h) => (
                <th key={h} scope="col" className="th">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((d) => (
              <tr key={d.id}>
                <td className="td">
                  <Link className="link font-mono text-xs" href={`/findings/${d.findingNumber}`}>
                    {d.findingNumber}
                  </Link>{" "}
                  {d.title}
                </td>
                <td className="td">
                  <Badge className={RATING_CLASS[d.severity]}>{label(d.severity)}</Badge>
                </td>
                <td className="td">
                  <StatusBadge value={d.status} />
                </td>
                <td className="td">{d.deficiency?.finalClassification ? CLASSIFICATION_LABEL[d.deficiency.finalClassification] : <span className="text-muted">Not finalized</span>}</td>
                <td className="td">{retestText(d.deficiency)}</td>
                <td className="td">{d.owner?.name ?? <span className="text-muted">No owner</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}

export function retestText(d: { retestRequired: boolean; retestTest: { testNumber: string } | null } | null) {
  if (!d) return "";
  if (!d.retestRequired) return "Not required";
  return d.retestTest ? `Passed (${d.retestTest.testNumber})` : "Awaiting retest";
}
