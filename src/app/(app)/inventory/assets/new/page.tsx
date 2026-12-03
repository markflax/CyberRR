import type { Metadata } from "next";
import { createAssetAction } from "@/app/(app)/actions";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { AssetForm } from "@/components/InventoryForms";
import { Alert, PageHeader } from "@/components/ui";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { getInventoryFormOptions } from "@/server/domains/inventory/service";

export const metadata: Metadata = { title: "New asset" };

export default async function NewAssetPage() {
  const ctx = await getContext();
  if (!can(ctx, "inventory.manage")) return <Alert tone="error">Your role does not allow recording assets.</Alert>;
  const options = await getInventoryFormOptions(ctx);
  return (
    <>
      <Breadcrumbs items={[{ label: "Asset Inventory", href: "/inventory/assets" }, { label: "New asset" }]} />
      <PageHeader title="New asset" description="Record an application, system or other asset. Its owners and business unit decide who can see and change it." />
      <AssetForm
        action={createAssetAction}
        mode="create"
        cancelHref="/inventory/assets"
        options={options}
        scopeHint={ctx.scope ? "Your access is limited to your business units, so choose one of them." : undefined}
        initial={{
          name: "",
          description: "",
          kind: "",
          crownJewel: false,
          dataClassification: "",
          classification: "INTERNAL",
          businessOwnerId: "",
          technicalOwnerId: "",
          businessUnitId: "",
          legalEntityId: "",
          regionId: "",
        }}
      />
    </>
  );
}
