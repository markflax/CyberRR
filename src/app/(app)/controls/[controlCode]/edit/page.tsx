import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { ControlForm } from "@/components/ControlForms";
import { Alert, PageHeader } from "@/components/ui";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { AppError } from "@/server/errors";
import { getControlDetail, getControlFormOptions, type ControlDetail } from "@/server/domains/control/service";

type Props = { params: Promise<{ controlCode: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: `Edit ${(await params).controlCode}` };
}

export default async function EditControlPage({ params }: Props) {
  const { controlCode } = await params;
  const ctx = await getContext();
  let detail: ControlDetail;
  try {
    detail = await getControlDetail(ctx, controlCode);
  } catch (e) {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
  const { control } = detail;
  const crumbs = <Breadcrumbs items={[{ label: "Control Library", href: "/controls" }, { label: control.controlCode, href: `/controls/${control.controlCode}` }, { label: "Edit" }]} />;
  if (!can(ctx, "control.manage")) return <>{crumbs}<Alert tone="error">Your role does not allow changing controls.</Alert></>;
  const { people: active } = await getControlFormOptions(ctx);
  const people = active.map((p) => ({ id: p.id, name: p.title ? `${p.name} — ${p.title}` : p.name }));
  // People already named on the control stay selectable even if they have since been deactivated.
  for (const person of [control.owner, control.operator, control.businessOwner]) {
    if (person && !people.some((p) => p.id === person.id)) people.push({ id: person.id, name: `${person.name} (inactive)` });
  }
  return (
    <>
      {crumbs}
      <PageHeader title={`Edit ${control.controlCode}`} description="Changes are recorded in the control's history with the previous values. Key control and SOX relevance are changed with Change designation on the control." />
      <ControlForm
        people={people}
        control={{
          id: control.id,
          controlCode: control.controlCode,
          rowVersion: control.rowVersion,
          values: {
            name: control.name,
            objective: control.objective ?? "",
            description: control.description ?? "",
            nature: control.nature,
            automation: control.automation,
            implementationStatus: control.implementationStatus,
            domain: control.domain ?? "",
            category: control.category ?? "",
            controlType: control.controlType ?? "",
            ownerId: control.ownerId ?? "",
            operatorId: control.operatorId ?? "",
            businessOwnerId: control.businessOwnerId ?? "",
            frequency: control.frequency ?? "",
            testingFrequency: control.testingFrequency ?? "",
            maturity: control.maturity ?? "",
            implementationDescription: control.implementationDescription ?? "",
            evidenceRequirements: control.evidenceRequirements ?? "",
          },
        }}
      />
    </>
  );
}
