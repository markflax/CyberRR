import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { ControlTestForm } from "@/components/ControlTestForms";
import { Alert, PageHeader } from "@/components/ui";
import { getContext } from "@/server/auth/session";
import { AppError } from "@/server/errors";
import { getControlTestDetail, type ControlTestDetail } from "@/server/domains/controltest/service";
import { isoDay } from "@/server/validation";

type Props = { params: Promise<{ testNumber: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: `Edit ${(await params).testNumber}` };
}

export default async function EditControlTestPage({ params }: Props) {
  const { testNumber } = await params;
  const ctx = await getContext();
  let detail: ControlTestDetail;
  try {
    detail = await getControlTestDetail(ctx, testNumber);
  } catch (e) {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
  const { test: t } = detail;
  if (!detail.can.edit) return <Alert tone="error">Only the tester can edit a draft test. A submitted test is returned by the reviewer first.</Alert>;
  const s = (v: string | null) => v ?? "";
  const n = (v: number | null) => (v == null ? "" : String(v));
  return (
    <>
      <Breadcrumbs items={[{ label: "Control testing", href: "/controls/tests" }, { label: t.testNumber, href: `/controls/tests/${t.testNumber}` }, { label: "Edit" }]} />
      <PageHeader title={`Edit ${t.testNumber}`} description={`${t.control.controlCode} ${t.control.name}`} />
      <ControlTestForm
        test={{ id: t.id, testNumber: t.testNumber, rowVersion: t.rowVersion }}
        controls={[]}
        initial={{
          controlCode: t.control.controlCode,
          periodStart: isoDay(t.periodStart),
          periodEnd: isoDay(t.periodEnd),
          procedurePerformed: t.procedurePerformed,
          populationDescription: s(t.populationDescription),
          sampleSize: n(t.sampleSize),
          sampleSelection: s(t.sampleSelection),
          exceptionsFound: n(t.exceptionsFound),
          expectedResult: t.expectedResult,
          actualResult: s(t.actualResult),
          designConclusion: t.designConclusion,
          operatingConclusion: t.operatingConclusion,
          evidenceReference: s(t.evidenceReference),
          deficiencySeverity: s(t.deficiencySeverity),
          deficiencyRootCause: s(t.deficiencyRootCause),
          deficiencyImpact: s(t.deficiencyImpact),
          proposedClassification: s(t.proposedClassification),
        }}
      />
    </>
  );
}
