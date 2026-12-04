import type { Metadata } from "next";
import { startVendorIntakeAction } from "@/app/(app)/actions";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { VendorForm } from "@/components/VendorForms";
import { Alert, PageHeader } from "@/components/ui";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { getVendorFormOptions } from "@/server/domains/vendor/service";

export const metadata: Metadata = { title: "Start vendor intake" };

export default async function NewVendorIntakePage() {
  const ctx = await getContext();
  if (!can(ctx, "vendor.manage")) return <Alert tone="error">Your role does not allow starting vendor intake.</Alert>;
  const options = await getVendorFormOptions(ctx);
  return (
    <>
      <Breadcrumbs items={[{ label: "Vendor Intake", href: "/vendors/intake" }, { label: "Start intake" }]} />
      <PageHeader
        title="Start vendor intake"
        description="Creates a vendor in Requested status and opens the standard twelve-question intake assessment."
      />
      <VendorForm
        action={startVendorIntakeAction}
        mode="create"
        cancelHref="/vendors/intake"
        selectedBusinessUnits={[]}
        options={options}
        scopeHint={ctx.scope ? "Your access is limited to your business units; choose at least one of them." : undefined}
        submitLabel="Start intake"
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