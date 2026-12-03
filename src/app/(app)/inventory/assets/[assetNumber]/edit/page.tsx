import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { updateAssetAction } from "@/app/(app)/actions";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { AssetForm } from "@/components/InventoryForms";
import { Alert, PageHeader } from "@/components/ui";
import { getContext } from "@/server/auth/session";
import { canOnAsset } from "@/server/authz/authorize";
import { AppError } from "@/server/errors";
import { editBlocker } from "@/server/domains/inventory/rules";
import { getAssetByNumber, getInventoryFormOptions } from "@/server/domains/inventory/service";

type Props = { params: Promise<{ assetNumber: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: `Edit ${(await params).assetNumber}` };
}

export default async function EditAssetPage({ params }: Props) {
  const { assetNumber } = await params;
  const ctx = await getContext();
  let asset;
  try {
    asset = await getAssetByNumber(ctx, assetNumber);
  } catch (e) {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
  const crumbs = <Breadcrumbs items={[{ label: "Asset Inventory", href: "/inventory/assets" }, { label: asset.assetNumber, href: `/inventory/assets/${asset.assetNumber}` }, { label: "Edit" }]} />;
  if (!canOnAsset(ctx, "inventory.manage", asset)) return <>{crumbs}<Alert tone="error">Your role does not allow changing this asset.</Alert></>;
  const blocked = editBlocker("asset", asset);
  if (blocked) return <>{crumbs}<Alert tone="warning">{blocked}</Alert></>;
  const options = await getInventoryFormOptions(ctx);
  return (
    <>
      {crumbs}
      <PageHeader title={`Edit ${asset.assetNumber}`} description="Changes are recorded in the asset's history with the previous values." />
      <AssetForm
        action={updateAssetAction.bind(null, asset.id)}
        mode="edit"
        rowVersion={asset.rowVersion}
        cancelHref={`/inventory/assets/${asset.assetNumber}`}
        options={options}
        scopeHint={ctx.scope ? "Your access is limited to your business units, so choose one of them." : undefined}
        initial={{
          name: asset.name,
          description: asset.description ?? "",
          kind: asset.kind,
          crownJewel: asset.crownJewel,
          dataClassification: asset.dataClassification ?? "",
          classification: asset.classification,
          businessOwnerId: asset.businessOwnerId ?? "",
          technicalOwnerId: asset.technicalOwnerId ?? "",
          businessUnitId: asset.businessUnitId ?? "",
          legalEntityId: asset.legalEntityId ?? "",
          regionId: asset.regionId ?? "",
        }}
      />
    </>
  );
}
