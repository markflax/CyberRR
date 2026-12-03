import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { EventsPanel } from "@/components/record/EventsPanel";
import { RecordHeader, RecordTabs, SummaryItem as Summary } from "@/components/record/RecordHeader";
import { DependencyForm, RemediationProgress, RemoveDependencyButton } from "@/components/RemediationForms";
import { Alert, EmptyState, Field, Panel, Prose } from "@/components/ui";
import { ESTIMATE_NOTE } from "@/lib/findings";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { currentTab } from "@/lib/record-tabs";
import { getContext } from "@/server/auth/session";
import { AppError } from "@/server/errors";
import { allowedRemediationActions } from "@/server/domains/remediation/rules";
import { getRemediationDetail, listRemediationActivity, type RemediationDetail } from "@/server/domains/remediation/service";
import { DueDate, RemediationStatusBadge } from "../_components/RemediationPanel";
import { REMEDIATION_TABS } from "../tabs";

type Props = { params: Promise<{ actionNumber: string }>; searchParams: Promise<{ tab?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: (await params).actionNumber };
}

const NotRecorded = () => <span className="text-muted">Not recorded</span>;

function ParentLink({ detail }: { detail: RemediationDetail }) {
  const p = detail.parent;
  if (!p) return <NotRecorded />;
  if (!detail.parentVisible) return <span className="text-muted">A {p.kind} you cannot see</span>;
  return (
    <>
      <Link className="link font-mono text-xs" href={p.kind === "finding" ? `/findings/${p.number}?tab=remediation` : `/exceptions/${p.number}?tab=remediation`}>
        {p.number}
      </Link>{" "}
      {p.title}
    </>
  );
}

