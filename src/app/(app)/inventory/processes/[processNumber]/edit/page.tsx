import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { updateProcessAction } from "@/app/(app)/actions";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { ProcessForm } from "@/components/InventoryForms";
import { Alert, PageHeader } from "@/components/ui";
import { getContext } from "@/server/auth/session";
import { canOnProcess } from "@/server/authz/authorize";
import { AppError } from "@/server/errors";
import { editBlocker } from "@/server/domains/inventory/rules";
import { getInventoryFormOptions, getProcessByNumber } from "@/server/domains/inventory/service";

type Props = { params: Promise<{ processNumber: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: `Edit ${(await params).processNumber}` };
}

export default async function EditProcessPage({ params }: Props) {
  const { processNumber } = await params;
  const ctx = await getContext();
  let process;
  try {
    process = await getProcessByNumber(ctx, processNumber);
  } catch (e) {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
  const path = `/inventory/processes/${process.processNumber}`;
  const crumbs = <Breadcrumbs items={[{ label: "Business Processes", href: "/inventory/processes" }, { label: process.processNumber, href: path }, { label: "Edit" }]} />;
  if (!canOnProcess(ctx, "inventory.manage", process)) return <>{crumbs}<Alert tone="error">Your role does not allow changing this business process.</Alert></>;
  const blocked = editBlocker("business process", process);
  if (blocked) return <>{crumbs}<Alert tone="warning">{blocked}</Alert></>;
  const options = await getInventoryFormOptions(ctx);
  return (
    <>
      {crumbs}
      <PageHeader title={`Edit ${process.processNumber}`} description="Changes are recorded in the process's history with the previous values." />
      <ProcessForm
        action={updateProcessAction.bind(null, process.id)}
        mode="edit"
        rowVersion={process.rowVersion}
        cancelHref={path}
        options={options}
        scopeHint={ctx.scope ? "Your access is limited to your business units, so choose one of them." : undefined}
        initial={{
          name: process.name,
          description: process.description ?? "",
          criticality: process.criticality ?? "",
          rtoMinutes: process.rtoMinutes == null ? "" : String(process.rtoMinutes),
          rpoMinutes: process.rpoMinutes == null ? "" : String(process.rpoMinutes),
          crownJewel: process.crownJewel,
          dataClassification: process.dataClassification ?? "",
          classification: process.classification,
          ownerId: process.ownerId ?? "",
          businessUnitId: process.businessUnitId ?? "",
          legalEntityId: process.legalEntityId ?? "",
          regionId: process.regionId ?? "",
        }}
      />
    </>
  );
}
