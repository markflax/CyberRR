import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { EventsPanel } from "@/components/record/EventsPanel";
import { RecordHeader, RecordTabs, SummaryItem as Summary } from "@/components/record/RecordHeader";
import { ArchiveForm, CloneForm, NewVersionButton, TemplateEditForm, TemplateStepDecision, VersionWithdrawForm } from "@/components/TemplateForms";
import { Alert, Badge, EmptyState, Field, Panel, Prose, StatusBadge } from "@/components/ui";
import { ASSESSMENT_TYPE_LABEL, STARTER_LABEL, TEMPLATE_STATUS_LABEL, TEMPLATE_VERSION_STATUS_LABEL } from "@/lib/assessment-templates";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { currentTab } from "@/lib/record-tabs";
import { roleLabel } from "@/lib/roles";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { AppError } from "@/server/errors";
import { getTemplateDetail, listTemplateActivity, type TemplateDetail } from "@/server/domains/assessmenttemplate/service";
import { TEMPLATE_TABS } from "../tabs";

type Props = { params: Promise<{ templateNumber: string }>; searchParams: Promise<{ tab?: string }> };

export const metadata: Metadata = { title: "Assessment template" };

export default async function TemplatePage({ params, searchParams }: Props) {
  const { templateNumber } = await params;
  const { tab: tabParam } = await searchParams;
  const ctx = await getContext();
  let detail: TemplateDetail;
  try {
    detail = await getTemplateDetail(ctx, templateNumber);
  } catch (e) {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
  const { template: t, published, open } = detail;
  const tab = currentTab(TEMPLATE_TABS, tabParam);
  const base = `/assessments/templates/${t.templateNumber}`;
  return (
    <>
      <Breadcrumbs items={[{ label: "Assessment Templates", href: "/assessments/templates" }, { label: t.templateNumber }]} />
      <RecordHeader
        identifier={t.templateNumber}
        testId="template-header"
        badges={
          <>
            <StatusBadge value={TEMPLATE_STATUS_LABEL[t.status]} />
            {detail.starterLabel && <Badge className="border-moderate/40 bg-moderate-bg text-moderate">{STARTER_LABEL}</Badge>}
          </>
        }
        title={t.name}
        subtitle={ASSESSMENT_TYPE_LABEL[t.assessmentType]}
        summary={
          <>
            <Summary name="Published version">{published ? `Version ${published.version}, ${fmtDate(published.publishedAt)}` : "Not yet published"}</Summary>
            <Summary name="Open version">{open ? `Version ${open.version}, ${TEMPLATE_VERSION_STATUS_LABEL[open.status].toLowerCase()}` : "None"}</Summary>
            <Summary name="Versions">{detail.versions.length}</Summary>
            <Summary name="Clones">{detail.clones.length}</Summary>
          </>
        }
        actions={
          <div className="flex flex-wrap gap-2">
            {published && <Link className="btn" href={`${base}/versions/${published.version}`}>View version {published.version}</Link>}
            {published && <Link className="btn" href={`${base}/versions/${published.version}/preview`}>Preview version {published.version}</Link>}
            {open && detail.can.manage && <Link className="btn btn-primary" href={`/assessments/builder/${open.id}`}>Open version {open.version} in the builder</Link>}
          </div>
        }
      />
      {t.status === "ARCHIVED" && (
        <Alert tone="warning">
          Archived {fmtDateTime(t.archivedAt)} by {t.archivedBy?.name ?? "unknown"}: {t.archiveReason}. Its versions stay readable and a published one can still be cloned.
        </Alert>
      )}
      {detail.starterLabel && (
        <Alert tone="info">This template began as a starter template written for this application. Review and adapt it before relying on it.</Alert>
      )}
      <div className="mt-3">
        <RecordTabs label="Template sections" tabs={TEMPLATE_TABS} current={tab} basePath={base} />
      </div>

      {tab === "overview" && (
        <div className="space-y-3">
          <Panel title="Template">
            <dl>
              <Field name="Description"><Prose>{t.description}</Prose></Field>
              <Field name="Assessment type">{ASSESSMENT_TYPE_LABEL[t.assessmentType]}</Field>
              <Field name="Created">{fmtDateTime(t.createdAt)} by {t.createdBy?.name ?? "unknown"}</Field>
              <Field name="Cloned from">
                {detail.clonedFrom ? (
                  <Link className="link" href={`/assessments/templates/${detail.clonedFrom.template.templateNumber}/versions/${detail.clonedFrom.version}`}>
                    {detail.clonedFrom.template.templateNumber} {detail.clonedFrom.template.name}, version {detail.clonedFrom.version}
                  </Link>
                ) : t.starterKey ? (
                  <span>Starter template</span>
                ) : (
                  <span className="text-muted">Created from scratch</span>
                )}
              </Field>
            </dl>
            {detail.can.manage && <TemplateEditForm templateId={t.id} name={t.name} description={t.description} assessmentType={t.assessmentType} rowVersion={t.rowVersion} />}
          </Panel>
          {detail.can.manage && (
            <Panel title="New version">
              <div className="p-3">
                {detail.can.newVersion ? (
                  <NewVersionButton templateId={t.id} rowVersion={t.rowVersion} />
                ) : (
                  <p className="text-muted">{detail.can.newVersionRefusal}</p>
                )}
              </div>
            </Panel>
          )}
          {detail.can.clone && published && (
            <Panel title={`Clone version ${published.version}`}>
              <CloneForm versionId={published.id} defaultName={`${t.name} (copy)`} />
            </Panel>
          )}
          <Panel title="Clones of this template">
            {detail.clones.length === 0 ? (
              <EmptyState title="Not cloned" />
            ) : (
              <ul className="divide-y divide-line" data-testid="template-clones">
                {detail.clones.map((c) => (
                  <li key={c.id} className="px-3 py-2">
                    <Link className="link font-mono" href={`/assessments/templates/${c.templateNumber}`}>{c.templateNumber}</Link> {c.name}, from version {c.clonedFromVersion?.version}, by {c.createdBy.name} on {fmtDate(c.createdAt)}
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          {detail.can.archive && (
            <Panel title="Archive">
              <ArchiveForm templateId={t.id} rowVersion={t.rowVersion} />
            </Panel>
          )}
        </div>
      )}

      {tab === "versions" && (
        <Panel title="Versions" actions="A published version never changes. Starting a new version copies the latest one into a draft.">
          <table className="w-full border-collapse" data-testid="template-versions">
            <thead>
              <tr>{["Version", "Status", "Sections", "Questions", "Change summary", "Started by", "Published", "Fingerprint", ""].map((h, i) => <th key={h || i} scope="col" className="th">{h}</th>)}</tr>
            </thead>
            <tbody>
              {detail.versions.map((v) => (
                <tr key={v.id} data-version={v.version}>
                  <td className="td"><Link className="link" href={`${base}/versions/${v.version}`}>Version {v.version}</Link></td>
                  <td className="td"><StatusBadge value={TEMPLATE_VERSION_STATUS_LABEL[v.status]} /></td>
                  <td className="td tabular-nums">{v.sections}</td>
                  <td className="td tabular-nums">{v.questions}</td>
                  <td className="td min-w-56">{v.changeSummary ?? <span className="text-muted">Not written</span>}</td>
                  <td className="td">{v.createdBy.name}, {fmtDate(v.createdAt)}</td>
                  <td className="td">{v.publishedAt ? `${fmtDate(v.publishedAt)}, approved by ${v.publishedBy?.name ?? "unknown"}` : <span className="text-muted">—</span>}</td>
                  <td className="td font-mono text-xs">{v.contentSha256?.slice(0, 12) ?? <span className="text-muted">—</span>}</td>
                  <td className="td">
                    <span className="flex gap-2">
                      <Link className="link" href={`${base}/versions/${v.version}/preview`}>Preview</Link>
                      {detail.can.manage && (v.status === "DRAFT" || v.status === "IN_REVIEW") && <Link className="link" href={`/assessments/builder/${v.id}`}>Builder</Link>}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      )}

      {tab === "approval" && (
        <div className="space-y-3">
          {detail.can.withdraw && open && (
            <Panel title={`Version ${open.version} is in review`}>
              <div className="p-3">
                <VersionWithdrawForm versionId={open.id} rowVersion={open.rowVersion} />
              </div>
            </Panel>
          )}
          <Panel title="Publication approval runs">
            {detail.runs.length === 0 ? (
              <EmptyState title="No version has been submitted" />
            ) : (
              <div className="divide-y divide-line">
                {detail.runs.map((run) => (
                  <section key={run.id} className="space-y-2 p-3" aria-label={`Approval run of ${fmtDateTime(run.submittedAt)}`}>
                    <p>
                      Version {run.templateVersion?.version} · record version {run.recordVersion.version} <StatusBadge value={run.status} /> · submitted by {run.submittedBy.name} on {fmtDateTime(run.submittedAt)}
                      {run.completedAt && ` · ended ${fmtDateTime(run.completedAt)}`} · workflow version {run.definitionVersion.version} · fingerprint{" "}
                      <span className="font-mono text-xs">{run.recordVersion.contentSha256.slice(0, 12)}</span>
                    </p>
                    {run.excludedYou && run.status === "IN_PROGRESS" && <p className="text-muted">You submitted or edited this version, so you cannot approve it.</p>}
                    <table className="w-full border-collapse">
                      <thead>
                        <tr>{["Stage", "Step", "Who decides", "Status", "Due", "Decision"].map((h) => <th key={h} scope="col" className="th">{h}</th>)}</tr>
                      </thead>
                      <tbody>
                        {run.steps.map((st) => (
                          <tr key={st.id} data-step={st.key}>
                            <td className="td">{st.stageLabel}</td>
                            <td className="td">{st.label}</td>
                            <td className="td">{st.eligibleRoles.map(roleLabel).join(" or ")}</td>
                            <td className="td"><StatusBadge value={st.status} /></td>
                            <td className="td whitespace-nowrap">
                              {st.slaDueAt ? fmtDate(st.slaDueAt) : <span className="text-muted">No target</span>}
                              {st.overdue && <Badge className="ml-1 border-high/40 bg-high-bg text-high">Overdue, escalates to {st.escalationRoles.map(roleLabel).join(" or ") || "no one"}</Badge>}
                            </td>
                            <td className="td min-w-72">
                              {st.decision ? (
                                <div>
                                  <p>
                                    {st.decision.decision === "APPROVE" ? "Approved" : "Returned"} by {st.decision.decidedBy.name}
                                    {st.decision.onBehalfOf && <> on behalf of {st.decision.onBehalfOf.name}, under a delegation,</>} on {fmtDateTime(st.decision.decidedAt)}
                                  </p>
                                  <p className="text-muted"><Prose>{st.decision.rationale}</Prose></p>
                                </div>
                              ) : st.status === "PENDING" && !st.blocker ? (
                                <div className="space-y-2">
                                  {run.templateVersion && <Link className="link" href={`${base}/versions/${run.templateVersion.version}`}>Review version {run.templateVersion.version}</Link>}
                                  <TemplateStepDecision title={`${t.templateNumber} version ${run.templateVersion?.version ?? ""}`} onBehalfOf={st.onBehalfOfName} step={{ id: st.id, label: st.label, recordVersionId: st.recordVersionId, version: run.recordVersion.version, sha256: st.contentSha256 }} />
                                </div>
                              ) : st.status === "PENDING" && can(ctx, "template.approve") ? (
                                <span className="text-muted">{st.blocker}</span>
                              ) : (
                                <span className="text-muted">{st.status === "INVALIDATED" ? "Invalidated; no decision is needed" : "—"}</span>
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
        </div>
      )}

      {tab === "history" && <EventsPanel events={await listTemplateActivity(ctx, t.templateNumber)} />}
    </>
  );
}
