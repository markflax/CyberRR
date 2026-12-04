import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AssessmentStatusBadge, ScoreValue } from "@/components/AssessmentBadges";
import {
  AssessmentDetailsForm,
  AssessmentMoveForm,
  AssessmentStepDecision,
  AssessmentSummaryForm,
  AssignForm,
  AssignmentItemForm,
  CancelRequestForm,
  EvidenceRequestForm,
  ProvideEvidenceForm,
  ReassessButton,
  type AssessmentDetailsValues,
} from "@/components/AssessmentForms";
import { AssessmentQuestionnaire } from "@/components/AssessmentQuestionnaire";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { EvidenceAddForm, EvidenceLinkExistingForm } from "@/components/EvidenceForms";
import { EvidenceDocumentCard } from "@/components/evidence/EvidenceDocumentCard";
import { catalogOptions, classificationsFrom } from "@/components/evidence/options";
import { ActivityPanel } from "@/components/record/ActivityPanel";
import { RecordHeader, RecordTabs, SummaryItem as Summary } from "@/components/record/RecordHeader";
import { Alert, Badge, CrownJewelBadge, EmptyState, Field, Panel, Prose, StatusBadge } from "@/components/ui";
import { ASSESSMENT_EVIDENCE_ROLE_LABEL, ASSESSMENT_STATUS_LABEL, ASSIGNMENT_STATUS_LABEL, EVIDENCE_REQUEST_STATUS_LABEL } from "@/lib/assessment-records";
import { ASSESSMENT_TYPE_LABEL, SCORING_RULE_NOTE } from "@/lib/assessment-templates";
import { fmtDate, fmtDateTime, label, RATING_CLASS } from "@/lib/format";
import { currentTab } from "@/lib/record-tabs";
import { roleLabel } from "@/lib/roles";
import { getContext } from "@/server/auth/session";
import { can, type RequestContext } from "@/server/authz/authorize";
import { AppError } from "@/server/errors";
import { ASSESSMENT_FROZEN_MESSAGE } from "@/server/domains/assessmentrecord/record";
import { ASSESSMENT_EVIDENCE_ROLES, getAssessmentDetail, getAssessmentFormOptions, type AssessmentDetail } from "@/server/domains/assessmentrecord/service";
import { getEvidenceFormOptions, getEvidenceWorkspace, listLinkableEvidence } from "@/server/domains/evidence/service";
import { listGeneratedFindings } from "@/server/domains/finding/triage";
import { listRecordTimeline } from "@/server/platform/comments/service";
import { isoDay } from "@/server/validation";
import { ASSESSMENT_TABS } from "./tabs";

type Props = { params: Promise<{ assessmentNumber: string }>; searchParams: Promise<{ tab?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: (await params).assessmentNumber };
}

const day = (d: Date | null) => (d ? isoDay(d) : "");

