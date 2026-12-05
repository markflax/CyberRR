import type { Metadata } from "next";
import Link from "next/link";
import {
  EngagementAssignForm,
  EngagementMetadataForm,
  EngagementQuestionForm,
  EngagementStepDecision,
  EngagementSubmitButton,
  EngagementWithdrawForm,
} from "@/components/EngagementAssessmentForms";
import { ActivityPanel } from "@/components/record/ActivityPanel";
import { RecordTabs } from "@/components/record/RecordHeader";
import { Alert, PageHeader, Panel, StatusBadge } from "@/components/ui";
import { assessmentTypeLabel, ENGAGEMENT_STATUS_LABEL } from "@/lib/engagement";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { getContext } from "@/server/auth/session";
import { VendorPortalStaffPanel } from "@/components/VendorPortalStaffPanel";
import { getEngagementDetail } from "@/server/domains/engagement/service";
import { vendorPortalEnabled } from "@/server/domains/vendor/portal/config";
import { listPortalInvitationsForAssessment } from "@/server/domains/vendor/portal/service";
import { getDb } from "@/server/db";

export async function generateMetadata({ params }: { params: Promise<{ assessmentNumber: string }> }): Promise<Metadata> {
  const { assessmentNumber } = await params;
  return { title: assessmentNumber };
}

