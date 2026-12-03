import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { EventsPanel } from "@/components/record/EventsPanel";
import { RecordHeader, RecordTabs, SummaryItem as Summary } from "@/components/record/RecordHeader";
import { SoaAttestForm, SoaEditForm, SoaStepDecision, SoaSubmitButton, SoaWithdrawForm } from "@/components/SoaForms";
import { Alert, Badge, EmptyState, Field, Panel, Prose, StatusBadge } from "@/components/ui";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { LICENCE_LABEL } from "@/lib/frameworks";
import { currentTab } from "@/lib/record-tabs";
import { roleLabel } from "@/lib/roles";
import { SOA_APPLICABILITY_LABEL, SOA_DISCLAIMER, SOA_IMPLEMENTATION_LABEL, SOA_LICENSED_TEXT_NOTE, SOA_STATUS_LABEL } from "@/lib/soa";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { AppError } from "@/server/errors";
import { getSoaDetail, listSoaActivity, type SoaDetail } from "@/server/domains/soa/service";
import { SOA_TABS } from "../tabs";

type Props = { params: Promise<{ soaId: string }>; searchParams: Promise<{ tab?: string }> };

export const metadata: Metadata = { title: "Statement of Applicability" };

const withHidden = (n: number, hidden: number) => (hidden ? `${n} (+${hidden} not visible to you)` : String(n));

