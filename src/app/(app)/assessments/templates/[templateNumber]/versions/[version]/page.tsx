import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { RecordHeader, SummaryItem as Summary } from "@/components/record/RecordHeader";
import { TemplateContentView } from "@/components/TemplateContentView";
import { CloneForm } from "@/components/TemplateForms";
import { Alert, Badge, Field, Panel, Prose, StatusBadge } from "@/components/ui";
import { STARTER_LABEL, TEMPLATE_VERSION_STATUS_LABEL } from "@/lib/assessment-templates";
import { fmtDateTime } from "@/lib/format";
import { TEMPLATE_SCORING_RULE } from "@/lib/template-logic";
import { getContext } from "@/server/auth/session";
import { AppError } from "@/server/errors";
import { getTemplateVersion, type TemplateVersionView } from "@/server/domains/assessmenttemplate/service";

type Props = { params: Promise<{ templateNumber: string; version: string }> };

export const metadata: Metadata = { title: "Assessment template version" };

export default async function TemplateVersionPage({ params }: Props) {
  const { templateNumber, version } = await params;
  const ctx = await getContext();
  let view: TemplateVersionView;
  try {
    view = await getTemplateVersion(ctx, templateNumber, version);
  } catch (e) {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
  const v = view.version;
  const t = v.template;
  const base = `/assessments/templates/${t.templateNumber}`;
  const questions = view.sections.reduce((n, s) => n + s.questions.length, 0);
  return (
    <>
      <Breadcrumbs items={[{ label: "Assessment Templates", href: "/assessments/templates" }, { label: t.templateNumber, href: `${base}?tab=versions` }, { label: `Version ${v.version}` }]} />
      <RecordHeader
        identifier={`${t.templateNumber} version ${v.version}`}
        testId="template-version-header"
        badges={
          <>
            <StatusBadge value={TEMPLATE_VERSION_STATUS_LABEL[v.status]} />
            {view.starterLabel && <Badge className="border-moderate/40 bg-moderate-bg text-moderate">{STARTER_LABEL}</Badge>}
          </>
        }
        title={t.name}
        summary={
          <>
            <Summary name="Sections">{view.sections.length}</Summary>
            <Summary name="Questions">{questions}</Summary>
            <Summary name="Scoring rule">{TEMPLATE_SCORING_RULE}</Summary>
            <Summary name="Published">{v.publishedAt ? `${fmtDateTime(v.publishedAt)} by ${view.publishedBy ?? "unknown"}` : "Not published"}</Summary>
          </>
        }
        actions={
          <div className="flex flex-wrap gap-2">
            <Link className="btn" href={`${base}/versions/${v.version}/preview`}>Preview</Link>
            {view.can.edit && <Link className="btn btn-primary" href={`/assessments/builder/${v.id}`}>Edit in the builder</Link>}
          </div>
        }
      />
      {(v.status === "PUBLISHED" || v.status === "SUPERSEDED") && (
        <Alert tone={view.integrity === "changed" ? "error" : "info"}>
          <span data-testid="version-integrity">
            {view.integrity === "changed"
              ? "This version's content no longer matches the fingerprint recorded when it was approved. Report this to an administrator."
              : `This version is ${v.status === "PUBLISHED" ? "published" : "superseded"} and cannot be changed. Its content matches the fingerprint recorded when it was approved.`}
          </span>
        </Alert>
      )}
      {v.status === "IN_REVIEW" && <Alert tone="info">This version is in review. It cannot be changed until it is approved, returned or withdrawn.</Alert>}
      <div className="mt-3 space-y-3">
        <Panel title="Version">
          <dl>
            <Field name="Introduction"><Prose>{v.introduction}</Prose></Field>
            <Field name="What this version changes"><Prose>{v.changeSummary}</Prose></Field>
            <Field name="Started">{fmtDateTime(v.createdAt)}</Field>
            <Field name="Fingerprint">
              <span className="font-mono text-xs">{(v.contentSha256 ?? view.contentSha256).slice(0, 16)}</span>
              {!v.contentSha256 && <span className="text-muted"> (of the current draft)</span>}
            </Field>
          </dl>
        </Panel>
        <TemplateContentView sections={view.sections} />
        {view.can.clone && (
          <Panel title={`Clone version ${v.version} into a new template`}>
            <CloneForm versionId={v.id} defaultName={`${t.name} (copy)`} />
          </Panel>
        )}
      </div>
    </>
  );
}
