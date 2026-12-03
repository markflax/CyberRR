import type { Metadata } from "next";
import { createPolicyAction } from "@/app/(app)/actions";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { PolicyDocumentForm } from "@/components/PolicyForms";
import { Alert, PageHeader } from "@/components/ui";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { getPolicyFormOptions } from "@/server/domains/policy/service";

export const metadata: Metadata = { title: "New policy document" };

export default async function NewPolicyPage() {
  const ctx = await getContext();
  if (!can(ctx, "policy.manage")) return <Alert tone="error">Your role does not allow creating policy documents.</Alert>;
  const options = await getPolicyFormOptions(ctx);
  return (
    <>
      <Breadcrumbs items={[{ label: "Policy Library", href: "/policies" }, { label: "New policy document" }]} />
      <PageHeader title="New policy document" description="Creates the document with an empty first draft. You write the text and dates in the draft, then submit it for approval." />
      <PolicyDocumentForm
        action={createPolicyAction}
        mode="create"
        cancelHref="/policies"
        people={options.people.map((p) => ({ id: p.id, name: p.title ? `${p.name} (${p.title})` : p.name }))}
        initial={{ title: "", documentType: "", ownerId: "", classification: "INTERNAL", audience: "" }}
      />
    </>
  );
}
