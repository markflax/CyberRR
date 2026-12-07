import type { Metadata } from "next";
import Link from "next/link";
import { ApprovalDecision } from "@/components/ApprovalDecision";
import { Alert, AppetiteBadge, EmptyState, PageHeader, Panel, Prose, RatingBadge, StatusBadge } from "@/components/ui";
import { fmtDate, fmtDateTime, label } from "@/lib/format";
import { isModuleEnabled } from "@/lib/modules";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { listApprovals } from "@/server/domains/assessment/service";
import { countMyExceptionApprovals } from "@/server/domains/exception/service";
import { MAPPING_DISCLAIMER } from "@/lib/frameworks";
import { listMyMappingApprovals } from "@/server/domains/framework/mapping";
import { listMyPolicyApprovals } from "@/server/domains/policy/service";
import { SOA_DISCLAIMER } from "@/lib/soa";
import { listMySoaApprovals } from "@/server/domains/soa/service";
import { listMyEngagementApprovals } from "@/server/domains/engagement/service";
import { listMyTemplateApprovals } from "@/server/domains/template/service";
import { assessmentTypeLabel } from "@/lib/engagement";
import { ASSESSMENT_TYPE_LABEL, TEMPLATE_STARTER_NOTE } from "@/lib/template";

export const metadata: Metadata = { title: "Approvals" };

