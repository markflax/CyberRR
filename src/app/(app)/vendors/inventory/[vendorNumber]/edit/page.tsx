import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { updateVendorAction } from "@/app/(app)/actions";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { VendorForm } from "@/components/VendorForms";
import { Alert, PageHeader } from "@/components/ui";
import { vendorAccessFields } from "@/lib/vendor-access";
import { getContext } from "@/server/auth/session";
import { canOnVendor } from "@/server/authz/authorize";
import { AppError } from "@/server/errors";
import { getVendorByNumber, getVendorFormOptions } from "@/server/domains/vendor/service";

type Props = { params: Promise<{ vendorNumber: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: `Edit ${(await params).vendorNumber}` };
}

export default async function EditVendorPage({ params }: Props) {
  const { vendorNumber } = await params;
  const ctx = await getContext();
  let vendor: Awaited<ReturnType<typeof getVendorByNumber>>;
  try {
    vendor = await getVendorByNumber(ctx, vendorNumber);
  } catch (e) {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
  if (!canOnVendor(ctx, "vendor.manage", vendorAccessFields(vendor))) return <Alert tone="error">You may not edit this vendor.</Alert>;
  if (vendor.retiredAt) return <Alert tone="warning">This vendor is retired. Reactivate it before making changes.</Alert>;
  const options = await getVendorFormOptions(ctx);
  return (
    <>
      <Breadcrumbs items={[{ label: "Vendor Inventory", href: "/vendors/inventory" }, { label: vendor.vendorNumber, href: `/vendors/inventory/${vendor.vendorNumber}` }, { label: "Edit" }]} />
      <PageHeader title={`Edit ${vendor.legalName}`} description="Changes are audited and need the version currently shown on the page." />
      <VendorForm
        action={(prev, formData) => updateVendorAction(vendor.id, prev, formData)}
        mode="edit"
        rowVersion={vendor.rowVersion}
        cancelHref={`/vendors/inventory/${vendor.vendorNumber}`}
        selectedBusinessUnits={vendor.businessUnits.map((b) => b.businessUnitId)}
        options={options}
        scopeHint={ctx.scope ? "Choose at least one business unit inside your access." : undefined}
        initial={{
          legalName: vendor.legalName,
          tradingName: vendor.tradingName ?? "",
          parentVendorId: vendor.parentVendorId ?? "",
          website: vendor.website ?? "",
          headquarters: vendor.headquarters ?? "",
          category: vendor.category ?? "",
          classification: vendor.classification,
          contractSummary: vendor.contractSummary ?? "",
          processesPersonalInfo: vendor.processesPersonalInfo,
          privilegedAccess: vendor.privilegedAccess,
          networkConnectivity: vendor.networkConnectivity,
          productionAccess: vendor.productionAccess,
          usesSubprocessors: vendor.usesSubprocessors,
          businessOwnerId: vendor.businessOwnerId ?? "",
          relationshipManagerId: vendor.relationshipManagerId ?? "",
          procurementOwnerId: vendor.procurementOwnerId ?? "",
          securityOwnerId: vendor.securityOwnerId ?? "",
          legalOwnerId: vendor.legalOwnerId ?? "",
        }}
      />
    </>
  );
}