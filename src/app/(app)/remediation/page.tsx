import type { Metadata } from "next";
import { Alert } from "@/components/ui";
import type { SearchParams } from "@/lib/register";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { RemediationRegister } from "./_components/RemediationRegister";

export const metadata: Metadata = { title: "Remediation Actions" };

export default async function RemediationPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await getContext();
  if (!can(ctx, "finding.view")) return <Alert tone="error">Your role does not include viewing remediation actions.</Alert>;
  return (
    <RemediationRegister
      ctx={ctx}
      searchParams={await searchParams}
      path="/remediation"
      title="Remediation Actions"
      description="Remediation actions of findings and the remediation plans of exceptions. The original due date of every action is kept; each change of due date is recorded with a reason. Completion is reported by the owner and validated by someone else. Risk treatments are listed on their risks."
    />
  );
}