export default async function AssessmentPage({ params, searchParams }: Props) {
  const { assessmentNumber } = await params;
  const { tab: tabParam } = await searchParams;
  const ctx = await getContext();
  let detail: AssessmentDetail;
  try {
    detail = await getAssessmentDetail(ctx, assessmentNumber);
  } catch (e) {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
  const a = detail.assessment;
  const tab = currentTab(ASSESSMENT_TABS, tabParam);
  const base = `/assessments/${a.assessmentNumber}`;
  return (
    <>
      <Breadcrumbs items={[{ label: "All Assessments", href: "/assessments/all" }, { label: a.assessmentNumber }]} />
      <RecordHeader
        identifier={a.assessmentNumber}
        testId="assessment-header"
        badges={
          <>
            <AssessmentStatusBadge status={detail.displayStatus} />
            {a.crownJewel && <CrownJewelBadge />}
          </>
        }
        title={a.title}
        subtitle={ASSESSMENT_TYPE_LABEL[a.assessmentType]}
        summary={
          <>
            <Summary name="Owner">{a.owner.name}</Summary>
            <Summary name="Lead assessor">{a.assessor?.name ?? "Not named"}</Summary>
            <Summary name="Template">
              {detail.template.templateNumber} version {detail.template.version}
            </Summary>
            <Summary name="Scoring model">Version {a.scoringModelVersion.version}</Summary>
            <Summary name="Due">{a.dueDate ? fmtDate(a.dueDate) : "Not set"}</Summary>
            <Summary name="Approved score">{a.approvedAt ? <ScoreValue score={a.score} /> : "Not approved"}</Summary>
          </>
        }
      />
      <RecordTabs label="Assessment sections" tabs={ASSESSMENT_TABS} current={tab} basePath={base} />
      {tab === "overview" && <OverviewTab detail={detail} ctx={ctx} />}
      {tab === "questionnaire" && <QuestionnaireTab detail={detail} />}
      {tab === "assignments" && <AssignmentsTab detail={detail} ctx={ctx} />}
      {tab === "evidence" && <EvidenceTab detail={detail} ctx={ctx} />}
      {tab === "review" && <ReviewTab detail={detail} />}
      {tab === "submissions" && <SubmissionsTab detail={detail} />}
      {tab === "findings" && <FindingsTab detail={detail} ctx={ctx} />}
      {tab === "history" && <ActivityPanel record={{ type: "ASSESSMENT", id: a.id }} timeline={await listRecordTimeline(ctx, { type: "ASSESSMENT", id: a.id })} title="History" />}
    </>
  );
}

function detailsValues(a: AssessmentDetail["assessment"]): AssessmentDetailsValues {
  return {
    title: a.title,
    scope: a.scope,
    assumptions: a.assumptions ?? "",
    executiveSummary: a.executiveSummary ?? "",
    businessUnitId: a.businessUnitId ?? "",
    legalEntityId: a.legalEntityId ?? "",
    regionId: a.regionId ?? "",
    ownerId: a.ownerId,
    assessorId: a.assessorId ?? "",
    reviewerIds: a.reviewers.map((r) => r.user.id),
    assetIds: a.assets.map((x) => x.asset.id),
    processIds: a.processes.map((x) => x.businessProcess.id),
    frameworkIds: a.frameworks.map((x) => x.framework.id),
    classification: a.classification,
    crownJewel: a.crownJewel,
    startDate: day(a.startDate),
    dueDate: day(a.dueDate),
    reassessmentDueOn: day(a.reassessmentDueOn),
  };
}

const list = (items: string[], none = "None") => (items.length ? items.join(", ") : <span className="text-muted">{none}</span>);

async function OverviewTab({ detail, ctx }: { detail: AssessmentDetail; ctx: RequestContext }) {
  const a = detail.assessment;
  const options = detail.can.edit ? await getAssessmentFormOptions(ctx) : null;
  return (
    <div className="space-y-3">
      {detail.displayStatus === "REASSESSMENT_DUE" && <Alert tone="warning">The reassessment date of this closed assessment has come. Start the reassessment below.</Alert>}
      {a.status === "CANCELLED" && <Alert tone="info">Cancelled {fmtDateTime(a.cancelledAt)} by {a.cancelledBy?.name ?? "unknown"}: {a.cancelReason}</Alert>}
      <Panel title="Set-up">
        <dl>
          <Field name="Scope"><Prose>{a.scope}</Prose></Field>
          <Field name="Business owner">{a.owner.name}</Field>
          <Field name="Lead assessor">{a.assessor?.name ?? <span className="font-medium text-moderate">Not named; needed before launch</span>}</Field>
          <Field name="Named reviewers">{list(a.reviewers.map((r) => r.user.name))}</Field>
          <Field name="Business unit">{a.businessUnit?.name ?? <span className="text-muted">Not set</span>}</Field>
          <Field name="Legal entity">{a.legalEntity?.name ?? <span className="text-muted">Not set</span>}</Field>
          <Field name="Region">{a.region?.name ?? <span className="text-muted">Not set</span>}</Field>
          <Field name="Assets">{list(a.assets.map((x) => `${x.asset.assetNumber} ${x.asset.name}`))}</Field>
          <Field name="Business processes">{list(a.processes.map((x) => `${x.businessProcess.processNumber} ${x.businessProcess.name}`))}</Field>
          <Field name="Regulatory applicability">{list(a.frameworks.map((x) => x.framework.name))}</Field>
          <Field name="Data classification">{label(a.classification)}</Field>
          <Field name="Crown jewel in scope">{a.crownJewel ? "Yes" : "No"}</Field>
          <Field name="Dates">
            Start {a.startDate ? fmtDate(a.startDate) : "not set"} · due {a.dueDate ? fmtDate(a.dueDate) : "not set"} · reassessment {a.reassessmentDueOn ? fmtDate(a.reassessmentDueOn) : "not set"}
          </Field>
          <Field name="Template">
            <Link className="link" href={`/assessments/templates/${detail.template.templateNumber}/versions/${detail.template.version}`}>
              {detail.template.templateNumber} {detail.template.name}, version {detail.template.version}
            </Link>{" "}
            <span className="font-mono text-xs">{detail.template.contentSha256?.slice(0, 12)}</span>
          </Field>
          <Field name="Scoring model">
            {a.scoringModelVersion.scoringModel.name}, version {a.scoringModelVersion.version}. Recorded at set-up; a later methodology change does not alter this assessment.
          </Field>
          <Field name="Created">{fmtDateTime(a.createdAt)} by {a.createdBy?.name ?? "unknown"}</Field>
          {a.previousAssessment && (
            <Field name="Reassessment of">
              <Link className="link" href={`/assessments/${a.previousAssessment.assessmentNumber}`}>{a.previousAssessment.assessmentNumber} {a.previousAssessment.title}</Link>
            </Field>
          )}
          {a.reassessments.length > 0 && (
            <Field name="Reassessed by">
              {a.reassessments.map((r) => (
                <span key={r.assessmentNumber} className="mr-2">
                  <Link className="link" href={`/assessments/${r.assessmentNumber}`}>{r.assessmentNumber}</Link> ({ASSESSMENT_STATUS_LABEL[r.status]})
                </span>
              ))}
            </Field>
          )}
        </dl>
      </Panel>

      <Panel title="Executive summary and assumptions">
        <dl>
          <Field name="Executive summary">{a.executiveSummary ? <Prose>{a.executiveSummary}</Prose> : <span className="text-muted">Not written</span>}</Field>
          <Field name="Assumptions">{a.assumptions ? <Prose>{a.assumptions}</Prose> : <span className="text-muted">None recorded</span>}</Field>
        </dl>
        {detail.can.summary && <AssessmentSummaryForm assessmentId={a.id} rowVersion={a.rowVersion} executiveSummary={a.executiveSummary ?? ""} assumptions={a.assumptions ?? ""} />}
      </Panel>

      {a.approvedAt && (
        <Panel title="Approved result" actions="Bound to the approved submission; never recalculated">
          <dl>
            <Field name="Score"><ScoreValue score={a.score} /></Field>
            <Field name="Rule">{a.scoreRule ?? "Not scored"}. {SCORING_RULE_NOTE}</Field>
            <Field name="Approved">{fmtDateTime(a.approvedAt)} by {a.approvedBy?.name ?? "unknown"}</Field>
            <Field name="Submission">
              {detail.submissions.find((s) => s.id === a.approvedRecordVersionId) ? (
                <Link className="link" href={`/assessments/${a.assessmentNumber}/submissions/${detail.submissions.find((s) => s.id === a.approvedRecordVersionId)?.version}`}>
                  Submission {detail.submissions.find((s) => s.id === a.approvedRecordVersionId)?.version}
                </Link>
              ) : (
                "Unknown"
              )}{" "}
              <span className="font-mono text-xs">{a.contentSha256?.slice(0, 12)}</span>
            </Field>
            {a.remediationNote && <Field name="Remediation required"><Prose>{a.remediationNote}</Prose></Field>}
            {a.closedAt && <Field name="Closed">{fmtDateTime(a.closedAt)} by {a.closedBy?.name ?? "unknown"}{a.closureNote ? `: ${a.closureNote}` : ""}</Field>}
          </dl>
        </Panel>
      )}

      <LifecyclePanel detail={detail} />

      {options && (
        <Panel title="Edit the set-up">
          <AssessmentDetailsForm options={options} initial={detailsValues(a)} edit={{ assessmentId: a.id, rowVersion: a.rowVersion }} />
        </Panel>
      )}
    </div>
  );
}

function LifecyclePanel({ detail }: { detail: AssessmentDetail }) {
  const a = detail.assessment;
  const c = detail.can;
  const any = c.launch || c.remediation || c.close || c.cancel || c.reassess;
  if (!any) return null;
  return (
    <Panel title="Next step">
      <div className="space-y-4 p-3">
        {c.launch && (
          <div className="space-y-1">
            <p>Launching hands the questionnaire to the lead assessor and the people assigned sections or questions. The set-up can still change until submission.</p>
            <AssessmentMoveForm assessmentId={a.id} rowVersion={a.rowVersion} action="launch" label="Launch the assessment" primary disabled={!a.assessorId} />
            {!a.assessorId && <p className="hint">Name the lead assessor first.</p>}
          </div>
        )}
        {c.remediation && (
          <AssessmentMoveForm
            assessmentId={a.id}
            rowVersion={a.rowVersion}
            action="remediation"
            label="Record that remediation is required"
            fields={[{ name: "note", label: "What needs remediation", hint: "At least 10 characters. Raise findings in the Findings register.", kind: "textarea" }]}
          />
        )}
        {c.close && (
          <AssessmentMoveForm
            assessmentId={a.id}
            rowVersion={a.rowVersion}
            action="close"
            label="Close the assessment"
            fields={[
              { name: "note", label: "Closing note", hint: "Optional.", kind: "textarea" },
              { name: "reassessmentDueOn", label: "Reassessment due", hint: "Optional. A future date; the assessment shows as reassessment due from then.", kind: "date" },
            ]}
          />
        )}
        {c.reassess && (
          <div className="space-y-1">
            <p>Starts a new draft assessment of the same scope on the template&apos;s current published version and the active scoring model. Answers are not copied.</p>
            <ReassessButton assessmentId={a.id} rowVersion={a.rowVersion} />
          </div>
        )}
        {c.cancel && (
          <AssessmentMoveForm
            assessmentId={a.id}
            rowVersion={a.rowVersion}
            action="cancel"
            label="Cancel the assessment"
            fields={[{ name: "reason", label: "Reason for cancelling", hint: "At least 10 characters. Open evidence requests are cancelled too.", kind: "textarea" }]}
          />
        )}
      </div>
    </Panel>
  );
}

function questionList(detail: AssessmentDetail) {
  return detail.sections.flatMap((s) => s.questions.map((q) => ({ key: q.key, prompt: q.prompt })));
}

function QuestionnaireTab({ detail }: { detail: AssessmentDetail }) {
  const a = detail.assessment;
  const openRequests = a.evidenceRequests.filter((r) => r.status === "OPEN").length;
  const editable = ["DRAFT", "ASSIGNED", "IN_PROGRESS"].includes(a.status);
  return (
    <div className="space-y-3">
      {a.status === "DRAFT" && <Alert tone="info">The questionnaire is answered after the assessment is launched.</Alert>}
      {(a.status === "SUBMITTED" || a.status === "UNDER_REVIEW") && <Alert tone="info">Submitted for review. Answers cannot change unless a reviewer returns it or the submitter withdraws it.</Alert>}
      {["APPROVED", "REMEDIATION_REQUIRED", "CLOSED"].includes(a.status) && <Alert tone="info">Approved. The answers below are the approved submission&apos;s; they no longer change.</Alert>}
      {detail.template.introduction && <p className="panel p-3 whitespace-pre-wrap">{detail.template.introduction}</p>}
      {detail.can.respondParty && !detail.can.answerAny && a.status !== "DRAFT" && editable && <p className="text-muted">No question here is currently yours to answer.</p>}
      <AssessmentQuestionnaire
        assessmentId={a.id}
        status={a.status}
        logic={detail.logic}
        sections={detail.sections.map((s) => ({
          key: s.key,
          title: s.title,
          description: s.description,
          questions: s.questions.map((q) => ({
            key: q.key,
            prompt: q.prompt,
            helpText: q.helpText,
            evidenceDescription: q.evidenceDescription,
            answerer: { name: q.answerer.name, via: q.answerer.via },
            response: q.response ? { value: q.response.value, note: q.response.note, rowVersion: q.response.rowVersion, answeredAt: q.response.answeredAt.toISOString(), answeredBy: q.response.answeredBy.name } : null,
            canAnswer: q.canAnswer,
          })),
        }))}
        evidence={detail.linkedEvidence.map((e) => ({ id: e.id, evidenceNumber: e.evidenceNumber, title: e.title }))}
        submission={
          editable
            ? {
                openEvidenceRequests: openRequests,
                fields: { executiveSummary: a.executiveSummary, assumptions: a.assumptions, startDate: a.startDate ? isoDay(a.startDate) : null },
                requiredFields: detail.requiredFields,
              }
            : null
        }
        scoringLabel={`Assessed under scoring model version ${a.scoringModelVersion.version}.`}
      />
      {detail.can.submit && (
        <Panel title="Submit for review">
          <div className="space-y-2 p-3">
            <p>
              Submitting freezes the answers, evidence and score as a submission with a content fingerprint, and starts the review and approval workflow. The people who answered, provided evidence or
              submitted cannot approve it.
            </p>
            {detail.issues.length > 0 && (
              <Alert tone="warning">
                As last saved, {detail.issues.length} thing{detail.issues.length === 1 ? "" : "s"} must be resolved first. Reload the page after the last answers save to check again.
              </Alert>
            )}
            <AssessmentMoveForm assessmentId={a.id} rowVersion={a.rowVersion} action="submit" label="Submit for review" primary disabled={detail.issues.length > 0} />
          </div>
        </Panel>
      )}
      {detail.can.withdraw && (
        <Panel title="Withdraw the submission">
          <div className="p-3">
            <AssessmentMoveForm
              assessmentId={a.id}
              rowVersion={a.rowVersion}
              action="withdraw"
              label="Withdraw from review"
              fields={[{ name: "reason", label: "Reason", hint: "At least 10 characters. Open review steps are invalidated.", kind: "textarea" }]}
            />
          </div>
        </Panel>
      )}
    </div>
  );
}

async function AssignmentsTab({ detail, ctx }: { detail: AssessmentDetail; ctx: RequestContext }) {
  const a = detail.assessment;
  const options = detail.can.assign || a.assignments.some((x) => x.status === "ACTIVE" && x.assignee.id === ctx.userId) ? await getAssessmentFormOptions(ctx) : null;
  const sections = detail.sections.map((s) => ({ key: s.key, title: s.title }));
  const titleOf = (x: { sectionKey: string | null; questionKey: string | null }) =>
    x.sectionKey ? `Section ${x.sectionKey} ${sections.find((s) => s.key === x.sectionKey)?.title ?? ""}` : `Question ${x.questionKey}`;
  const editable = ["DRAFT", "ASSIGNED", "IN_PROGRESS"].includes(a.status);
  return (
    <div className="space-y-3">
      <Panel title="Who answers" actions="A question assignment wins over its section's; everything else falls to the lead assessor">
        <table className="w-full border-collapse" data-testid="assessment-assignments">
          <thead>
            <tr>{["Scope", "Answered by", "Status", "Assigned", "Ended", ""].map((h, i) => <th key={h || i} scope="col" className="th">{h}</th>)}</tr>
          </thead>
          <tbody>
            <tr>
              <td className="td">Everything not assigned</td>
              <td className="td">{a.assessor?.name ?? <span className="font-medium text-moderate">No lead assessor</span>} (lead assessor)</td>
              <td className="td">—</td>
              <td className="td">—</td>
              <td className="td">—</td>
              <td className="td" />
            </tr>
            {a.assignments.map((x) => (
              <tr key={x.id} data-assignment={x.sectionKey ?? x.questionKey ?? ""}>
                <td className="td">{titleOf(x)}</td>
                <td className="td">{x.assignee.name}</td>
                <td className="td"><StatusBadge value={ASSIGNMENT_STATUS_LABEL[x.status]} /></td>
                <td className="td">{fmtDateTime(x.assignedAt)} by {x.assignedBy.name}{x.reason && <p className="text-muted">{x.reason}</p>}</td>
                <td className="td">{x.endedAt ? `${fmtDateTime(x.endedAt)} by ${x.endedBy?.name ?? "unknown"}` : "—"}</td>
                <td className="td min-w-56">
                  {x.status === "ACTIVE" && editable && (
                    <div className="flex flex-col gap-2">
                      {(detail.can.delegateAny || x.assignee.id === ctx.userId) && options && <AssignmentItemForm assignmentId={x.id} mode="delegate" people={options.assessors} what={titleOf(x)} />}
                      {detail.can.assign && <AssignmentItemForm assignmentId={x.id} mode="revoke" what={titleOf(x)} />}
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>
      {detail.can.assign && options && (
        <Panel title="Assign a section or question">
          <AssignForm assessmentId={a.id} rowVersion={a.rowVersion} sections={sections} questions={questionList(detail)} people={options.assessors} />
        </Panel>
      )}
    </div>
  );
}

async function EvidenceTab({ detail, ctx }: { detail: AssessmentDetail; ctx: RequestContext }) {
  const a = detail.assessment;
  const subject = { type: "ASSESSMENT" as const, id: a.id };
  const [workspace, candidates, options] = await Promise.all([
    getEvidenceWorkspace(ctx, subject, []),
    listLinkableEvidence(ctx, subject),
    can(ctx, "evidence.view") ? getEvidenceFormOptions(ctx) : Promise.resolve({ people: [] }),
  ]);
  const frozen = workspace.subject.frozen;
  const roles = ASSESSMENT_EVIDENCE_ROLES.map((value) => ({ value, label: ASSESSMENT_EVIDENCE_ROLE_LABEL[value] }));
  const answererOf = new Map(detail.sections.flatMap((s) => s.questions.map((q) => [q.key, q.answerer.userId] as const)));
  const answerable = a.status === "ASSIGNED" || a.status === "IN_PROGRESS";
  const linked = detail.linkedEvidence.map((e) => ({ id: e.id, evidenceNumber: e.evidenceNumber, title: e.title }));
  return (
    <div className="space-y-4">
      <Panel title="Evidence requests" actions="From the lead assessor, a manager or a reviewer">
        {a.evidenceRequests.length === 0 ? (
          <EmptyState title="No evidence has been requested" />
        ) : (
          <ul className="divide-y divide-line" data-testid="evidence-requests">
            {a.evidenceRequests.map((r) => {
              const mine = (r.questionKey ? answererOf.get(r.questionKey) : a.assessorId) === ctx.userId || detail.can.lead;
              return (
                <li key={r.id} className="space-y-2 p-3" data-request={r.questionKey ?? "assessment"} data-request-status={r.status}>
                  <p>
                    <StatusBadge value={EVIDENCE_REQUEST_STATUS_LABEL[r.status]} /> {r.questionKey ? <span className="font-mono text-xs">{r.questionKey}</span> : "Whole assessment"}: {r.description}
                  </p>
                  <p className="text-xs text-muted">
                    Requested by {r.requestedBy.name} on {fmtDateTime(r.requestedAt)}
                    {r.recordVersion ? ` while reviewing submission ${r.recordVersion}` : ""}
                    {r.dueOn ? `, needed by ${fmtDate(r.dueOn)}` : ""}
                  </p>
                  {r.status === "PROVIDED" && (
                    <p>
                      Provided by {r.providedBy?.name ?? "unknown"} on {fmtDateTime(r.providedAt)}: {r.responseNote}
                      {r.evidence && (
                        <>
                          {" "}
                          (<Link className="link" href={`/evidence/${r.evidence.evidenceNumber}`}>{r.evidence.evidenceNumber}</Link> {r.evidence.title})
                        </>
                      )}
                    </p>
                  )}
                  {r.status === "CANCELLED" && <p className="text-muted">Cancelled by {r.cancelledBy?.name ?? "unknown"}: {r.cancelReason}</p>}
                  {r.status === "OPEN" && (
                    <div className="flex flex-col gap-2 md:flex-row md:items-start">
                      {answerable && mine && <ProvideEvidenceForm requestId={r.id} evidence={linked} />}
                      {(detail.can.cancelRequests || r.requestedById === ctx.userId) && <CancelRequestForm requestId={r.id} />}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {detail.can.requestEvidence && <EvidenceRequestForm assessmentId={a.id} questions={questionList(detail)} />}
      </Panel>
      <Panel title="Documents" actions="Held once in the evidence library and linked here">
        {frozen && (
          <div className="p-3">
            <Alert tone="info">{ASSESSMENT_FROZEN_MESSAGE}</Alert>
          </div>
        )}
        {workspace.hiddenCount > 0 && (
          <div className="p-3">
            <Alert tone="info">{workspace.hiddenCount} linked evidence item(s) not visible to you.</Alert>
          </div>
        )}
        {workspace.documents.length === 0 ? (
          <EmptyState title="No documents linked to this assessment" />
        ) : (
          workspace.documents.map((doc) => (
            <EvidenceDocumentCard
              key={doc.id}
              doc={doc}
              subject={subject}
              frozen={frozen}
              frozenMessage={ASSESSMENT_FROZEN_MESSAGE}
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
            recordNoun="assessment"
            kinds={roles}
            classifications={classificationsFrom(a.classification)}
            defaultClassification={a.classification}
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

function ReviewTab({ detail }: { detail: AssessmentDetail }) {
  const a = detail.assessment;
  const questions = questionList(detail);
  return (
    <div className="space-y-3">
      <Panel title="Reviewers">
        <div className="space-y-1 p-3">
          <p>Named reviewers: {list(a.reviewers.map((r) => r.user.name))}</p>
          <p className="hint">
            Each step is decided by someone holding its role. The people who answered questions, provided evidence or submitted are excluded from deciding. Comments for the team are on the History and
            comments tab.
          </p>
        </div>
      </Panel>
      {detail.can.startReview && (
        <Panel title="Start the review">
          <div className="p-3">
            <AssessmentMoveForm assessmentId={a.id} rowVersion={a.rowVersion} action="startReview" label="Start review" primary />
          </div>
        </Panel>
      )}
      <Panel title="Review and approval runs">
        {detail.runs.length === 0 ? (
          <EmptyState title="Not submitted yet" />
        ) : (
          <div className="divide-y divide-line">
            {detail.runs.map((run) => (
              <section key={run.id} className="space-y-2 p-3" aria-label={`Review run of ${fmtDateTime(run.submittedAt)}`} data-run={run.recordVersion.version}>
                <p>
                  <Link className="link" href={`/assessments/${a.assessmentNumber}/submissions/${run.recordVersion.version}`}>Submission {run.recordVersion.version}</Link> <StatusBadge value={run.status} /> · submitted by{" "}
                  {run.submittedBy.name} on {fmtDateTime(run.submittedAt)}
                  {run.completedAt && ` · ended ${fmtDateTime(run.completedAt)}`} · workflow version {run.definitionVersion.version} · fingerprint{" "}
                  <span className="font-mono text-xs">{run.recordVersion.contentSha256.slice(0, 12)}</span>
                </p>
                {run.excludedYou && run.status === "IN_PROGRESS" && <p className="text-muted">You answered, provided evidence for or submitted this assessment, so you cannot decide its steps.</p>}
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
                            <AssessmentStepDecision
                              title={`${a.assessmentNumber} submission ${run.recordVersion.version}`}
                              onBehalfOf={st.onBehalfOfName}
                              questions={questions}
                              step={{ id: st.id, label: st.label, recordVersionId: st.recordVersionId, version: run.recordVersion.version, sha256: st.contentSha256 }}
                            />
                          ) : st.status === "PENDING" ? (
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
  );
}

function SubmissionsTab({ detail }: { detail: AssessmentDetail }) {
  const a = detail.assessment;
  return (
    <Panel title="Submissions" actions="Each submission is kept as submitted, with its content fingerprint">
      {detail.submissions.length === 0 ? (
        <EmptyState title="Not submitted yet" />
      ) : (
        <table className="w-full border-collapse" data-testid="assessment-submissions">
          <thead>
            <tr>{["Submission", "Submitted", "Reason", "Fingerprint", ""].map((h, i) => <th key={h || i} scope="col" className="th">{h}</th>)}</tr>
          </thead>
          <tbody>
            {detail.submissions.map((s) => (
              <tr key={s.id} data-submission={s.version}>
                <td className="td">
                  <Link className="link" href={`/assessments/${a.assessmentNumber}/submissions/${s.version}`}>Submission {s.version}</Link>
                </td>
                <td className="td">{fmtDateTime(s.createdAt)} by {s.createdBy.name}</td>
                <td className="td">{s.reason}</td>
                <td className="td font-mono text-xs">{s.contentSha256.slice(0, 12)}</td>
                <td className="td">{s.id === a.approvedRecordVersionId && <Badge className="border-low/40 bg-low-bg text-low">Approved</Badge>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}

async function FindingsTab({ detail, ctx }: { detail: AssessmentDetail; ctx: RequestContext }) {
  const a = detail.assessment;
  const { rows, hidden, canView } = await listGeneratedFindings(ctx, a.id);
  if (!canView) return <Alert tone="info">Your role does not include viewing findings.</Alert>;
  const proposed = rows.filter((f) => f.status === "PROPOSED").length;
  return (
    <Panel
      title="Findings proposed by the template's rules"
      actions={hidden > 0 ? `${hidden} more finding${hidden === 1 ? "" : "s"} you cannot see` : "Evaluated on each submission and on approval"}
    >
      <p className="p-3 text-sm text-muted">
        When the assessment is submitted or approved, each finding rule of its template version is checked against the submitted answers. A rule that matches proposes one finding, citing the rule, the question and the answer. A proposed finding is not
        an issue until someone accepts it in triage, and a risk is never created from it without the normal risk workflow.
        {proposed > 0 && can(ctx, "finding.triage") && (
          <>
            {" "}
            <Link className="link" href={`/assessments/findings?assessment=${a.assessmentNumber}&status=PROPOSED`}>
              Triage the {proposed} proposed finding{proposed === 1 ? "" : "s"}
            </Link>
          </>
        )}
      </p>
      {rows.length === 0 ? (
        <EmptyState title="No findings proposed">{detail.submissions.length === 0 ? "Nothing is evaluated until the assessment is submitted." : "No finding rule matched the submitted answers."}</EmptyState>
      ) : (
        <table className="w-full border-collapse" data-testid="assessment-findings">
          <thead>
            <tr>{["Finding", "Rule", "Answer", "Severity", "Status", "Rule still matches", "Triage"].map((h) => <th key={h} scope="col" className="th">{h}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map((f) => (
              <tr key={f.id} data-finding={f.findingNumber}>
                <td className="td">
                  <Link className="link font-mono text-xs" href={`/findings/${f.findingNumber}`}>{f.findingNumber}</Link> {f.title}
                </td>
                <td className="td text-sm">
                  <span className="font-mono text-xs">{f.assessmentRuleKey}</span> on {f.assessmentQuestionKey}
                  {f.condition && <p className="text-xs text-muted">{f.condition}</p>}
                </td>
                <td className="td text-sm">{f.answer ?? <span className="text-muted">Not recorded</span>}</td>
                <td className="td"><Badge className={RATING_CLASS[f.severity]}>{label(f.severity)}</Badge></td>
                <td className="td"><StatusBadge value={f.status} /></td>
                <td className="td text-sm">{f.ruleStillMatches ? "Yes" : "No"} (submission {f.lastEvaluatedVersion})</td>
                <td className="td text-sm">
                  {f.status === "PROPOSED"
                    ? "Awaiting triage"
                    : `${f.status === "MERGED" ? `Merged into ${f.mergedInto}` : f.status === "DISMISSED" ? "Dismissed" : "Accepted"}${f.triagedBy ? ` by ${f.triagedBy.name}` : ""}${f.triagedAt ? `, ${fmtDate(f.triagedAt)}` : ""}`}
                  {f._count.links > 0 && <p className="text-xs text-muted">Risk proposed</p>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}
