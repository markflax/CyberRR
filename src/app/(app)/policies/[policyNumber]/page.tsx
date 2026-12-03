import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { savePolicyDraftAction } from "@/app/(app)/actions";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { EvidenceAddForm, EvidenceLinkExistingForm } from "@/components/EvidenceForms";
import { EvidenceDocumentCard } from "@/components/evidence/EvidenceDocumentCard";
import { catalogOptions, classificationsFrom, roleOptions } from "@/components/evidence/options";
import { Markdown } from "@/components/Markdown";
import { AcknowledgeButton, CloseCampaignForm, LaunchCampaignForm } from "@/components/MyWorkForms";
import { PolicyControlLinks, PolicyDraftForm, PolicyStepDecision, PolicyVersionActions } from "@/components/PolicyForms";
import { ActivityPanel } from "@/components/record/ActivityPanel";
import { RecordHeader, RecordTabs, SummaryItem as Summary } from "@/components/record/RecordHeader";
import { RelatedRecordsPanel } from "@/components/record/RelatedRecordsPanel";
import { Alert, Badge, EmptyState, ExceptionStatusBadge, Field, Panel, Prose, StatusBadge } from "@/components/ui";
import { fmtDate, fmtDateTime, label } from "@/lib/format";
import { currentTab } from "@/lib/record-tabs";
import { roleLabel } from "@/lib/roles";
import { getContext } from "@/server/auth/session";
import { can, type RequestContext } from "@/server/authz/authorize";
import { AppError } from "@/server/errors";
import { getEvidenceFormOptions, getEvidenceWorkspace, listLinkableEvidence } from "@/server/domains/evidence/service";
import { POLICY_EVIDENCE_ROLES, POLICY_FROZEN_MESSAGE } from "@/server/domains/policy/rules";
import { getPolicyDetail, getPolicyFormOptions, listPolicyCampaigns, type PolicyDetail } from "@/server/domains/policy/service";
import { listRecordTimeline } from "@/server/platform/comments/service";
import { RoleKey } from "@/generated/prisma/enums";
import { isoDay, todayUtc } from "@/server/validation";
import { POLICY_TABS } from "../tabs";

type Props = { params: Promise<{ policyNumber: string }>; searchParams: Promise<{ tab?: string; saved?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: (await params).policyNumber };
}

type Version = PolicyDetail["versions"][number];

const SAVED: Record<string, { tone: "success" | "info" | "warning"; text: string }> = {
  document: { tone: "success", text: "Document saved." },
  draft: { tone: "success", text: "Draft saved." },
  unchanged: { tone: "info", text: "Nothing changed, so nothing was saved." },
  campaign: { tone: "success", text: "Acknowledgement requested. The people asked see it in My Work." },
  invalidated: { tone: "warning", text: "Draft saved. The change was material, so the approval run ended and its open steps were invalidated. Submit the version again when it is ready." },
};

const scopeText = (names: string[], all: string) => (names.length > 0 ? names.join(", ") : all);

