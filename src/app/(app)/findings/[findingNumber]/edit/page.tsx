import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { FindingForm } from "@/components/FindingForms";
import { Alert, PageHeader } from "@/components/ui";
import { getContext } from "@/server/auth/session";
import { AppError } from "@/server/errors";
import { untriagedBlocker } from "@/server/domains/finding/rules";
import { getFindingDetail, getFindingFormOptions, type FindingDetail } from "@/server/domains/finding/service";
import { isoDay } from "@/server/validation";

type Props = { params: Promise<{ findingNumber: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: `Edit ${(await params).findingNumber}` };
}

export default async function EditFindingPage({ params }: Props) {
  const { findingNumber } = await params;
  const ctx = await getContext();
  let detail: FindingDetail;
  try {
    detail = await getFindingDetail(ctx, findingNumber);
  } catch (e) {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
  const { finding: f } = detail;
  const untriaged = untriagedBlocker(f.status);
  if (untriaged) return <Alert tone="error">{untriaged}</Alert>;
  if (!detail.can.manage) return <Alert tone="error">Your role does not allow editing this finding.</Alert>;
  if (f.status === "CLOSED") return <Alert tone="error">A closed finding cannot be edited. Reopen it first.</Alert>;
  const options = await getFindingFormOptions(ctx);
  return (
    <>
      <Breadcrumbs items={[{ label: "Findings", href: "/findings" }, { label: f.findingNumber, href: `/findings/${f.findingNumber}` }, { label: "Edit" }]} />
      <PageHeader title={`Edit ${f.findingNumber}`} />
      <FindingForm
        finding={{ id: f.id, findingNumber: f.findingNumber, rowVersion: f.rowVersion }}
        options={{ ...options, people: options.people.map((p) => ({ id: p.id, name: p.title ? `${p.name} — ${p.title}` : p.name })) }}
        initial={{
          title: f.title,
          description: f.description,
          source: f.source,
          sourceReference: f.sourceReference ?? "",
          kind: f.kind,
          severity: f.severity,
          rootCause: f.rootCause ?? "",
          businessImpact: f.businessImpact ?? "",
          recommendation: f.recommendation ?? "",
          evidenceReference: f.evidenceReference ?? "",
          classification: f.classification,
          businessUnitId: f.businessUnitId ?? "",
          legalEntityId: f.legalEntityId ?? "",
          regionId: f.regionId ?? "",
          ownerId: f.ownerId ?? "",
          identifiedOn: isoDay(f.identifiedOn),
          targetDate: isoDay(f.targetDate),
        }}
      />
    </>
  );
}
