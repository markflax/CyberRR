import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { RecordHeader, SummaryItem as Summary } from "@/components/record/RecordHeader";
import { TemplateBuilder, VersionDetailsForm } from "@/components/TemplateBuilder";
import { TemplateContentView } from "@/components/TemplateContentView";
import { VersionSubmitButton, VersionWithdrawForm } from "@/components/TemplateForms";
import { Alert, Badge, Panel, StatusBadge } from "@/components/ui";
import { STARTER_LABEL, TEMPLATE_VERSION_STATUS_LABEL } from "@/lib/assessment-templates";
import { getContext } from "@/server/auth/session";
import { AppError } from "@/server/errors";
import { getBuilderVersion, type BuilderVersion } from "@/server/domains/assessmenttemplate/service";

type Props = { params: Promise<{ versionId: string }> };

export const metadata: Metadata = { title: "Assessment Builder" };

export default async function BuilderVersionPage({ params }: Props) {
  const { versionId } = await params;
  const ctx = await getContext();
  let view: BuilderVersion;
  try {
    view = await getBuilderVersion(ctx, versionId);
  } catch (e) {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
  const v = view.version;
  const t = v.template;
  const templateBase = `/assessments/templates/${t.templateNumber}`;
  const questions = view.sections.reduce((n, s) => n + s.questions.length, 0);
  return (
    <>
      <Breadcrumbs items={[{ label: "Assessment Builder", href: "/assessments/builder" }, { label: `${t.templateNumber} version ${v.version}` }]} />
      <RecordHeader
        identifier={`${t.templateNumber} version ${v.version}`}
        testId="builder-header"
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
            <Summary name="Based on">{view.previousPublished ? `Published version ${view.previousPublished}` : "No published version yet"}</Summary>
            <Summary name="Fingerprint"><span className="font-mono text-xs">{view.contentSha256.slice(0, 12)}</span></Summary>
          </>
        }
        actions={
          <div className="flex flex-wrap gap-2">
            <Link className="btn" href={`${templateBase}/versions/${v.version}/preview`}>Preview</Link>
            <Link className="btn" href={templateBase}>Template page</Link>
          </div>
        }
      />
      {view.editRefusal && <Alert tone="info"><span data-testid="builder-refusal">{view.editRefusal}</span></Alert>}
      <div className="mt-3 space-y-3">
        {view.can.edit && (
          <Panel title="Version details">
            <VersionDetailsForm key={v.rowVersion} versionId={v.id} rowVersion={v.rowVersion} introduction={v.introduction} changeSummary={v.changeSummary} />
          </Panel>
        )}
        {view.can.edit ? (
          <TemplateBuilder
            versionId={v.id}
            rowVersion={v.rowVersion}
            sections={view.sections}
            library={view.library}
            controls={view.controls}
            canMapControls={view.can.mapControls}
            canSaveToLibrary={view.can.saveToLibrary}
          />
        ) : (
          <TemplateContentView sections={view.sections} />
        )}
        {view.can.submit && (
          <Panel title="Submit for publication">
            <div className="space-y-2 p-3">
              {view.unchangedSinceVersion !== null && <p className="text-muted">This draft is the same as published version {view.unchangedSinceVersion}.</p>}
              {view.issues.length > 0 ? (
                <div data-testid="submission-issues">
                  <p className="label">Before it can be submitted</p>
                  <ul className="list-disc pl-5 text-moderate">{view.issues.slice(0, 15).map((i) => <li key={i.path + i.message}>{i.message}</li>)}</ul>
                  {view.issues.length > 15 && <p className="text-muted">and {view.issues.length - 15} more.</p>}
                </div>
              ) : (
                <p className="text-muted">Ready to submit. A CISO or cyber risk manager who did not edit this version approves its publication.</p>
              )}
              <VersionSubmitButton versionId={v.id} rowVersion={v.rowVersion} contentSha256={view.contentSha256} blocked={view.issues.length > 0} />
            </div>
          </Panel>
        )}
        {v.status === "IN_REVIEW" && (
          <Panel title="In review">
            <div className="p-3">
              <VersionWithdrawForm versionId={v.id} rowVersion={v.rowVersion} />
            </div>
          </Panel>
        )}
      </div>
    </>
  );
}
