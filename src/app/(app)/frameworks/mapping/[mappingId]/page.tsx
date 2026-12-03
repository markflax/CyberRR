import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { MappingActions, MappingEditForm, MappingStepDecision } from "@/components/FrameworkForms";
import { EventsPanel } from "@/components/record/EventsPanel";
import { RecordHeader, RecordTabs, SummaryItem as Summary } from "@/components/record/RecordHeader";
import { Alert, Badge, EmptyState, Field, Panel, Prose, StatusBadge } from "@/components/ui";
import { fmtDate, fmtDateTime, label } from "@/lib/format";
import { COVERAGE_CLASS, COVERAGE_HELP, COVERAGE_LABEL, MAPPING_DISCLAIMER, VERSION_STATUS_LABEL } from "@/lib/frameworks";
import { currentTab } from "@/lib/record-tabs";
import { roleLabel } from "@/lib/roles";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { AppError } from "@/server/errors";
import { getMappingDetail, listMappingActivity, type MappingDetail } from "@/server/domains/framework/mapping";
import { MAPPING_TABS } from "../../tabs";

type Props = { params: Promise<{ mappingId: string }>; searchParams: Promise<{ tab?: string }> };

export const metadata: Metadata = { title: "Control mapping" };

export default async function MappingPage({ params, searchParams }: Props) {
  const { mappingId } = await params;
  const { tab: tabParam } = await searchParams;
  const ctx = await getContext();
  let detail: MappingDetail;
  try {
    detail = await getMappingDetail(ctx, mappingId);
  } catch (e) {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
  const { mapping: m } = detail;
  const req = m.requirement;
  const version = req.frameworkVersion;
  const framework = version.framework;
  const tab = currentTab(MAPPING_TABS, tabParam);
  return (
    <>
      <Breadcrumbs items={[{ label: "Framework Mapping", href: "/frameworks/mapping" }, { label: `${m.control.controlCode} → ${req.identifier}` }]} />
      <RecordHeader
        identifier={`${m.control.controlCode} → ${framework.name} ${req.identifier}`}
        testId="mapping-header"
        badges={<><StatusBadge value={m.status} /> <Badge className={COVERAGE_CLASS[m.coverage]}>{COVERAGE_LABEL[m.coverage]}</Badge></>}
        title={`${m.control.name} → ${req.title ?? req.identifier}`}
        summary={
          <>
            <Summary name="Control"><Link className="link" href={`/controls/${m.control.controlCode}`}>{m.control.controlCode}</Link></Summary>
            <Summary name="Framework">{framework.name} {version.label}</Summary>
            <Summary name="Requirement"><Link className="link" href={`/frameworks/${framework.key}/requirements/${req.id}`}>{req.identifier}</Link></Summary>
            <Summary name="Control owner">{m.control.owner?.name ?? <span className="text-moderate">No owner</span>}</Summary>
            <Summary name="Approved">{m.approvedAt ? fmtDate(m.approvedAt) : "Not approved"}</Summary>
          </>
        }
      />
      <Alert tone="info"><span data-testid="mapping-disclaimer">{MAPPING_DISCLAIMER}</span></Alert>
      {!detail.current && (
        <div className="mt-2">
          <Alert tone="warning">
            Version {version.label} of {framework.name} is {VERSION_STATUS_LABEL[version.status]?.toLowerCase()}. This mapping stays readable as a record of what was approved, and is not carried forward: map the control to the successor requirement in the active version.
            {req.successors.length > 0 && (
              <> Successor: {req.successors.map((s) => (s.toRequirement ? `${s.toRequirement.identifier} (${label(s.relation).toLowerCase()})` : "withdrawn")).join(", ")}.</>
            )}
          </Alert>
        </div>
      )}
      <div className="mt-3">
        <RecordTabs label="Mapping sections" tabs={MAPPING_TABS} current={tab} basePath={`/frameworks/mapping/${m.id}`} />
      </div>

      {tab === "overview" && (
        <div className="space-y-3">
          <Panel title="Mapping">
            <dl>
              <Field name="Coverage">{COVERAGE_LABEL[m.coverage]}<p className="text-xs text-muted">{COVERAGE_HELP[m.coverage]}</p></Field>
              <Field name="Rationale"><Prose>{m.rationale}</Prose></Field>
              <Field name="Status">{label(m.status)}</Field>
              <Field name="Created">{fmtDateTime(m.createdAt)} by {m.createdBy.name}</Field>
              <Field name="Last edited by">{m.lastEditedBy?.name ?? null}</Field>
              <Field name="Approved">{m.approvedAt ? `${fmtDateTime(m.approvedAt)} by ${m.approvedBy?.name ?? "unknown"}` : null}</Field>
              {m.retiredAt && <Field name="Retired">{fmtDateTime(m.retiredAt)} by {m.retiredBy?.name ?? "unknown"}: {m.retirementReason}</Field>}
            </dl>
            {detail.submissionIssues.length > 0 && (
              <div className="px-3 pb-2" data-testid="submission-issues">
                <p className="label">Before it can be submitted</p>
                <ul className="list-disc pl-5 text-moderate">{detail.submissionIssues.map((i) => <li key={i.path + i.message}>{i.message}</li>)}</ul>
              </div>
            )}
            {detail.can.edit && <MappingEditForm mappingId={m.id} coverage={m.coverage} rationale={m.rationale ?? ""} rowVersion={m.rowVersion} />}
            <MappingActions mappingId={m.id} rowVersion={m.rowVersion} can={detail.can} submitBlocked={detail.submissionIssues.length > 0} status={m.status} />
          </Panel>
          <Panel title="Requirement">
            <dl>
              <Field name="Identifier"><span className="font-mono">{req.identifier}</span></Field>
              <Field name="Title">{req.title}</Field>
              <Field name="Text">{req.description ? <Prose>{req.description}</Prose> : <span className="text-muted">Not held</span>}</Field>
            </dl>
          </Panel>
        </div>
      )}

      {tab === "workflow" && (
        <Panel title="Approval runs" actions={detail.definition ? `Routed with control mapping workflow version ${detail.definition.version}` : "No active approval workflow"}>
          {detail.runs.length === 0 ? (
            <EmptyState title="This mapping has not been submitted" />
          ) : (
            <div className="divide-y divide-line">
              {detail.runs.map((run) => (
                <section key={run.id} className="space-y-2 p-3" aria-label={`Approval run of ${fmtDateTime(run.submittedAt)}`}>
                  <p>
                    Record version {run.recordVersion.version} <StatusBadge value={run.status} /> · submitted by {run.submittedBy.name} on {fmtDateTime(run.submittedAt)}
                    {run.completedAt && ` · ended ${fmtDateTime(run.completedAt)}`} · workflow version {run.definitionVersion.version} · fingerprint{" "}
                    <span className="font-mono text-xs">{run.recordVersion.contentSha256.slice(0, 12)}</span>
                  </p>
                  {run.excludedYou && run.status === "IN_PROGRESS" && <p className="text-muted">You submitted or wrote this mapping, or own the control, so you cannot approve this run.</p>}
                  <table className="w-full border-collapse">
                    <thead>
                      <tr>{["Stage", "Step", "Who decides", "Status", "Due", "Decision"].map((h) => <th key={h} scope="col" className="th">{h}</th>)}</tr>
                    </thead>
                    <tbody>
                      {run.steps.map((s) => (
                        <tr key={s.id} data-step={s.key}>
                          <td className="td">{s.stageLabel}</td>
                          <td className="td">{s.label}</td>
                          <td className="td">{s.eligibleRoles.map(roleLabel).join(" or ")}</td>
                          <td className="td"><StatusBadge value={s.status} /></td>
                          <td className="td whitespace-nowrap">
                            {s.slaDueAt ? fmtDate(s.slaDueAt) : <span className="text-muted">No target</span>}
                            {s.overdue && <Badge className="ml-1 border-high/40 bg-high-bg text-high">Overdue, escalates to {s.escalationRoles.map(roleLabel).join(" or ") || "no one"}</Badge>}
                          </td>
                          <td className="td min-w-72">
                            {s.decision ? (
                              <div>
                                <p>
                                  {s.decision.decision === "APPROVE" ? "Approved" : "Returned"} by {s.decision.decidedBy.name}
                                  {s.decision.onBehalfOf && <> on behalf of {s.decision.onBehalfOf.name}, under a delegation,</>} on {fmtDateTime(s.decision.decidedAt)}
                                </p>
                                <p className="text-muted"><Prose>{s.decision.rationale}</Prose></p>
                              </div>
                            ) : s.status === "PENDING" && !s.blocker ? (
                              <MappingStepDecision
                                title={`${m.control.controlCode} → ${req.identifier}`}
                                onBehalfOf={s.onBehalfOfName}
                                step={{ id: s.id, label: s.label, recordVersionId: s.recordVersionId, version: run.recordVersion.version, sha256: s.contentSha256 }}
                              />
                            ) : s.status === "PENDING" && can(ctx, "framework.approveMapping") ? (
                              <span className="text-muted">{s.blocker}</span>
                            ) : (
                              <span className="text-muted">{s.status === "INVALIDATED" ? "Invalidated; no decision is needed" : "—"}</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>
              ))}
            </div>
          )}
        </Panel>
      )}

      {tab === "history" && <EventsPanel events={await listMappingActivity(ctx, m.id)} />}
    </>
  );
}
