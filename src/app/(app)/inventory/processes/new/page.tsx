import type { Metadata } from "next";
import { createProcessAction } from "@/app/(app)/actions";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { ProcessForm } from "@/components/InventoryForms";
import { Alert, PageHeader } from "@/components/ui";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { getInventoryFormOptions } from "@/server/domains/inventory/service";

export const metadata: Metadata = { title: "New business process" };

export default async function NewProcessPage() {
  const ctx = await getContext();
  if (!can(ctx, "inventory.manage")) return <Alert tone="error">Your role does not allow recording business processes.</Alert>;
  const options = await getInventoryFormOptions(ctx);
  return (
    <>
      <Breadcrumbs items={[{ label: "Business Processes", href: "/inventory/processes" }, { label: "New business process" }]} />
      <PageHeader title="New business process" description="Record a business process. Link the assets it depends on from its page once it is created." />
      <ProcessForm
        action={createProcessAction}
        mode="create"
        cancelHref="/inventory/processes"
        options={options}
        scopeHint={ctx.scope ? "Your access is limited to your business units, so choose one of them." : undefined}
        initial={{
          name: "",
          description: "",
          criticality: "",
          rtoMinutes: "",
          rpoMinutes: "",
          crownJewel: false,
          dataClassification: "",
          classification: "INTERNAL",
          ownerId: "",
          businessUnitId: "",
          legalEntityId: "",
          regionId: "",
        }}
      />
    </>
  );
}