export default async function SoaPage({ params, searchParams }: Props) {
  const { soaId } = await params;
  const { tab: tabParam } = await searchParams;
  const ctx = await getContext();
  let detail: SoaDetail;
  try {
    detail = await getSoaDetail(ctx, soaId);
  } catch (e) {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
  const { soa: s, counts } = detail;
  const version = s.frameworkVersion;
  const tab = currentTab(SOA_TABS, tabParam);
  const latest = detail.publications[0] ?? null;
  const base = `/soa/${s.id}`;
  return (
    <>
      <Breadcrumbs items={[{ label: "Statement of Applicability", href: "/soa" }, { label: s.title }]} />
      <RecordHeader
        identifier={`${version.framework.name} ${version.label}`}
        testId="soa-header"
        badges={<StatusBadge value={SOA_STATUS_LABEL[s.status]} />}
        title={s.title}
        subtitle={s.scopeStatement}
        summary={
          <>
            <Summary name="Entries">{counts.total}</Summary>
            <Summary name="Not decided">{counts.undecided ? <span className="text-moderate">{counts.undecided}</span> : 0}</Summary>
            <Summary name="Applicable">{counts.applicable}</Summary>
            <Summary name="Not applicable">{counts.notApplicable}</Summary>
            <Summary name="Licensed text">{detail.licensedText === "included" ? "Included" : "Left out"}</Summary>
            <Summary name="Latest published">{latest ? `Version ${latest.version}, ${fmtDate(latest.publishedAt)}` : "Not yet published"}</Summary>
          </>
        }
        actions={
          detail.can.export && (
            <div className="flex flex-wrap gap-2">
              {latest && <a className="btn" href={`/api/v1/soa/${s.id}/export?version=${latest.version}`}>Export version {latest.version} (CSV)</a>}
              {latest && <a className="btn" href={`/soa/${s.id}/print?version=${latest.version}`}>Print version {latest.version}</a>}
              <a className="btn" href={`/api/v1/soa/${s.id}/export`}>Export working copy (CSV)</a>
              <a className="btn" href={`/soa/${s.id}/print`}>Print working copy</a>
            </div>
          )
        }
      />
      <Alert tone="info"><span data-testid="soa-disclaimer">{SOA_DISCLAIMER}</span></Alert>
      {detail.licensedText === "excluded" && detail.licensed && (
        <div className="mt-2"><Alert tone="warning">{SOA_LICENSED_TEXT_NOTE}</Alert></div>
      )}
      {s.status === "IN_REVIEW" && (
        <div className="mt-2"><Alert tone="info">This statement is in review. Its entries cannot be changed until it is approved, returned or withdrawn.</Alert></div>
      )}
      <div className="mt-3">
        <RecordTabs label="Statement sections" tabs={SOA_TABS} current={tab} basePath={base} />
      </div>

      {tab === "overview" && (
        <div className="space-y-3">
          <Panel title="Statement">
            <dl>
              <Field name="Framework">
                {version.framework.name} {version.label} · {LICENCE_LABEL[version.licenceType]}
                {version.framework.publisher && <span className="text-muted"> · {version.framework.publisher}</span>}
              </Field>
              <Field name="Scope"><Prose>{s.scopeStatement}</Prose></Field>
              <Field name="Licence attestation">
                {s.licenceAttestation ? (
                  <>
                    <Prose>{s.licenceAttestation}</Prose>
                    <p className="text-xs text-muted">Recorded {fmtDateTime(s.licenceAttestedAt)} by {detail.soa.licenceAttestedBy?.name ?? "unknown"}</p>
                  </>
                ) : version.licenceAttestation ? (
                  <span>Attested on the framework version</span>
                ) : detail.licensed ? (
                  <span className="text-muted">Not attested</span>
                ) : (
                  <span className="text-muted">Not needed: the framework text is not licensed</span>
                )}
              </Field>
              <Field name="Created">{fmtDateTime(s.createdAt)} by {detail.soa.createdBy?.name ?? "unknown"}</Field>
              <Field name="Working copy fingerprint"><span className="font-mono text-xs">{detail.contentSha256.slice(0, 12)}</span></Field>
            </dl>
            {detail.unchangedSinceVersion !== null && (
              <div className="px-3 pb-2"><p className="text-muted">The working copy is the same as published version {detail.unchangedSinceVersion}.</p></div>
            )}
            {detail.submissionIssues.length > 0 && (
              <div className="px-3 pb-2" data-testid="submission-issues">
                <p className="label">Before it can be submitted</p>
                <ul className="list-disc pl-5 text-moderate">{detail.submissionIssues.slice(0, 12).map((i) => <li key={i.path + i.message}>{i.message}</li>)}</ul>
                {detail.submissionIssues.length > 12 && <p className="text-muted">and {detail.submissionIssues.length - 12} more.</p>}
              </div>
            )}
            {detail.can.prepare && <SoaEditForm soaId={s.id} title={s.title} scopeStatement={s.scopeStatement} rowVersion={s.rowVersion} />}
            {detail.can.attest && <SoaAttestForm soaId={s.id} rowVersion={s.rowVersion} />}
            {(detail.can.submit || detail.can.withdraw) && (
              <div className="flex flex-wrap items-start gap-4 border-t border-line p-3">
                {detail.can.submit && <SoaSubmitButton soaId={s.id} rowVersion={s.rowVersion} contentSha256={detail.contentSha256} blocked={detail.submissionIssues.length > 0 || !detail.definition} />}
                {detail.can.withdraw && <SoaWithdrawForm soaId={s.id} rowVersion={s.rowVersion} />}
              </div>
            )}
          </Panel>
          <Panel
            title="Entries"
            actions={detail.can.prepare && can(ctx, "control.view") && <Link className="btn" href={`${base}/controls/new`}>Add an organization control</Link>}
          >
            <table className="w-full border-collapse" data-testid="soa-entries">
              <thead>
                <tr>{["Reference", "Title", "Applicability", "Implementation", "Owner", "Controls", "Risks", "Evidence", "Review date"].map((h) => <th key={h} scope="col" className="th">{h}</th>)}</tr>
              </thead>
              <tbody>
                {detail.entries.map((e) => (
                  <tr key={e.id} data-reference={e.reference}>
                    <td className="td whitespace-nowrap font-mono">
                      <Link className="link" href={`${base}/entries/${e.id}`}>{e.reference}</Link>
                      {e.source === "ORGANIZATION" && <Badge className="ml-1">Organization</Badge>}
                    </td>
                    <td className="td">{e.title ?? <span className="text-muted">No title held</span>}</td>
                    <td className="td">{e.applicability ? SOA_APPLICABILITY_LABEL[e.applicability] : <span className="text-moderate">Not decided</span>}</td>
                    <td className="td">{e.implementationStatus ? SOA_IMPLEMENTATION_LABEL[e.implementationStatus] : <span className="text-muted">—</span>}</td>
                    <td className="td">{e.owner?.name ?? <span className="text-muted">No owner</span>}</td>
                    <td className="td">{e.controls.map((c) => c.code).join(", ") || <span className="text-muted">None</span>}</td>
                    <td className="td tabular-nums">{withHidden(e.risks, e.hiddenRisks)}</td>
                    <td className="td tabular-nums">{withHidden(e.evidence, e.hiddenEvidence)}</td>
                    <td className="td whitespace-nowrap">{e.reviewDueOn ? fmtDate(e.reviewDueOn) : <span className="text-muted">—</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>
        </div>
      )}

      {tab === "approval" && (
        <Panel title="Approval runs" actions={detail.definition ? `Routed with Statement of Applicability workflow version ${detail.definition.version}` : "No active approval workflow"}>
          {detail.runs.length === 0 ? (
            <EmptyState title="This statement has not been submitted" />
          ) : (
            <div className="divide-y divide-line">
              {detail.runs.map((run) => (
                <section key={run.id} className="space-y-2 p-3" aria-label={`Approval run of ${fmtDateTime(run.submittedAt)}`}>
                  <p>
                    Record version {run.recordVersion.version} <StatusBadge value={run.status} /> · submitted by {run.submittedBy.name} on {fmtDateTime(run.submittedAt)}
                    {run.completedAt && ` · ended ${fmtDateTime(run.completedAt)}`} · workflow version {run.definitionVersion.version} · fingerprint{" "}
                    <span className="font-mono text-xs">{run.recordVersion.contentSha256.slice(0, 12)}</span>
                  </p>
                  {run.excludedYou && run.status === "IN_PROGRESS" && <p className="text-muted">You submitted or edited this statement since it was last published, so you cannot approve this run.</p>}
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
                              <SoaStepDecision
                                title={s.title}
                                onBehalfOf={st.onBehalfOfName}
                                step={{ id: st.id, label: st.label, recordVersionId: st.recordVersionId, version: run.recordVersion.version, sha256: st.contentSha256 }}
                              />
                            ) : st.status === "PENDING" && can(ctx, "soa.approve") ? (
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
      )}

      {tab === "versions" && (
        <Panel title="Published versions" actions="Each approval publishes the next version. A published version never changes.">
          {detail.publications.length === 0 ? (
            <EmptyState title="No version has been published">A version is published when the statement is approved.</EmptyState>
          ) : (
            <table className="w-full border-collapse" data-testid="soa-versions">
              <thead>
                <tr>{["Version", "Approved", "Approved by", "Fingerprint", ""].map((h, i) => <th key={h || i} scope="col" className="th">{h}</th>)}</tr>
              </thead>
              <tbody>
                {detail.publications.map((p) => (
                  <tr key={p.id} data-version={p.version}>
                    <td className="td"><Link className="link" href={`${base}/versions/${p.version}`}>Version {p.version}</Link></td>
                    <td className="td">{fmtDateTime(p.publishedAt)}</td>
                    <td className="td">{p.publishedBy.name}</td>
                    <td className="td font-mono text-xs">{p.contentSha256.slice(0, 12)}</td>
                    <td className="td">
                      {detail.can.export && (
                        <span className="flex gap-2">
                          <a className="link" href={`/api/v1/soa/${s.id}/export?version=${p.version}`}>CSV</a>
                          <a className="link" href={`/soa/${s.id}/print?version=${p.version}`}>Print</a>
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
      )}

      {tab === "history" && <EventsPanel events={await listSoaActivity(ctx, s.id)} />}
    </>
  );
}