export default async function EngagementDetailPage({ params, searchParams }: { params: Promise<{ assessmentNumber: string }>; searchParams: Promise<{ tab?: string }> }) {
  const { assessmentNumber } = await params;
  const tab = (await searchParams).tab ?? "overview";
  const ctx = await getContext();
  const detail = await getEngagementDetail(ctx, assessmentNumber);
  const { assessment, templateContent, contentSha256, submissionIssues, timeline, can } = detail;
  const people = await getDb().user.findMany({
    where: { organizationId: ctx.organizationId, isActive: true },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
    take: 200,
  });
  const vendorLink = await getDb().engagementAssessment.findFirst({
    where: { organizationId: ctx.organizationId, assessmentNumber },
    select: { vendorId: true },
  });
  const portalInvitations =
    vendorLink?.vendorId && can.manage ? await listPortalInvitationsForAssessment(ctx, assessmentNumber).catch(() => []) : [];
  const portalEnabled = vendorPortalEnabled();
  const pendingStep = assessment.instances[0]?.steps.find((s) => s.status === "PENDING");

  return (
    <>
      <PageHeader
        title={`${assessment.assessmentNumber} · ${assessment.title}`}
        description={`${assessmentTypeLabel(assessment.assessmentType)} · Template ${assessment.template.templateNumber} v${assessment.templatePublicationVersion ?? "—"} · Methodology frozen at creation`}
        actions={<StatusBadge value={ENGAGEMENT_STATUS_LABEL[assessment.status]} />}
      />
      <RecordTabs
        label="Assessment sections"
        tabs={[
          { key: "overview", label: "Overview" },
          { key: "respond", label: "Respond" },
          { key: "approval", label: "Approval" },
          { key: "activity", label: "Activity", standard: "history" },
        ]}
        current={tab}
        basePath={`/assessments/${assessment.assessmentNumber}`}
      />
      {tab === "overview" && (
        <div className="space-y-3">
          <Panel title="Scope and summary">
            {can.manage ? (
              <EngagementMetadataForm
                assessmentNumber={assessment.assessmentNumber}
                rowVersion={assessment.rowVersion}
                scopeStatement={assessment.scopeStatement}
                executiveSummary={assessment.executiveSummary ?? ""}
              />
            ) : (
              <>
                <p className="whitespace-pre-wrap">{assessment.scopeStatement || "Not set"}</p>
                <p className="mt-2 text-muted text-sm">Executive summary</p>
                <p className="whitespace-pre-wrap">{assessment.executiveSummary || "Not set"}</p>
              </>
            )}
          </Panel>
          <Panel title="People">
            <dl className="grid gap-2 sm:grid-cols-2">
              <div><dt className="text-muted text-xs">Assessor</dt><dd>{assessment.assessor?.name ?? "Not set"}</dd></div>
              <div><dt className="text-muted text-xs">Owner</dt><dd>{assessment.owner?.name ?? "Not set"}</dd></div>
              <div><dt className="text-muted text-xs">Created by</dt><dd>{assessment.createdBy.name}</dd></div>
              <div><dt className="text-muted text-xs">Due</dt><dd>{assessment.dueOn ? fmtDate(assessment.dueOn) : "Not set"}</dd></div>
            </dl>
          </Panel>
          {vendorLink?.vendorId && can.manage && (
            <VendorPortalStaffPanel assessmentNumber={assessment.assessmentNumber} invitations={portalInvitations} portalEnabled={portalEnabled} />
          )}
          {can.manage && assessment.status !== "UNDER_REVIEW" && (
            <Panel title="Assignments">
              <EngagementAssignForm assessmentNumber={assessment.assessmentNumber} rowVersion={assessment.rowVersion} people={people} />
              <ul className="mt-2 text-sm">
                {assessment.assignments.map((a) => (
                  <li key={a.id}>{a.assignee.name} · {a.sectionKey ?? a.questionKey ?? "Whole assessment"}</li>
                ))}
              </ul>
            </Panel>
          )}
        </div>
      )}
      {tab === "respond" && (
        <div className="space-y-3">
          {!templateContent ? <Alert tone="info">Template content is unavailable.</Alert> : (
            <Panel title="Questions">
              {templateContent.sections.map((sec) => (
                <div key={sec.title} className="mb-4">
                  <h3 className="font-semibold">{sec.title}</h3>
                  {sec.questions.map((q) => {
                    const existing = assessment.responses.find((r) => r.questionKey === q.questionKey);
                    return (
                      <div key={q.questionKey}>
                        {existing?.responseSource === "VENDOR_PORTAL" && (
                          <p className="text-muted mb-1 text-xs">Provided by vendor, not verified</p>
                        )}
                        <EngagementQuestionForm
                          assessmentNumber={assessment.assessmentNumber}
                          questionKey={q.questionKey}
                          prompt={q.prompt}
                          questionType={q.questionType}
                          initialValue={existing?.value}
                        />
                      </div>
                    );
                  })}
                </div>
              ))}
            </Panel>
          )}
          {can.submit && contentSha256 && (
            <Panel title="Submit">
              {submissionIssues.length > 0 && (
                <ul className="mb-2 text-danger text-sm" data-testid="engagement-submission-issues">{submissionIssues.map((i) => <li key={i.path}>{i.message}</li>)}</ul>
              )}
              <EngagementSubmitButton assessmentNumber={assessment.assessmentNumber} rowVersion={assessment.rowVersion} contentSha256={contentSha256} disabled={submissionIssues.length > 0} />
            </Panel>
          )}
        </div>
      )}
      {tab === "approval" && (
        <div className="space-y-3">
          {assessment.status === "UNDER_REVIEW" && can.manage && (
            <Panel title="Withdraw"><EngagementWithdrawForm assessmentNumber={assessment.assessmentNumber} rowVersion={assessment.rowVersion} /></Panel>
          )}
          {pendingStep && can.approve && (
            <Panel title="Decide">
              <EngagementStepDecision stepId={pendingStep.id} recordVersionId={pendingStep.recordVersionId} contentSha256={pendingStep.contentSha256} />
            </Panel>
          )}
          {assessment.instances.map((run) => (
            <Panel key={run.id} title={`Approval run · ${run.status}`} actions={fmtDateTime(run.submittedAt)}>
              <table className="w-full border-collapse text-sm">
                <thead><tr>{["Step", "Status", "Roles"].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
                <tbody>
                  {run.steps.map((s) => (
                    <tr key={s.id}>
                      <td className="td">{s.label}</td>
                      <td className="td">{s.status}</td>
                      <td className="td">{s.eligibleRoles.join(", ")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Panel>
          ))}
          {assessment.approvedRecordVersionId && <Alert tone="success">Approved snapshot bound to record version. <Link className="link" href="/assessments/history">View history</Link></Alert>}
        </div>
      )}
      {tab === "activity" && (
        <ActivityPanel record={{ type: "ENGAGEMENT_ASSESSMENT", id: assessment.id }} timeline={timeline} title="Activity" />
      )}
    </>
  );
}