export default async function RemediationDetailPage({ params, searchParams }: Props) {
  const { actionNumber } = await params;
  const { tab: tabParam } = await searchParams;
  const ctx = await getContext();
  let detail: RemediationDetail;
  try {
    detail = await getRemediationDetail(ctx, actionNumber);
  } catch (e) {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
  const { action: a } = detail;
  const tab = currentTab(REMEDIATION_TABS, tabParam);
  const allowed = allowedRemediationActions(detail.facts);
  const parentCrumb = detail.parent?.kind === "exception" ? { label: "Remediation Plans", href: "/exceptions/remediation" } : { label: "Remediation Actions", href: "/remediation" };

  return (
    <>
      <Breadcrumbs items={[parentCrumb, { label: a.actionNumber }]} />
      <RecordHeader
        identifier={a.actionNumber}
        testId="remediation-header"
        badges={<RemediationStatusBadge status={a.status} />}
        title={a.title}
        summary={
          <>
            <Summary name={detail.parent?.kind === "exception" ? "Exception" : "Finding"}>
              <ParentLink detail={detail} />
            </Summary>
            <Summary name="Owner">{a.owner.name}</Summary>
            <Summary name="Due">
              <DueDate status={a.status} original={a.originalDueDate} current={a.currentDueDate} />
            </Summary>
            <Summary name="Original due date">{fmtDate(a.originalDueDate)}</Summary>
            <Summary name="Due date changes">{a.dueDateChanges.length}</Summary>
          </>
        }
        actions={
          <div className="flex flex-wrap items-start gap-2">
            {detail.can.manage && (
              <Link className="btn" href={`/remediation/${a.actionNumber}/edit`}>
                Edit action
              </Link>
            )}
          </div>
        }
      />
      <RecordTabs label="Remediation action sections" tabs={REMEDIATION_TABS} current={tab} basePath={`/remediation/${a.actionNumber}`} />

      {tab === "overview" && (
        <div className="space-y-3">
          {detail.facts.parentLocked && <Alert tone="info">The finding is closed, so this action can no longer change.</Alert>}
          <Panel title="Action">
            <dl>
              <Field name="Action">{a.title}</Field>
              <Field name="Description">{a.description ? <Prose>{a.description}</Prose> : <NotRecorded />}</Field>
              <Field name="Owner">{`${a.owner.name}${a.owner.title ? `, ${a.owner.title}` : ""}`}</Field>
              <Field name="Recorded by">{`${a.createdBy.name}, ${fmtDateTime(a.createdAt)}`}</Field>
              <Field name="Estimated cost">{a.estimatedCost === null ? <NotRecorded /> : `${a.estimatedCost.toFixed(2)} (estimate)`}</Field>
              <Field name="Estimated risk reduction">{a.estimatedRiskReduction ? `${a.estimatedRiskReduction} (estimate)` : <NotRecorded />}</Field>
            </dl>
            <p className="px-3 pb-3 text-xs text-muted">{ESTIMATE_NOTE}</p>
          </Panel>
          {allowed.length > 0 && (
            <Panel title="Next step">
              <div className="p-3">
                <RemediationProgress actionId={a.id} actionNumber={a.actionNumber} rowVersion={a.rowVersion} allowed={allowed} />
              </div>
            </Panel>
          )}
        </div>
      )}

      {tab === "dependencies" && (
        <div className="space-y-3">
          <Panel title="Depends on" actions={detail.dependsOn.hidden > 0 ? `${detail.dependsOn.hidden} more you cannot see` : undefined}>
            {detail.dependsOn.rows.length === 0 ? (
              <EmptyState title="No prerequisites">This action does not wait for another action.</EmptyState>
            ) : (
              <ul className="divide-y divide-line">
                {detail.dependsOn.rows.map((d) => (
                  <li key={d.id} className="flex items-center gap-3 px-3 py-2">
                    <Link className="link font-mono text-xs" href={`/remediation/${d.dependsOn.actionNumber}`}>
                      {d.dependsOn.actionNumber}
                    </Link>
                    <span className="flex-1">{d.dependsOn.title}</span>
                    <RemediationStatusBadge status={d.dependsOn.status} />
                    {detail.can.manage && <RemoveDependencyButton actionId={a.id} dependencyId={d.id} name={d.dependsOn.actionNumber} />}
                  </li>
                ))}
              </ul>
            )}
            {detail.can.manage && <DependencyForm actionId={a.id} />}
            <p className="px-3 pb-3 text-xs text-muted">Completion cannot be reported while a prerequisite is unfinished. A dependency that would form a cycle is refused.</p>
          </Panel>
          <Panel title="Required by" actions={detail.requiredBy.hidden > 0 ? `${detail.requiredBy.hidden} more you cannot see` : undefined}>
            {detail.requiredBy.rows.length === 0 ? (
              <EmptyState title="No dependent actions">No other action waits for this one.</EmptyState>
            ) : (
              <ul className="divide-y divide-line">
                {detail.requiredBy.rows.map((d) => (
                  <li key={d.id} className="flex items-center gap-3 px-3 py-2">
                    <Link className="link font-mono text-xs" href={`/remediation/${d.action.actionNumber}`}>
                      {d.action.actionNumber}
                    </Link>
                    <span className="flex-1">{d.action.title}</span>
                    <RemediationStatusBadge status={d.action.status} />
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      )}

      {tab === "workflow" && (
        <div className="space-y-3">
          <Panel title="Progress">
            <dl>
              <Field name="Started">{a.startedAt ? fmtDateTime(a.startedAt) : <span className="text-muted">Not started</span>}</Field>
              <Field name="Completion reported">
                {a.completedAt ? `${fmtDateTime(a.completedAt)} by ${a.completedBy?.name ?? "a former user"}` : <span className="text-muted">Not reported</span>}
              </Field>
              <Field name="What was done">{a.completionSummary ? <Prose>{a.completionSummary}</Prose> : <NotRecorded />}</Field>
              <Field name="Evidence">{a.completionEvidence ?? <NotRecorded />}</Field>
              <Field name="Validated">
                {a.validatedAt ? `${fmtDateTime(a.validatedAt)} by ${a.validatedBy?.name ?? "a former user"}` : <span className="text-muted">Not validated</span>}
              </Field>
              <Field name="Validation notes">{a.validationNotes ? <Prose>{a.validationNotes}</Prose> : <NotRecorded />}</Field>
              {a.status === "CANCELLED" && <Field name="Cancellation reason">{a.cancellationReason}</Field>}
            </dl>
            <p className="px-3 pb-3 text-xs text-muted">The owner reports completion; someone who neither owns the action nor reported it validates it. Validating an action does not change any risk rating.</p>
          </Panel>
          <Panel title="Due date history" actions={`Original due date ${fmtDate(a.originalDueDate)}`}>
            {a.dueDateChanges.length === 0 ? (
              <EmptyState title="No changes">The due date has not changed.</EmptyState>
            ) : (
              <table className="w-full border-collapse">
                <thead>
                  <tr>
                    {["Changed", "From", "To", "Reason", "By"].map((h) => (
                      <th key={h} scope="col" className="th">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {a.dueDateChanges.map((c) => (
                    <tr key={c.id}>
                      <td className="td whitespace-nowrap">{fmtDateTime(c.changedAt)}</td>
                      <td className="td whitespace-nowrap">{fmtDate(c.previousDueDate)}</td>
                      <td className="td whitespace-nowrap">{fmtDate(c.newDueDate)}</td>
                      <td className="td">{c.reason}</td>
                      <td className="td whitespace-nowrap">{c.changedBy.name}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Panel>
        </div>
      )}

      {tab === "history" && <EventsPanel events={await listRemediationActivity(ctx, a.id)} />}
    </>
  );
}
