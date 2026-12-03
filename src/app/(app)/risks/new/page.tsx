import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createRiskAction, proposeRiskAction } from "@/app/(app)/actions";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { RiskForm } from "@/components/RiskForm";
import { Alert, PageHeader } from "@/components/ui";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { AppError } from "@/server/errors";
import { getExceptionRiskProposal, getFindingRiskProposal } from "@/server/domains/finding/proposal";
import { getRiskFormOptions } from "@/server/domains/risk/service";

type Proposal = Awaited<ReturnType<typeof getFindingRiskProposal>> | Awaited<ReturnType<typeof getExceptionRiskProposal>>;

async function loadProposal(ctx: Parameters<typeof getFindingRiskProposal>[0], q: { fromFinding?: string; fromException?: string }): Promise<Proposal | string | null> {
  try {
    if (q.fromFinding) return await getFindingRiskProposal(ctx, q.fromFinding);
    if (q.fromException) return await getExceptionRiskProposal(ctx, q.fromException);
    return null;
  } catch (e) {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    if (e instanceof AppError && (e.code === "FORBIDDEN" || e.code === "WORKFLOW")) return e.message;
    throw e;
  }
}

export const metadata: Metadata = { title: "New risk" };

export default async function NewRiskPage({ searchParams }: { searchParams: Promise<{ fromFinding?: string; fromException?: string }> }) {
  const ctx = await getContext();
  if (!can(ctx, "risk.create")) {
    return <Alert tone="error">Your role does not allow creating risks.</Alert>;
  }
  const proposal = await loadProposal(ctx, await searchParams);
  if (typeof proposal === "string") return <Alert tone="error">{proposal}</Alert>;
  const options = await getRiskFormOptions(ctx);
  const canAssignOwner = can(ctx, "risk.assignOwner");
  return (
    <>
      <Breadcrumbs items={[{ label: "Cyber Risk Register", href: "/risks" }, { label: "New risk" }]} />
      <PageHeader
        title={proposal ? `Propose a risk from ${proposal.source.number}` : "New risk"}
        description="The risk is created as a Draft. It becomes active exposure once an accountable owner is assigned and it is moved to Identified."
      />
      {proposal && (
        <Alert tone="info">
          This form is prefilled from {proposal.source.kind}{" "}
          <Link className="link font-mono" href={proposal.source.kind === "finding" ? `/findings/${proposal.source.number}` : `/exceptions/${proposal.source.number}`}>
            {proposal.source.number}
          </Link>
          . Review every field and describe the risk scenario. The risk is saved as a Draft with no assessment, no score and no rating, and is linked back to {proposal.source.number}.
        </Alert>
      )}
      <RiskForm
        action={proposal ? proposeRiskAction.bind(null, { kind: proposal.source.kind, id: proposal.source.id }) : createRiskAction}
        mode="create"
        canAssignOwner={canAssignOwner}
        cancelHref={proposal ? (proposal.source.kind === "finding" ? `/findings/${proposal.source.number}` : `/exceptions/${proposal.source.number}`) : "/risks"}
        options={{
          ...options,
          ownerCandidates: canAssignOwner ? options.ownerCandidates : options.ownerCandidates.filter((p) => p.id === ctx.userId),
        }}
        initial={proposal?.prefill ?? {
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
