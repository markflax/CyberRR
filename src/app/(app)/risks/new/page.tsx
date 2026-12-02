import type { Metadata } from "next";
import { createRiskAction } from "@/app/(app)/actions";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { RiskForm } from "@/components/RiskForm";
import { Alert, PageHeader } from "@/components/ui";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { getRiskFormOptions } from "@/server/domains/risk/service";

export const metadata: Metadata = { title: "New risk" };

export default async function NewRiskPage() {
  const ctx = await getContext();
  if (!can(ctx, "risk.create")) {
    return <Alert tone="error">Your role does not allow creating risks.</Alert>;
  }
  const options = await getRiskFormOptions(ctx);
  const canAssignOwner = can(ctx, "risk.assignOwner");
  return (
    <>
      <Breadcrumbs items={[{ label: "Cyber Risk Register", href: "/risks" }, { label: "New risk" }]} />
      <PageHeader title="New risk" description="The risk is created as a Draft. It becomes active exposure once an accountable owner is assigned and it is moved to Identified." />
      <RiskForm
        action={createRiskAction}
        mode="create"
        canAssignOwner={canAssignOwner}
        cancelHref="/risks"
        options={{
          ...options,
          ownerCandidates: canAssignOwner ? options.ownerCandidates : options.ownerCandidates.filter((p) => p.id === ctx.userId),
        }}
        initial={{
          title: "",
          executiveSummary: "",
          description: "",
          threatOrCondition: "",
          riskEvent: "",
          affectedAssetOrProcess: "",
          businessConsequence: "",
          categoryId: "",
          riskSource: "",
          threatSource: "",
          vulnerability: "",
          rootCause: "",
          dateIdentified: new Date().toISOString().slice(0, 10),
          classification: "INTERNAL",
          legalEntityId: "",
          regionId: "",
          businessUnitId: "",
          ownerId: "",
          executiveSponsorId: "",
          securityRiskManagerId: "",
        }}
      />
    </>
  );
}
