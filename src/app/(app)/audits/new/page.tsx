import type { Metadata } from "next";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { AuditEngagementCreateForm } from "@/components/AuditEngagementForms";
import { Alert, PageHeader, Panel } from "@/components/ui";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { getExceptionFormOptions } from "@/server/domains/exception/service";
import { isoDay } from "@/server/validation";

export const metadata: Metadata = { title: "New audit engagement" };

export default async function NewAuditEngagementPage() {
  const ctx = await getContext();
  if (!can(ctx, "audit.engagement.manage")) {
    return <Alert tone="error">Your role does not include managing audit engagements.</Alert>;
  }
  const options = await getExceptionFormOptions(ctx);
  const periodStart = isoDay(new Date());
  const periodEnd = `${new Date().getUTCFullYear()}-12-31`;

  return (
    <>
      <Breadcrumbs items={[{ label: "Audit engagements", href: "/audits" }, { label: "New engagement" }]} />
      <PageHeader title="New audit engagement" description="Record the engagement scope and internal owner before opening provided-by-client requests." />
      <Panel title="Engagement details">
        <AuditEngagementCreateForm ownerId={ctx.userId} people={options.people} periodStart={periodStart} periodEnd={periodEnd} />
      </Panel>
    </>
  );
}