import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { updatePolicyDocumentAction } from "@/app/(app)/actions";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { PolicyDocumentForm } from "@/components/PolicyForms";
import { Alert, PageHeader } from "@/components/ui";
import { getContext } from "@/server/auth/session";
import { AppError } from "@/server/errors";
import { getPolicyDetail, getPolicyFormOptions, type PolicyDetail } from "@/server/domains/policy/service";

type Props = { params: Promise<{ policyNumber: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: `Edit ${(await params).policyNumber}` };
}

export default async function EditPolicyPage({ params }: Props) {
  const { policyNumber } = await params;
  const ctx = await getContext();
  let detail: PolicyDetail;
  try {
    detail = await getPolicyDetail(ctx, policyNumber);
  } catch (e) {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
  const { document: doc } = detail;
  const crumbs = <Breadcrumbs items={[{ label: "Policy Library", href: "/policies" }, { label: doc.policyNumber, href: `/policies/${doc.policyNumber}` }, { label: "Edit" }]} />;
  if (!detail.can.editDocument) {
    return (
      <>
        {crumbs}
        <Alert tone="error">
          {detail.can.manage ? "The document cannot be changed while a version is in review or approved. Withdraw the version to draft first." : "Your role does not allow changing this document."}
        </Alert>
      </>
    );
  }
  const options = await getPolicyFormOptions(ctx);
  return (
    <>
      {crumbs}
      <PageHeader title={`Edit ${doc.policyNumber}`} description="The document's title, type, owner and confidentiality. They are part of the content an approver approves, so they are locked while a version is in review." />
      <PolicyDocumentForm
        action={updatePolicyDocumentAction.bind(null, doc.policyNumber)}
        mode="edit"
        rowVersion={doc.rowVersion}
        cancelHref={`/policies/${doc.policyNumber}`}
        people={options.people.map((p) => ({ id: p.id, name: p.title ? `${p.name} (${p.title})` : p.name }))}
        initial={{ title: doc.title, documentType: doc.documentType, ownerId: doc.ownerId, classification: doc.classification, audience: "" }}
      />
    </>
  );
}
