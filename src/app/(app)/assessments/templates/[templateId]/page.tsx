import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { RecordHeader, RecordTabs, SummaryItem as Summary } from "@/components/record/RecordHeader";
import {
  TemplatePreviewPanel,
  TemplateQuestionForm,
  TemplateRuleForm,
  TemplateSectionForm,
  TemplateStepDecision,
  TemplateSubmitButton,
  TemplateWithdrawForm,
} from "@/components/TemplateForms";
import { Alert, Panel } from "@/components/ui";
import { ASSESSMENT_TYPE_LABEL, TEMPLATE_STARTER_NOTE, TEMPLATE_STATUS_LABEL } from "@/lib/template";
import { currentTab } from "@/lib/record-tabs";
import { getContext } from "@/server/auth/session";
import { AppError } from "@/server/errors";
import { getTemplateDetail } from "@/server/domains/template/service";
import { TEMPLATE_TABS } from "../tabs";

type Props = { params: Promise<{ templateId: string }>; searchParams: Promise<{ tab?: string }> };

export const metadata: Metadata = { title: "Assessment template" };

export default async function TemplatePage({ params, searchParams }: Props) {
  const { templateId } = await params;
  const { tab: tabParam } = await searchParams;
  const ctx = await getContext();
  let detail;
  try {
    detail = await getTemplateDetail(ctx, templateId);
  } catch (e) {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
  const { template: t } = detail;
  const tab = currentTab(TEMPLATE_TABS, tabParam);
  const base = `/assessments/templates/${t.id}`;
  const pending = detail.runs.find((r) => r.status === "IN_PROGRESS")?.steps.find((s) => s.status === "PENDING");
  const sections = detail.sections;
  const questions = detail.questions;

  return (
    <>
      <Breadcrumbs items={[{ label: "Templates", href: "/assessments/templates" }, { label: t.name }]} />
      <RecordHeader
        identifier={t.templateNumber}
        testId="template-header"
        title={t.name}
        subtitle={t.description || "No description yet."}
        badges={TEMPLATE_STATUS_LABEL[t.status]}
        summary={
          <>
            <Summary name="Type">{ASSESSMENT_TYPE_LABEL[t.assessmentType]}</Summary>
            <Summary name="Sections">{sections.length}</Summary>
            <Summary name="Questions">{questions.length}</Summary>
            <Summary name="Published">{detail.publications[0] ? `Version ${detail.publications[0].version}` : "Not yet published"}</Summary>
          </>
        }
        actions={
          detail.can.export && detail.publications[0] ? (
            <a className="btn" href={`/api/v1/templates/${t.id}/export?version=${detail.publications[0].version}`}>Export latest (CSV)</a>
          ) : null
        }
      />
      {t.isStarter && <Alert tone="info"><span data-testid="template-starter-note">{TEMPLATE_STARTER_NOTE}</span></Alert>}
      {t.status === "IN_REVIEW" && <Alert tone="info">This template is in review and cannot be edited until it is approved, returned or withdrawn.</Alert>}
      <div className="mt-3">
        <RecordTabs label="Template sections" tabs={TEMPLATE_TABS} current={tab} basePath={base} />
      </div>

      {tab === "builder" && (
        <div className="space-y-3">
          {detail.submissionIssues.length > 0 && (
            <Panel title="Before you submit">
              <ul data-testid="submission-issues">{detail.submissionIssues.map((i) => <li key={i.path}>{i.message}</li>)}</ul>
            </Panel>
          )}
          {detail.can.manage && t.status === "DRAFT" && (
            <Panel title="Sections">
              <TemplateSectionForm templateId={t.id} nextOrder={sections.length + 1} />
              <div className="mt-3 space-y-4">
                {sections.map((s) => (
                  <MotionlessSection key={s.id} title={s.title} description={s.description}>
                    <TemplateQuestionForm templateId={t.id} sectionId={s.id} nextOrder={questions.filter((q) => q.sectionId === s.id).length + 1} />
                    <ul className="mt-2 space-y-1">
                      {questions.filter((q) => q.sectionId === s.id).map((q) => (
                        <li key={q.id} data-question-key={q.questionKey}>{q.questionKey}: {q.prompt}</li>
                      ))}
                    </ul>
                  </MotionlessSection>
                ))}
              </div>
            </Panel>
          )}
          {detail.can.submit && (
            <Panel title="Submit">
              <TemplateSubmitButton templateId={t.id} rowVersion={t.rowVersion} contentSha256={detail.contentSha256} disabled={detail.submissionIssues.length > 0} />
            </Panel>
          )}
        </div>
      )}

      {tab === "rules" && detail.can.manage && t.status === "DRAFT" && (
        <Panel title="Conditional rules">
          <TemplateRuleForm templateId={t.id} questions={questions.map((q) => ({ id: q.id, questionKey: q.questionKey, prompt: q.prompt }))} />
        </Panel>
      )}

      {tab === "preview" && (
        <TemplatePreviewPanel templateId={t.id} questions={questions.map((q) => ({ questionKey: q.questionKey, prompt: q.prompt }))} />
      )}

      {tab === "approval" && (
        <div className="space-y-3">
          {t.status === "IN_REVIEW" && detail.can.manage && (
            <Panel title="Withdraw">
              <TemplateWithdrawForm templateId={t.id} rowVersion={t.rowVersion} />
            </Panel>
          )}
          {pending && detail.can.approve ? (
            <Panel title="Decide this step">
              <TemplateStepDecision stepId={pending.id} recordVersionId={pending.recordVersionId} contentSha256={pending.contentSha256} />
            </Panel>
          ) : (
            <Panel title="Approval">{pending ? "You cannot decide this step." : "No step is pending."}</Panel>
          )}
        </div>
      )}

      {tab === "versions" && (
        <Panel title="Published versions">
          {detail.publications.length === 0 ? (
            <p className="text-muted">Not yet published.</p>
          ) : (
            <ul>
              {detail.publications.map((p) => (
                <li key={p.id}>Version {p.version} · {p.publishedBy.name} · <Link className="link" href={`/api/v1/templates/${t.id}/export?version=${p.version}`}>Export CSV</Link></li>
              ))}
            </ul>
          )}
        </Panel>
      )}

      {tab === "history" && <Panel title="History"><p className="text-muted">See <Link className="link" href="/audit">Audit history</Link> filtered to this template.</p></Panel>}
    </>
  );
}

function MotionlessSection({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <div className="rounded border border-border p-3">
      <h3 className="font-medium">{title}</h3>
      {description && <p className="text-sm text-muted">{description}</p>}
      {children}
    </div>
  );
}