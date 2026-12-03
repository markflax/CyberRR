import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { SoaAddControlForm } from "@/components/SoaForms";
import { EmptyState, PageHeader, Panel } from "@/components/ui";
import { getContext } from "@/server/auth/session";
import { AppError } from "@/server/errors";
import { listSoaControlOptions } from "@/server/domains/soa/service";

type Props = { params: Promise<{ soaId: string }> };

export const metadata: Metadata = { title: "Add an organization control" };

export default async function SoaAddControlPage({ params }: Props) {
  const { soaId } = await params;
  const ctx = await getContext();
  let options: Awaited<ReturnType<typeof listSoaControlOptions>>;
  try {
    options = await listSoaControlOptions(ctx, soaId);
  } catch (e) {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
  const { soa: s, controls } = options;
  return (
    <>
      <Breadcrumbs items={[{ label: "Statement of Applicability", href: "/soa" }, { label: s.title, href: `/soa/${s.id}` }, { label: "Add an organization control" }]} />
      <PageHeader
        title="Add an organization control"
        description="Controls of your own, beyond ISO/IEC 27001 Annex A, can be added to the statement. They are recorded with the same decision, justification, evidence, owner, risks and review date."
      />
      <Panel>
        {controls.length === 0 ? (
          <EmptyState title="No control can be added">
            {s.status !== "DRAFT" ? "The statement is in review." : <>Every control you may see is already in the statement, or you may not change it. Controls are kept in the <Link className="link" href="/controls">Control Library</Link>.</>}
          </EmptyState>
        ) : (
          <SoaAddControlForm soaId={s.id} rowVersion={s.rowVersion} controls={controls} />
        )}
      </Panel>
    </>
  );
}
