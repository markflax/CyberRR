import type { Metadata } from "next";
import Link from "next/link";
import { StarterAddButton, TemplateCreateForm } from "@/components/TemplateForms";
import { Badge, EmptyState, PageHeader, Panel, StatusBadge } from "@/components/ui";
import { ASSESSMENT_TYPE_LABEL, STARTER_LABEL, TEMPLATE_STATUS_LABEL, TEMPLATE_VERSION_STATUS_LABEL } from "@/lib/assessment-templates";
import { fmtDate } from "@/lib/format";
import { getContext } from "@/server/auth/session";
import { listTemplates } from "@/server/domains/assessmenttemplate/service";

export const metadata: Metadata = { title: "Assessment Templates" };

export default async function TemplatesPage() {
  const ctx = await getContext();
  const { templates, starters, can } = await listTemplates(ctx);
  return (
    <>
      <PageHeader
        title="Assessment Templates"
        description="Versioned questionnaires for risk assessments: sections, questions, conditions, scoring, finding rules and the controls each question asks about. A version is published by approval and never changes afterwards; changes go into a new version."
        actions={can.manage && <Link className="btn" href="/assessments/builder">Open the builder</Link>}
      />
      <div className="space-y-3">
        <Panel title="Templates">
          {templates.length === 0 ? (
            <EmptyState title="No templates yet">{can.manage ? "Create one below or add a starter template." : "A CISO, cyber risk manager or compliance manager creates templates."}</EmptyState>
          ) : (
            <table className="w-full border-collapse" data-testid="template-list">
              <thead>
                <tr>{["Template", "Name", "Type", "Status", "Published version", "Open version", "Versions"].map((h) => <th key={h} scope="col" className="th">{h}</th>)}</tr>
              </thead>
              <tbody>
                {templates.map((t) => (
                  <tr key={t.id} data-template={t.templateNumber}>
                    <td className="td whitespace-nowrap font-mono"><Link className="link" href={`/assessments/templates/${t.templateNumber}`}>{t.templateNumber}</Link></td>
                    <td className="td min-w-56">
                      {t.name}
                      {t.starterLabel && <Badge className="ml-1 border-moderate/40 bg-moderate-bg text-moderate">{STARTER_LABEL}</Badge>}
                    </td>
                    <td className="td">{ASSESSMENT_TYPE_LABEL[t.assessmentType]}</td>
                    <td className="td"><StatusBadge value={TEMPLATE_STATUS_LABEL[t.status]} /></td>
                    <td className="td">{t.published ? `Version ${t.published.version}, ${fmtDate(t.published.publishedAt)}, ${t.published._count.questions} questions` : <span className="text-muted">Not yet published</span>}</td>
                    <td className="td">{t.open ? `Version ${t.open.version}, ${TEMPLATE_VERSION_STATUS_LABEL[t.open.status].toLowerCase()}` : <span className="text-muted">None</span>}</td>
                    <td className="td tabular-nums">{t.versions}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
        {can.manage && (
          <Panel title="Create a template">
            <TemplateCreateForm />
          </Panel>
        )}
        <Panel title="Starter templates" actions={<span className="text-muted">Original starting points written for this application. {STARTER_LABEL}.</span>}>
          <table className="w-full border-collapse" data-testid="starter-list">
            <thead>
              <tr>{["Starter", "Type", "Sections", "Questions", "Added", ""].map((h, i) => <th key={h || i} scope="col" className="th">{h}</th>)}</tr>
            </thead>
            <tbody>
              {starters.map((s) => (
                <tr key={s.key} data-starter={s.key}>
                  <td className="td min-w-64">
                    {s.name}
                    <p className="text-xs text-muted">{s.description}</p>
                  </td>
                  <td className="td">{ASSESSMENT_TYPE_LABEL[s.assessmentType]}</td>
                  <td className="td tabular-nums">{s.sections}</td>
                  <td className="td tabular-nums">{s.questions}</td>
                  <td className="td tabular-nums">{s.added === 0 ? <span className="text-muted">No</span> : `${s.added} time${s.added === 1 ? "" : "s"}`}</td>
                  <td className="td">{can.manage && <StarterAddButton starterKey={s.key} name={s.name} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      </div>
    </>
  );
}