export default async function PolicyDetailPage({ params, searchParams }: Props) {
  const { policyNumber } = await params;
  const { tab: tabParam, saved } = await searchParams;
  const ctx = await getContext();
  let detail: PolicyDetail;
  try {
    detail = await getPolicyDetail(ctx, policyNumber);
  } catch (e) {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
  const { document: doc, published, open } = detail;
  const tab = currentTab(POLICY_TABS, tabParam);
  const notice = saved ? SAVED[saved] : undefined;

  return (
    <>
      <Breadcrumbs items={[{ label: "Policy Library", href: "/policies" }, { label: doc.policyNumber }]} />
      <RecordHeader
        identifier={doc.policyNumber}
        testId="policy-header"
        badges={
          <>
            {published ? <Badge className="border-low/40 bg-low-bg text-low">In force: version {published.versionNumber}</Badge> : <Badge className="border-line bg-surface-2 text-muted">Not yet in force</Badge>}
            {open && <StatusBadge value={open.status} />}
            {detail.reviewOverdue && <Badge className="border-high/40 bg-high-bg text-high">Review overdue</Badge>}
          </>
        }
        title={doc.title}
        subtitle={label(doc.documentType)}
        summary={
          <>
            <Summary name="Owner">{doc.owner.name}</Summary>
            <Summary name="Confidentiality">{label(doc.classification)}</Summary>
            <Summary name="Effective">{published?.effectiveDate ? fmtDate(published.effectiveDate) : "Not in force"}</Summary>
            <Summary name="Next review">{published?.reviewDate ? fmtDate(published.reviewDate) : "Not in force"}</Summary>
          </>
        }
      />
      <RecordTabs label="Policy sections" tabs={POLICY_TABS} current={tab} basePath={`/policies/${doc.policyNumber}`} />
      {notice && (
        <div className="mb-3">
          <Alert tone={notice.tone}>{notice.text}</Alert>
        </div>
      )}

      {tab === "overview" && (
        <>
          <OverviewTab detail={detail} />
          <AcknowledgementPanel detail={detail} ctx={ctx} />
        </>
      )}
      {tab === "relationships" && <RelationshipsTab detail={detail} ctx={ctx} />}
      {tab === "evidence" && <EvidenceTab detail={detail} ctx={ctx} />}
      {tab === "versions" && <VersionsTab detail={detail} ctx={ctx} />}
      {tab === "history" && <ActivityPanel record={{ type: "POLICY_DOCUMENT", id: doc.id }} timeline={await listRecordTimeline(ctx, { type: "POLICY_DOCUMENT", id: doc.id })} title="History" />}
    </>
  );
}

function VersionFields({ v }: { v: Version }) {
  return (
    <dl>
      <Field name="Status"><StatusBadge value={v.status} /></Field>
      <Field name="Effective date">{v.effectiveDate ? fmtDate(v.effectiveDate) : null}</Field>
      <Field name="Next review">{v.reviewDate ? fmtDate(v.reviewDate) : null}</Field>
      <Field name="Approval authority">{v.approvalAuthority ? roleLabel(v.approvalAuthority) : null}</Field>
      <Field name="Audience">{v.audience}</Field>
      <Field name="Business units">{scopeText(v.businessUnits.map((b) => b.businessUnit.name), "All business units")}</Field>
      <Field name="Geography">{scopeText(v.regions.map((r) => r.region.name), "All regions")}</Field>
      <Field name="Summary of changes"><Prose>{v.changeSummary}</Prose></Field>
      <Field name="Written by">{v.createdBy.name}{v.lastEditedBy && v.lastEditedBy.name !== v.createdBy.name ? `, last edited by ${v.lastEditedBy.name}` : ""}</Field>
      {v.approvedAt && <Field name="Approved">{fmtDateTime(v.approvedAt)}</Field>}
      {v.publishedAt && <Field name="Published">{fmtDateTime(v.publishedAt)}{v.publishedBy ? ` by ${v.publishedBy.name}` : ""}</Field>}
      {v.supersededAt && <Field name="Superseded">{fmtDateTime(v.supersededAt)}</Field>}
    </dl>
  );
}

function OverviewTab({ detail }: { detail: PolicyDetail }) {
  const { document: doc, published } = detail;
  return (
    <div className="space-y-4">
      <Panel
        title="Document"
        actions={
          detail.can.editDocument && (
            <Link className="btn h-7" href={`/policies/${doc.policyNumber}/edit`}>
              Edit document
            </Link>
          )
        }
      >
        <dl>
          <Field name="Title">{doc.title}</Field>
          <Field name="Type">{label(doc.documentType)}</Field>
          <Field name="Owner">{`${doc.owner.name}${doc.owner.title ? `, ${doc.owner.title}` : ""}`}</Field>
          <Field name="Confidentiality">{label(doc.classification)}</Field>
          <Field name="Created">{fmtDateTime(doc.createdAt)}</Field>
        </dl>
      </Panel>
      {published ? (
        <Panel title={`Version ${published.versionNumber} in force`}>
          <VersionFields v={published} />
          <div className="border-t border-line p-3">{published.body ? <Markdown source={published.body} /> : <span className="text-muted">No text recorded</span>}</div>
        </Panel>
      ) : (
        <Panel title="Version in force">
          <EmptyState title="No version is in force yet">A version is in force once it has been approved and published.</EmptyState>
        </Panel>
      )}
    </div>
  );
}

const INTERNAL_ROLES = Object.values(RoleKey).filter((r) => r !== "EXTERNAL_AUDITOR" && r !== "VENDOR_RESPONDENT");

async function AcknowledgementPanel({ detail, ctx }: { detail: PolicyDetail; ctx: RequestContext }) {
  const { document: doc, published } = detail;
  const { manage, campaigns } = await listPolicyCampaigns(ctx, doc.policyNumber);
  const openForCurrent = published ? campaigns.find((c) => !c.closedAt && c.policyVersion.versionNumber === published.versionNumber) : undefined;
  if (campaigns.length === 0 && !(manage && published)) return null;
  return (
    <div className="mt-4">
      <Panel title="Acknowledgement" actions={<span className="text-muted">{campaigns.filter((c) => !c.closedAt).length} open</span>}>
        <div data-testid="policy-acknowledgement" className="space-y-3 py-2">
          {campaigns.length === 0 ? (
            <p className="px-3 text-muted">Nobody has been asked to acknowledge this policy yet.</p>
          ) : (
            <ul className="divide-y divide-line">
              {campaigns.map((c) => (
                <li key={c.id} className="space-y-1 px-3 py-2" data-campaign={c.closedAt ? "closed" : "open"}>
                  <p>
                    <span className="font-medium">Version {c.policyVersion.versionNumber}</span>: {c.acknowledged} of {c.asked} acknowledged, due {fmtDate(c.dueOn)}.{" "}
                    <span className="text-muted">
                      Asked {c.audienceRoles.length === 0 ? "everyone who can see it" : c.audienceRoles.map(roleLabel).join(", ")}; launched by {c.launchedBy.name} on {fmtDateTime(c.launchedAt)}.
                      {c.closedAt && ` Closed ${fmtDateTime(c.closedAt)}${c.closedBy ? ` by ${c.closedBy.name}` : ""}: ${c.closeReason ?? ""}`}
                    </span>
                  </p>
                  {c.message && <p className="text-muted"><Prose>{c.message}</Prose></p>}
                  {c.yours && (c.yours.acknowledgedAt ? <p>You acknowledged it on {fmtDateTime(c.yours.acknowledgedAt)}.</p> : !c.closedAt && <AcknowledgeButton acknowledgementId={c.yours.id} reference={`${doc.policyNumber} v${c.policyVersion.versionNumber}`} />)}
                  {c.outstanding && c.outstanding.length > 0 && <p className="text-muted">Not yet acknowledged: {c.outstanding.join(", ")}.</p>}
                  {manage && !c.closedAt && <CloseCampaignForm policyNumber={doc.policyNumber} campaignId={c.id} rowVersion={c.rowVersion} />}
                </li>
              ))}
            </ul>
          )}
          {manage && published && !openForCurrent && (
            <section aria-labelledby="new-campaign" className="border-t border-line">
              <h3 id="new-campaign" className="px-3 pt-2 text-xs font-semibold uppercase text-muted">
                Ask people to acknowledge version {published.versionNumber}
              </h3>
              <LaunchCampaignForm policyNumber={doc.policyNumber} roles={INTERNAL_ROLES.map((r) => ({ id: r, name: roleLabel(r) }))} today={isoDay(todayUtc())} />
            </section>
          )}
        </div>
      </Panel>
    </div>
  );
}

async function VersionsTab({ detail, ctx }: { detail: PolicyDetail; ctx: RequestContext }) {
  const { document: doc, open } = detail;
  const options = detail.can.editDraft ? await getPolicyFormOptions(ctx) : null;
  const openRun = open ? detail.runs.find((r) => r.policyVersionId === open.id && r.status !== "WITHDRAWN" && r.status !== "RETURNED") : undefined;
  return (
    <div className="space-y-4">
      {open ? (
        <Panel title={`Version ${open.versionNumber}`} actions={<StatusBadge value={open.status} />}>
          <VersionFields v={open} />
          <div className="space-y-3 border-t border-line p-3">
            {open.status === "DRAFT" && detail.submissionIssues.length > 0 && (
              <Alert tone="warning">
                Before it can be submitted:
                <ul className="ml-5 list-disc">
                  {detail.submissionIssues.map((i) => (
                    <li key={`${i.path}-${i.message}`}>{i.message}</li>
                  ))}
                </ul>
              </Alert>
            )}
            {open.status === "APPROVED" && <Alert tone="success">Approved. It comes into force when it is published{open.effectiveDate ? `, effective ${fmtDate(open.effectiveDate)}` : ""}.</Alert>}
            <PolicyVersionActions policyNumber={doc.policyNumber} rowVersion={open.rowVersion} can={detail.can} submitBlocked={detail.submissionIssues.length > 0} />
          </div>
        </Panel>
      ) : (
        <Panel title="Open version">
          <EmptyState title="No version is open">Start a new version to revise the document in force.</EmptyState>
          <div className="px-3 pb-3">
            <PolicyVersionActions policyNumber={doc.policyNumber} rowVersion={null} can={detail.can} submitBlocked={false} />
          </div>
        </Panel>
      )}

      {open && detail.can.editDraft && options && (
        <details className="panel" open={open.status === "DRAFT"}>
          <summary className="panel-title cursor-pointer">{open.status === "DRAFT" ? "Edit the draft" : "Change the version in review"}</summary>
          <div className="p-3">
            <PolicyDraftForm
              action={savePolicyDraftAction.bind(null, doc.policyNumber)}
              rowVersion={open.rowVersion}
              versionNumber={open.versionNumber}
              inReview={open.status === "IN_REVIEW"}
              cancelHref={`/policies/${doc.policyNumber}?tab=versions`}
              selectedBusinessUnits={open.businessUnits.map((b) => b.businessUnitId)}
              selectedRegions={open.regions.map((r) => r.regionId)}
              options={{
                businessUnits: options.businessUnits,
                regions: options.regions,
                approvalAuthorities: options.approvalAuthorities.map((r) => ({ id: r, name: roleLabel(r) })),
              }}
              initial={{
                body: open.body ?? "",
                changeSummary: open.changeSummary ?? "",
                effectiveDate: open.effectiveDate ? isoDay(open.effectiveDate) : "",
                reviewDate: open.reviewDate ? isoDay(open.reviewDate) : "",
                approvalAuthority: open.approvalAuthority ?? "",
                audience: open.audience ?? "",
              }}
            />
          </div>
        </details>
      )}

      {open && open.status !== "DRAFT" && open.body && (
        <Panel title={`Version ${open.versionNumber} text`} actions={openRun ? `Record version ${openRun.recordVersion.version}` : undefined}>
          <div className="p-3">
            <Markdown source={open.body} />
          </div>
        </Panel>
      )}

      <Panel title="Approval runs" actions={detail.definition ? `Routed with approval workflow version ${detail.definition.version}` : "No active approval workflow"}>
        {detail.runs.length === 0 ? (
          <EmptyState title="No version has been submitted yet" />
        ) : (
          <div className="divide-y divide-line">
            {detail.runs.map((run) => {
              const version = detail.versions.find((v) => v.id === run.policyVersionId);
              return (
                <section key={run.id} className="space-y-2 p-3" aria-label={`Approval run for version ${version?.versionNumber ?? ""}`}>
                  <p>
                    <span className="font-medium">Version {version?.versionNumber}</span>, record version {run.recordVersion.version} <StatusBadge value={run.status} /> · submitted by {run.submittedBy.name} on {fmtDateTime(run.submittedAt)}
                    {run.completedAt && ` · ended ${fmtDateTime(run.completedAt)}`} · workflow version {run.definitionVersion.version} · fingerprint{" "}
                    <span className="font-mono text-xs">{run.recordVersion.contentSha256.slice(0, 12)}</span>
                  </p>
                  {run.excludedYou && run.status === "IN_PROGRESS" && <p className="text-muted">You submitted, wrote or own this document, so you cannot approve this run.</p>}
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
                              <PolicyStepDecision policyNumber={doc.policyNumber} onBehalfOf={s.onBehalfOfName} step={{ id: s.id, label: s.label, recordVersionId: s.recordVersionId, version: run.recordVersion.version, sha256: s.contentSha256 }} />
                            ) : s.status === "PENDING" && can(ctx, "policy.approve") ? (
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
              );
            })}
          </div>
        )}
      </Panel>

      <Panel title="All versions">
        <table className="w-full border-collapse">
          <thead>
            <tr>{["Version", "Status", "Effective", "Next review", "Approved", "Published", "Superseded"].map((h) => <th key={h} scope="col" className="th">{h}</th>)}</tr>
          </thead>
          <tbody>
            {detail.versions.map((v) => (
              <tr key={v.id}>
                <td className="td">{v.versionNumber}</td>
                <td className="td"><StatusBadge value={v.status} /></td>
                <td className="td">{v.effectiveDate ? fmtDate(v.effectiveDate) : "—"}</td>
                <td className="td">{v.reviewDate ? fmtDate(v.reviewDate) : "—"}</td>
                <td className="td">{v.approvedAt ? fmtDate(v.approvedAt) : "—"}</td>
                <td className="td">{v.publishedAt ? fmtDate(v.publishedAt) : "—"}</td>
                <td className="td">{v.supersededAt ? fmtDate(v.supersededAt) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>
    </div>
  );
}

async function RelationshipsTab({ detail, ctx }: { detail: PolicyDetail; ctx: RequestContext }) {
  const { document: doc } = detail;
  const options = detail.can.manage ? await getPolicyFormOptions(ctx) : null;
  const linkedIds = new Set(detail.controls.map((c) => c.control.id));
  return (
    <div className="space-y-3">
      <RelatedRecordsPanel title="Controls that implement it" note="Linked by the document's managers." count={detail.controls.length} hidden={0} noun="control" empty="No controls are linked to this document">
        <table className="w-full border-collapse">
          <thead>
            <tr>{["Control", "Name", "Linked by"].map((h) => <th key={h} scope="col" className="th">{h}</th>)}</tr>
          </thead>
          <tbody>
            {detail.controls.map((c) => (
              <tr key={c.control.id}>
                <td className="td font-mono text-xs"><Link className="link" href={`/controls/${c.control.controlCode}`}>{c.control.controlCode}</Link></td>
                <td className="td">{c.control.name}</td>
                <td className="td">{c.createdBy.name}, {fmtDate(c.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </RelatedRecordsPanel>
      {options && (
        <Panel title="Link a control">
          <PolicyControlLinks
            policyNumber={doc.policyNumber}
            linkable={options.controls.filter((c) => !linkedIds.has(c.id)).map((c) => ({ id: c.id, name: `${c.controlCode} ${c.name}` }))}
            linked={detail.controls.map((c) => ({ id: c.control.id, code: c.control.controlCode }))}
          />
        </Panel>
      )}
      <RelatedRecordsPanel title="Exceptions that deviate from it" note="Set in the exception's policy deviation step, against a published version." count={detail.exceptions.rows.length} hidden={detail.exceptions.hidden} noun="exception" empty="No exceptions deviate from this document">
        <table className="w-full border-collapse">
          <thead>
            <tr>{["Exception", "Title", "Status", "Version"].map((h) => <th key={h} scope="col" className="th">{h}</th>)}</tr>
          </thead>
          <tbody>
            {detail.exceptions.rows.map((x) => (
              <tr key={x.id}>
                <td className="td font-mono text-xs"><Link className="link" href={`/exceptions/${x.exceptionNumber}`}>{x.exceptionNumber}</Link></td>
                <td className="td">{x.title}</td>
                <td className="td"><ExceptionStatusBadge status={x.status} /></td>
                <td className="td">{x.deviatedPolicyVersion ? `Version ${x.deviatedPolicyVersion.versionNumber}` : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </RelatedRecordsPanel>
    </div>
  );
}

async function EvidenceTab({ detail, ctx }: { detail: PolicyDetail; ctx: RequestContext }) {
  const version = detail.open ?? detail.published ?? detail.versions[0];
  if (!version) return <EmptyState title="This document has no versions" />;
  const subject = { type: "POLICY_VERSION" as const, id: version.id };
  const [workspace, candidates, options] = await Promise.all([
    getEvidenceWorkspace(ctx, subject, []),
    listLinkableEvidence(ctx, subject),
    can(ctx, "evidence.view") ? getEvidenceFormOptions(ctx) : Promise.resolve({ people: [] }),
  ]);
  const frozen = workspace.subject.frozen;
  const roles = roleOptions(POLICY_EVIDENCE_ROLES);
  return (
    <div className="space-y-4">
      <Panel title={`Evidence for version ${version.versionNumber}`} actions="Held once in the evidence library and linked here">
        {frozen && (
          <div className="p-3">
            <Alert tone="info">{POLICY_FROZEN_MESSAGE}</Alert>
          </div>
        )}
        {workspace.hiddenCount > 0 && (
          <div className="p-3">
            <Alert tone="info">{workspace.hiddenCount} linked evidence item(s) not visible to you.</Alert>
          </div>
        )}
        {workspace.documents.length === 0 ? (
          <EmptyState title="No evidence linked to this version" />
        ) : (
          workspace.documents.map((doc) => (
            <EvidenceDocumentCard
              key={doc.id}
              doc={doc}
              subject={subject}
              frozen={frozen}
              frozenMessage={POLICY_FROZEN_MESSAGE}
              can={workspace.can}
              downloadUrl={(v) => `/api/v1/evidence/${doc.id}/versions/${v}`}
              versionUploadUrl={`/api/v1/evidence/${doc.id}/versions`}
            />
          ))
        )}
      </Panel>
      {workspace.can.add && !frozen && (
        <Panel title="Add evidence">
          <EvidenceAddForm
            subject={subject}
            uploadUrl="/api/v1/evidence/upload"
            uploadSubjectFields
            recordNoun="policy version"
            kinds={roles}
            classifications={classificationsFrom(detail.document.classification)}
            defaultClassification={detail.document.classification}
            canManage={workspace.can.manage}
            catalog={catalogOptions(options.people)}
          />
        </Panel>
      )}
      {workspace.can.add && !frozen && can(ctx, "evidence.view") && (
        <Panel title="Link existing evidence" actions="Reuse a document already in the evidence library">
          {candidates.length === 0 ? (
            <EmptyState title="No library documents can be linked here">Documents must be current and visible to you.</EmptyState>
          ) : (
            <EvidenceLinkExistingForm subject={subject} candidates={candidates} roles={roles} canManage={workspace.can.manage} />
          )}
        </Panel>
      )}
    </div>
  );
}
