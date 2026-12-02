import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { updateRiskAction } from "@/app/(app)/actions";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { RiskForm } from "@/components/RiskForm";
import { Alert, PageHeader } from "@/components/ui";
import { fmtDate } from "@/lib/format";
import { getContext } from "@/server/auth/session";
import { canOnRisk } from "@/server/authz/authorize";
import { AppError } from "@/server/errors";
import { getRiskByNumber, getRiskFormOptions } from "@/server/domains/risk/service";

export const metadata: Metadata = { title: "Edit risk" };

export default async function EditRiskPage({ params }: { params: Promise<{ riskNumber: string }> }) {
  const { riskNumber } = await params;
  const ctx = await getContext();
  const risk = await getRiskByNumber(ctx, riskNumber).catch((e) => {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  });
  if (!canOnRisk(ctx, "risk.edit", risk)) return <Alert tone="error">You are not authorized to edit this risk.</Alert>;
  const options = await getRiskFormOptions(ctx);

  return (
    <>
      <Breadcrumbs items={[{ label: "Cyber Risk Register", href: "/risks" }, { label: risk.riskNumber, href: `/risks/${risk.riskNumber}` }, { label: "Edit" }]} />
      <PageHeader title={`Edit ${risk.riskNumber}`} description="Every change is recorded in the activity history. Ownership is changed from the risk page; ratings change only through an approved assessment." />
      {risk.approvalStatus === "PENDING" && (
        <div className="mb-3">
          <Alert tone="warning">An assessment is awaiting approval. The title, statement and category cannot be changed until it is decided.</Alert>
        </div>
      )}
      <RiskForm
        action={updateRiskAction.bind(null, risk.id)}
        mode="edit"
        rowVersion={risk.rowVersion}
        canAssignOwner={false}
        cancelHref={`/risks/${risk.riskNumber}`}
        options={options}
        initial={{
          title: risk.title,
          executiveSummary: risk.executiveSummary ?? "",
          description: risk.description ?? "",
          threatOrCondition: risk.threatOrCondition,
          riskEvent: risk.riskEvent,
          affectedAssetOrProcess: risk.affectedAssetOrProcess,
          businessConsequence: risk.businessConsequence,
          categoryId: risk.categoryId,
          riskSource: risk.riskSource ?? "",
          threatSource: risk.threatSource ?? "",
          vulnerability: risk.vulnerability ?? "",
          rootCause: risk.rootCause ?? "",
          dateIdentified: fmtDate(risk.dateIdentified),
          classification: risk.classification,
          legalEntityId: risk.legalEntityId ?? "",
          regionId: risk.regionId ?? "",
          businessUnitId: risk.businessUnitId ?? "",
          ownerId: "",
          executiveSponsorId: risk.executiveSponsorId ?? "",
          securityRiskManagerId: risk.securityRiskManagerId ?? "",
        }}
      />
    </>
  );
}
