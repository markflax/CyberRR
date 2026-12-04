import type { Metadata } from "next";
import { createVendorAction } from "@/app/(app)/actions";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { VendorForm } from "@/components/VendorForms";
import { Alert, PageHeader } from "@/components/ui";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { getVendorFormOptions } from "@/server/domains/vendor/service";

export const metadata: Metadata = { title: "New vendor" };

export default async function NewVendorPage() {
  const ctx = await getContext();
  if (!can(ctx, "vendor.manage")) return <Alert tone="error">Your role does not allow recording vendors.</Alert>;
  const options = await getVendorFormOptions(ctx);
  return (
    <>
      <Breadcrumbs items={[{ label: "Vendor Inventory", href: "/vendors/inventory" }, { label: "New vendor" }]} />
      <PageHeader title="New vendor" description="Record a third party. Owners and business units decide who can see and change it. Tiering is recorded after the vendor is created." />
      <VendorForm
        action={createVendorAction}
        mode="create"
        cancelHref="/vendors/inventory"
        selectedBusinessUnits={[]}
        options={options}
        scopeHint={ctx.scope ? "Your access is limited to your business units; choose at least one of them." : undefined}
        initial={{
          legalName: "",
          tradingName: "",
          parentVendorId: "",
          website: "",
          headquarters: "",
          category: "",
          classification: "INTERNAL",
          contractSummary: "",
          processesPersonalInfo: false,
          privilegedAccess: false,
          networkConnectivity: false,
          productionAccess: false,
          usesSubprocessors: false,
          businessOwnerId: "",
          relationshipManagerId: "",
          procurementOwnerId: "",
          securityOwnerId: "",
          legalOwnerId: "",
        }}
      />
    </>
  );
}