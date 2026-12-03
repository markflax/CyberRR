import type { Metadata } from "next";
import { RemediationRegister } from "@/app/(app)/remediation/_components/RemediationRegister";
import { Alert } from "@/components/ui";
import type { SearchParams } from "@/lib/register";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";

export const metadata: Metadata = { title: "Remediation Plans" };

export default async function ExceptionRemediationPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await getContext();
  if (!can(ctx, "finding.view") || !can(ctx, "exception.view")) return <Alert tone="error">Your role does not include viewing exception remediation plans.</Alert>;
  return (
    <RemediationRegister
      ctx={ctx}
      searchParams={await searchParams}
      path="/exceptions/remediation"
      fixedParent="EXCEPTION"
      title="Remediation Plans"
      description="The remediation actions that end each exception: what will be done, by whom and by when. An action is listed with its exception, and to its owner. Add actions from the exception's Remediation Plan tab."
    />
  );
}
