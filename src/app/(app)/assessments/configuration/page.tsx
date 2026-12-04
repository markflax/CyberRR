import type { Metadata } from "next";
import { AssessmentConfigurationClient } from "@/components/AssessmentConfigurationClient";
import { Alert, PageHeader } from "@/components/ui";
import { can } from "@/server/authz/authorize";
import { getContext } from "@/server/auth/session";
import { getConfigurationOverview } from "@/server/domains/assessment-config/service";

export const metadata: Metadata = { title: "Assessment configuration" };

export default async function AssessmentConfigurationPage() {
  const ctx = await getContext();
  const data = await getConfigurationOverview(ctx);
  const canEdit = can(ctx, "methodology.edit");
  const canApprove = can(ctx, "methodology.approve");

  return (
    <>
      <PageHeader
        title="Assessment configuration"
        description="Scoring models for new risk assessments, treatment prioritization weights and defaults for generated findings. Changes are proposed, then approved by a different person."
      />
      <Alert tone="info">
        Prioritization uses the active weight set and never changes inherent or residual scores. Assessments keep the scoring model version they were scored under.
      </Alert>
      <AssessmentConfigurationClient data={data} canEdit={canEdit} canApprove={canApprove} userId={ctx.userId} />
    </>
  );
}