import type { Metadata } from "next";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { LibraryItemForm, LibraryRetireForm } from "@/components/TemplateForms";
import { Badge, EmptyState, PageHeader, Panel } from "@/components/ui";
import { QUESTION_TYPE_LABEL } from "@/lib/assessment-templates";
import { fmtDate } from "@/lib/format";
import { getContext } from "@/server/auth/session";
import { listLibrary } from "@/server/domains/assessmenttemplate/service";

export const metadata: Metadata = { title: "Question library" };

export default async function QuestionLibraryPage() {
  const ctx = await getContext();
  const { items, can } = await listLibrary(ctx);
  return (
    <>
      <Breadcrumbs items={[{ label: "Assessment Builder", href: "/assessments/builder" }, { label: "Question library" }]} />
      <PageHeader
        title="Question library"
        description="Reusable questions. Adding one to a template copies it, so later edits here do not change any template; retiring one stops it being offered."
      />
      <div className="space-y-3">
        <Panel title="Questions">
          {items.length === 0 ? (
            <EmptyState title="The library is empty">{can.manage ? "Add a question below, or save one from the builder." : undefined}</EmptyState>
          ) : (
            <ul className="divide-y divide-line" data-testid="library-items">
              {items.map((i) => (
                <li key={i.id} className="space-y-1 p-3" data-library-item={i.id}>
                  <p>
                    <Badge className="border-line">{i.category}</Badge> {i.prompt} <span className="text-muted">({QUESTION_TYPE_LABEL[i.type]}; used {i.uses} time{i.uses === 1 ? "" : "s"}; added by {i.createdBy.name} on {fmtDate(i.createdAt)})</span>
                  </p>
                  {i.retiredAt && <p className="text-muted">Retired {fmtDate(i.retiredAt)}: {i.retireReason}</p>}
                  {can.manage && !i.retiredAt && (
                    <details>
                      <summary className="cursor-pointer text-sm">Edit or retire</summary>
                      <LibraryItemForm itemId={i.id} rowVersion={i.rowVersion} values={i} />
                      <LibraryRetireForm itemId={i.id} rowVersion={i.rowVersion} />
                    </details>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Panel>
        {can.manage && (
          <Panel title="Add a question">
            <LibraryItemForm itemId={null} />
          </Panel>
        )}
      </div>
    </>
  );
}
