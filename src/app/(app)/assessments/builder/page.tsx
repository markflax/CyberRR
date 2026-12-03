import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState, PageHeader, Panel } from "@/components/ui";
import { getContext } from "@/server/auth/session";
import { listTemplates } from "@/server/domains/template/service";

export const metadata: Metadata = { title: "Assessment builder" };

/** Opens the most recently updated draft template, or lists templates to pick one. */
export default async function BuilderLandingPage() {
  const ctx = await getContext();
  const { templates, can } = await listTemplates(ctx);
  const drafts = templates.filter((t) => t.status === "DRAFT");
  if (drafts[0] && can.manage) {
    return (
      <>
        <PageHeader title="Assessment builder" description="Edit sections, questions, conditions and scoring rules." />
        <Panel title="Continue building">
          <p>
            <Link className="link" href={`/assessments/templates/${drafts[0].id}?tab=builder`}>
              {drafts[0].templateNumber} · {drafts[0].name}
            </Link>
          </p>
        </Panel>
      </>
    );
  }
  return (
    <>
      <PageHeader title="Assessment builder" description="Choose a draft template to edit." />
      <Panel title="Templates">
        {drafts.length === 0 ? (
          <EmptyState title="No draft templates">
            {can.manage ? (
              <>
                <Link className="link" href="/assessments/templates">Create a template</Link> on the register first.
              </>
            ) : (
              "You need template.manage to use the builder."
            )}
          </EmptyState>
        ) : (
          <ul className="list-disc pl-5">
            {drafts.map((t) => (
              <li key={t.id}>
                <Link className="link" href={`/assessments/templates/${t.id}?tab=builder`}>{t.name}</Link>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </>
  );
}