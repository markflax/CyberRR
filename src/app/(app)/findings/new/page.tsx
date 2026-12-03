import type { Metadata } from "next";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { FindingForm } from "@/components/FindingForms";
import { Alert, PageHeader } from "@/components/ui";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { getFindingFormOptions } from "@/server/domains/finding/service";
import { todayUtc } from "@/server/validation";

export const metadata: Metadata = { title: "New finding" };

export default async function NewFindingPage() {
  const ctx = await getContext();
  if (!can(ctx, "finding.create")) return <Alert tone="error">Your role does not allow recording findings.</Alert>;
  const options = await getFindingFormOptions(ctx);
  return (
    <>
      <Breadcrumbs items={[{ label: "Findings", href: "/findings" }, { label: "New finding" }]} />
      <PageHeader title="New finding" description="The finding opens as Open. Link affected assets and related controls from its page, add remediation actions, and propose a risk if the finding describes one." />
      <FindingForm
        options={{ ...options, people: options.people.map((p) => ({ id: p.id, name: p.title ? `${p.name} — ${p.title}` : p.name })) }}
        initial={{
          title: "",
          description: "",
          source: "",
          sourceReference: "",
          kind: "FINDING",
          severity: "",
          rootCause: "",
          businessImpact: "",
          recommendation: "",
          evidenceReference: "",
          classification: "INTERNAL",
          businessUnitId: "",
          legalEntityId: "",
          regionId: "",
          ownerId: "",
          identifiedOn: todayUtc().toISOString().slice(0, 10),
          targetDate: "",
        }}
      />
    </>
  );
}