export default async function ApprovalsPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const ctx = await getContext();
  const view = (await searchParams).view === "decided" ? "DECIDED" : "PENDING";
  const [rows, exceptionSteps, policySteps, mappingSteps, soaSteps, templateSteps, engagementSteps] = await Promise.all([
    can(ctx, "risk.view") ? listApprovals(ctx, view) : Promise.resolve([]),
    isModuleEnabled("exception") ? countMyExceptionApprovals(ctx) : Promise.resolve(0),
    view === "PENDING" && isModuleEnabled("policy") ? listMyPolicyApprovals(ctx) : Promise.resolve([]),
    view === "PENDING" && isModuleEnabled("framework") ? listMyMappingApprovals(ctx) : Promise.resolve([]),
    view === "PENDING" && isModuleEnabled("soa") ? listMySoaApprovals(ctx) : Promise.resolve([]),
    view === "PENDING" && isModuleEnabled("engagement") ? listMyTemplateApprovals(ctx) : Promise.resolve([]),
    view === "PENDING" && isModuleEnabled("engagement") ? listMyEngagementApprovals(ctx) : Promise.resolve([]),
  ]);

  return (
    <>
      <PageHeader
        title="Approvals"
        description="Assessments submitted for approval. An assessor, submitter or risk owner cannot approve their own assessment; Critical or outside-tolerance results require the CISO."
      />
      {exceptionSteps > 0 && (
        <div className="mb-3">
          <Alert tone="info">
            {exceptionSteps} exception approval {exceptionSteps === 1 ? "step is" : "steps are"} also waiting for you.{" "}
            <Link className="underline" href="/exceptions/approvals">Review exception approvals</Link>
          </Alert>
        </div>
      )}
      {policySteps.length > 0 && (
        <Panel title="Policy approvals" actions="Decide each step on the policy page, where its full text is shown" className="mb-3">
          <table className="w-full border-collapse">
            <thead>
              <tr>{["Policy", "Version", "Step", "Submitted", "Due", ""].map((h, i) => <th key={h || i} scope="col" className="th">{h}</th>)}</tr>
            </thead>
            <tbody>
              {policySteps.map((s) => (
                <tr key={s.stepId}>
                  <td className="td">
                    <Link className="link font-mono text-xs" href={`/policies/${s.policyNumber}?tab=versions`}>{s.policyNumber}</Link> {s.title}
                  </td>
                  <td className="td">{s.versionNumber}</td>
                  <td className="td">{s.stage}: {s.step}</td>
                  <td className="td whitespace-nowrap">{s.submittedBy}, {fmtDate(s.submittedAt)}</td>
                  <td className="td whitespace-nowrap">
                    {s.slaDueAt ? fmtDate(s.slaDueAt) : "No target"}
                    {s.overdue && <span className="ml-1 font-semibold text-high">Overdue</span>}
                  </td>
                  <td className="td text-muted">{s.escalated ? `Escalated to you for follow-up${s.blocker ? `. ${s.blocker}` : ""}` : "Waiting for your decision"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      )}
      {mappingSteps.length > 0 && (
        <Panel title="Control mapping approvals" actions="Decide each step on the mapping page" className="mb-3">
          <p className="px-3 pt-2 text-muted">{MAPPING_DISCLAIMER}</p>
          <table className="w-full border-collapse">
            <thead>
              <tr>{["Mapping", "Step", "Submitted", "Due", ""].map((h, i) => <th key={h || i} scope="col" className="th">{h}</th>)}</tr>
            </thead>
            <tbody>
              {mappingSteps.map((s) => (
                <tr key={s.stepId}>
                  <td className="td">
                    <Link className="link" href={`/frameworks/mapping/${s.mappingId}`}>{s.title}</Link> <span className="text-muted">{s.controlName}</span>
                  </td>
                  <td className="td">{s.stage}: {s.step}</td>
                  <td className="td whitespace-nowrap">{s.submittedBy}, {fmtDate(s.submittedAt)}</td>
                  <td className="td whitespace-nowrap">
                    {s.slaDueAt ? fmtDate(s.slaDueAt) : "No target"}
                    {s.overdue && <span className="ml-1 font-semibold text-high">Overdue</span>}
                  </td>
                  <td className="td text-muted">{s.escalated ? `Escalated to you for follow-up${s.blocker ? `. ${s.blocker}` : ""}` : "Waiting for your decision"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      )}
      {templateSteps.length > 0 && (
        <Panel title="Assessment template approvals" actions="Decide each step on the template's Approval tab" className="mb-3">
          <p className="px-3 pt-2 text-muted">{TEMPLATE_STARTER_NOTE}</p>
          <table className="w-full border-collapse">
            <thead>
              <tr>{["Template", "Step", "Submitted", "Due", ""].map((h, i) => <th key={h || i} scope="col" className="th">{h}</th>)}</tr>
            </thead>
            <tbody>
              {templateSteps.map((s) => (
                <tr key={s.stepId}>
                  <td className="td">
                    <Link className="link" href={`/assessments/templates/${s.templateId}?tab=approval`}>{s.title}</Link>
                    <span className="text-muted"> · {ASSESSMENT_TYPE_LABEL[s.assessmentType]}</span>
                  </td>
                  <td className="td">{s.stage}: {s.step}</td>
                  <td className="td whitespace-nowrap">{s.submittedBy}, {fmtDate(s.submittedAt)}</td>
                  <td className="td whitespace-nowrap">
                    {s.slaDueAt ? fmtDate(s.slaDueAt) : "No target"}
                    {s.overdue && <span className="ml-1 font-semibold text-high">Overdue</span>}
                  </td>
                  <td className="td text-muted">{s.escalated ? `Escalated to you for follow-up${s.blocker ? `. ${s.blocker}` : ""}` : "Waiting for your decision"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      )}
      {engagementSteps.length > 0 && (
        <Panel title="Engagement assessment approvals" actions="Decide each step on the assessment's Approval tab" className="mb-3">
          <table className="w-full border-collapse">
            <thead>
              <tr>{["Assessment", "Step", "Submitted", "Due", ""].map((h, i) => <th key={h || i} scope="col" className="th">{h}</th>)}</tr>
            </thead>
            <tbody>
              {engagementSteps.map((s) => (
                <tr key={s.stepId}>
                  <td className="td">
                    <Link className="link" href={`/assessments/${s.assessmentNumber}?tab=approval`}>{s.title}</Link>
                    <span className="text-muted"> · {assessmentTypeLabel(s.assessmentType)}</span>
                  </td>
                  <td className="td">{s.stage}: {s.step}</td>
                  <td className="td whitespace-nowrap">{s.submittedBy}, {fmtDate(s.submittedAt)}</td>
                  <td className="td whitespace-nowrap">
                    {s.slaDueAt ? fmtDate(s.slaDueAt) : "No target"}
                    {s.overdue && <span className="ml-1 font-semibold text-high">Overdue</span>}
                  </td>
                  <td className="td text-muted">{s.escalated ? `Escalated to you for follow-up${s.blocker ? `. ${s.blocker}` : ""}` : "Waiting for your decision"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      )}
      {soaSteps.length > 0 && (
        <Panel title="Statement of Applicability approvals" actions="Decide each step on the statement's Approval tab" className="mb-3">
          <p className="px-3 pt-2 text-muted">{SOA_DISCLAIMER}</p>
          <table className="w-full border-collapse">
            <thead>
              <tr>{["Statement", "Step", "Submitted", "Due", ""].map((h, i) => <th key={h || i} scope="col" className="th">{h}</th>)}</tr>
            </thead>
            <tbody>
              {soaSteps.map((s) => (
                <tr key={s.stepId}>
                  <td className="td">
                    <Link className="link" href={`/soa/${s.soaId}?tab=approval`}>{s.title}</Link> <span className="text-muted">{s.framework}</span>
                  </td>
                  <td className="td">{s.stage}: {s.step}</td>
                  <td className="td whitespace-nowrap">{s.submittedBy}, {fmtDate(s.submittedAt)}</td>
                  <td className="td whitespace-nowrap">
                    {s.slaDueAt ? fmtDate(s.slaDueAt) : "No target"}
                    {s.overdue && <span className="ml-1 font-semibold text-high">Overdue</span>}
                  </td>
                  <td className="td text-muted">{s.escalated ? `Escalated to you for follow-up${s.blocker ? `. ${s.blocker}` : ""}` : "Waiting for your decision"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      )}
      <nav aria-label="Approval views" className="mb-3 flex gap-1">
        {(["PENDING", "DECIDED"] as const).map((v) => (
          <Link key={v} href={v === "PENDING" ? "/approvals" : "/approvals?view=decided"} aria-current={view === v ? "page" : undefined} className={`btn h-7 ${view === v ? "border-accent text-accent" : ""}`}>
            {v === "PENDING" ? "Pending" : "Decided"}
          </Link>
        ))}
      </nav>

      {rows.length === 0 ? (
        <div className="panel">
          <EmptyState title={view === "PENDING" ? "Nothing is waiting for approval" : "No decisions have been recorded"}>
            {view === "PENDING" ? "Submitted assessments that you are permitted to see appear here." : undefined}
          </EmptyState>
        </div>
      ) : (
        <div className="space-y-3">
          {rows.map((row) => (
            <Panel
              key={row.id}
              title={
                <>
                  <Link className="link font-mono" href={`/risks/${row.risk.riskNumber}?tab=assessment`}>
                    {row.risk.riskNumber}
                  </Link>{" "}
                  <span className="normal-case tracking-normal">{row.risk.title}</span>
                </>
              }
              actions={<StatusBadge value={row.status} />}
            >
              <div className="grid gap-3 p-3 lg:grid-cols-[1fr_22rem]">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
                    <span>Inherent <RatingBadge rating={row.assessment.inherentRating} score={row.assessment.inherentScore} /></span>
                    <span>Residual <RatingBadge rating={row.assessment.residualRating} score={row.assessment.residualScore} /></span>
                    <span>Target <RatingBadge rating={row.assessment.targetRating} score={row.assessment.targetScore} /></span>
                    <AppetiteBadge status={row.assessment.appetiteStatus} />
                    <span>Strategy: {label(row.assessment.treatmentStrategy) || "not selected"}</span>
                  </div>
                  <p className="text-muted">
                    Assessment v{row.assessment.version} · Owner: {row.risk.owner?.name ?? "not assigned"} · Submitted by {row.requestedBy.name} on {fmtDateTime(row.requestedAt)}
                  </p>
                  <div>
                    <span className="text-xs font-semibold uppercase text-muted">Assessment rationale</span>
                    <p><Prose>{row.assessment.rationale}</Prose></p>
                  </div>
                </div>
                <div>
                  {row.status !== "PENDING" ? (
                    <div className="space-y-1">
                      <p>
                        {label(row.status)} by {row.decidedBy?.name ?? "unknown"} on {fmtDateTime(row.decidedAt)}
                      </p>
                      <p><Prose>{row.decisionRationale}</Prose></p>
                    </div>
                  ) : row.blocker ? (
                    <p className="rounded border border-line bg-surface-2 px-3 py-2 text-muted">You cannot decide this request. {row.blocker}</p>
                  ) : (
                    <ApprovalDecision approvalId={row.id} riskNumber={row.risk.riskNumber} />
                  )}
                </div>
              </div>
            </Panel>
          ))}
        </div>
      )}
    </>
  );
}
