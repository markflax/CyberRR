import type { Metadata } from "next";
import Link from "next/link";
import { TemplateCreateForm } from "@/components/TemplateForms";
import { EmptyState, PageHeader, Panel, StatusBadge } from "@/components/ui";
import { ASSESSMENT_TYPE_LABEL, TEMPLATE_STARTER_NOTE, TEMPLATE_STATUS_LABEL, assessmentTypeOptions } from "@/lib/template";
import { getContext } from "@/server/auth/session";
import { listTemplates } from "@/server/domains/template/service";

export const metadata: Metadata = { title: "Assessment templates" };

export default async function TemplateRegisterPage() {
  const ctx = await getContext();
  const { templates, can } = await listTemplates(ctx);
  return (
    <>
      <PageHeader
        title="Assessment templates"
        description="Configurable questionnaires with sections, conditional questions, scoring and control mappings. Approval publishes an immutable numbered version."
      />
      <div className="space-y-3">
        <Panel title="Templates" actions={<span className="text-muted text-sm">{TEMPLATE_STARTER_NOTE}</span>}>
          {templates.length === 0 ? (
            <EmptyState title="No templates yet">{can.manage ? "Create one below or open the builder." : "A cyber risk manager or CISO prepares templates."}</EmptyState>
          ) : (
            <table className="w-full border-collapse" data-testid="template-list">
              <thead>
                <tr>{["Template", "Type", "Status", "Sections", "Questions", "Latest published"].map((h) => <th key={h} scope="col" className="th">{h}</th>)}</tr>
              </thead>
              <tbody>
                {templates.map((t) => (
                  <tr key={t.id}>
                    <td className="td min-w-56">
                      <Link className="link" href={`/assessments/templates/${t.id}`}>{t.templateNumber} · {t.name}</Link>
                      {t.isStarter && <p className="text-xs text-muted">Starter template</p>}
                    </td>
                    <td className="td">{ASSESSMENT_TYPE_LABEL[t.assessmentType]}</td>
                    <td className="td"><StatusBadge value={TEMPLATE_STATUS_LABEL[t.status]} /></td>
                    <td className="td tabular-nums">{t.counts.sections}</td>
                    <td className="td tabular-nums">{t.counts.questions}</td>
                    <td className="td">{t.latest ? `Version ${t.latest.version}` : <span className="text-muted">Not yet published</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
        {can.manage && (
          <Panel title="Create a template">
            <TemplateCreateForm types={assessmentTypeOptions()} />
          </Panel>
        )}
      </div>
    </>
  );
}