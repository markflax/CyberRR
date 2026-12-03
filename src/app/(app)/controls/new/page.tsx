import type { Metadata } from "next";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { ControlForm } from "@/components/ControlForms";
import { Alert, PageHeader } from "@/components/ui";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { getControlFormOptions } from "@/server/domains/control/service";

export const metadata: Metadata = { title: "New control" };

export default async function NewControlPage() {
  const ctx = await getContext();
  const crumbs = <Breadcrumbs items={[{ label: "Control Library", href: "/controls" }, { label: "New control" }]} />;
  if (!can(ctx, "control.view") || !can(ctx, "control.manage")) return <>{crumbs}<Alert tone="error">Your role does not allow recording controls.</Alert></>;
  const { people } = await getControlFormOptions(ctx);
  return (
    <>
      {crumbs}
      <PageHeader title="New control" description="Record a control in the library. Fields left empty are saved as not recorded; nothing is filled in for you. Whether it is a key control or SOX relevant is designated afterwards by an authorized role." />
      <ControlForm people={people.map((p) => ({ id: p.id, name: p.title ? `${p.name} — ${p.title}` : p.name }))} />
    </>
  );
}
