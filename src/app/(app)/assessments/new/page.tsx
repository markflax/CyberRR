import type { Metadata } from "next";
import Link from "next/link";
import { AssessmentDetailsForm } from "@/components/AssessmentForms";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { Alert, EmptyState, PageHeader, Panel } from "@/components/ui";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { getAssessmentFormOptions } from "@/server/domains/assessmentrecord/service";

export const metadata: Metadata = { title: "New assessment" };

export default async function NewAssessmentPage() {
  const ctx = await getContext();
  if (!can(ctx, "assessment.manage")) return <Alert tone="error">Your role does not include setting up assessments.</Alert>;
  const options = await getAssessmentFormOptions(ctx);
  return (
    <>
      <Breadcrumbs items={[{ label: "All Assessments", href: "/assessments/all" }, { label: "New assessment" }]} />
      <PageHeader
        title="New assessment"
        description="Set up an assessment on a published template version. It is scored under the organization's active scoring model version, which is recorded with it. It starts as a draft; launch it to hand it to the lead assessor and the people assigned questions."
      />
      <Panel title="Set-up">
        {options.templates.length === 0 ? (
          <EmptyState title="No published templates">
            {can(ctx, "template.view") ? <Link className="link" href="/assessments/templates">Publish a template first</Link> : "A template must be published before an assessment can be set up."}
          </EmptyState>
        ) : (
          <AssessmentDetailsForm options={options} />
        )}
      </Panel>
    </>
  );
}
