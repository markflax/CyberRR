import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { TemplatePreview } from "@/components/TemplatePreview";
import { Alert, PageHeader } from "@/components/ui";
import { STARTER_LABEL, TEMPLATE_VERSION_STATUS_LABEL } from "@/lib/assessment-templates";
import { getContext } from "@/server/auth/session";
import { AppError } from "@/server/errors";
import { getTemplateVersion, type TemplateVersionView } from "@/server/domains/assessmenttemplate/service";

type Props = { params: Promise<{ templateNumber: string; version: string }> };

export const metadata: Metadata = { title: "Template preview" };

export default async function TemplatePreviewPage({ params }: Props) {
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
  return (
    <>
      <Breadcrumbs items={[{ label: "Assessment Templates", href: "/assessments/templates" }, { label: t.templateNumber, href: `${base}?tab=versions` }, { label: `Version ${v.version}`, href: `${base}/versions/${v.version}` }, { label: "Preview" }]} />
      <PageHeader
        title={`Preview: ${t.name}, version ${v.version}`}
        description={`${TEMPLATE_VERSION_STATUS_LABEL[v.status]}. Answer the questions to see which are asked, which are required and how the answers score. Nothing you enter here is saved.`}
        actions={view.can.edit && <Link className="btn" href={`/assessments/builder/${v.id}`}>Back to the builder</Link>}
      />
      {view.starterLabel && <div className="mb-3"><Alert tone="info">{STARTER_LABEL}.</Alert></div>}
      {view.initial === null ? (
        <Alert tone="error">The conditions in this version depend on each other in a cycle, so it cannot be previewed. Fix them in the builder.</Alert>
      ) : (
        <TemplatePreview
          logic={view.logic}
          introduction={v.introduction}
          sections={view.sections.map((s) => ({
            key: s.key,
            title: s.title,
            description: s.description,
            questions: s.questions.map((q) => ({ key: q.key, helpText: q.helpText, evidenceDescription: q.evidenceDescription, findingRules: q.findingRules })),
          }))}
        />
      )}
    </>
  );
}
