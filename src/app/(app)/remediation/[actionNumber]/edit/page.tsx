import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { RemediationEditForm } from "@/components/RemediationForms";
import { Alert, PageHeader } from "@/components/ui";
import { getContext } from "@/server/auth/session";
import { AppError } from "@/server/errors";
import { getFindingFormOptions } from "@/server/domains/finding/service";
import { getRemediationDetail, type RemediationDetail } from "@/server/domains/remediation/service";

type Props = { params: Promise<{ actionNumber: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: `Edit ${(await params).actionNumber}` };
}

export default async function EditRemediationPage({ params }: Props) {
  const { actionNumber } = await params;
  const ctx = await getContext();
  let detail: RemediationDetail;
  try {
    detail = await getRemediationDetail(ctx, actionNumber);
  } catch (e) {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
  const { action: a } = detail;
  if (!detail.can.manage) return <Alert tone="error">This action cannot be edited: it is finished, its finding is closed, or your role does not allow it.</Alert>;
  const { people } = await getFindingFormOptions(ctx);
  return (
    <>
      <Breadcrumbs items={[{ label: "Remediation Actions", href: "/remediation" }, { label: a.actionNumber, href: `/remediation/${a.actionNumber}` }, { label: "Edit" }]} />
      <PageHeader title={`Edit ${a.actionNumber}`} description="The due date changes only through Change due date on the action, which records the reason." />
      <RemediationEditForm
        action={{ id: a.id, actionNumber: a.actionNumber, rowVersion: a.rowVersion }}
        people={people}
        initial={{
          title: a.title,
          description: a.description ?? "",
          ownerId: a.ownerId,
          estimatedCost: a.estimatedCost === null ? "" : a.estimatedCost.toFixed(2),
          estimatedRiskReduction: a.estimatedRiskReduction ?? "",
        }}
      />
    </>
  );
}
