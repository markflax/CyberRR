import type { Metadata } from "next";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { ControlTestForm } from "@/components/ControlTestForms";
import { Alert, PageHeader } from "@/components/ui";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { getTestFormOptions } from "@/server/domains/controltest/service";
import { todayUtc } from "@/server/validation";

export const metadata: Metadata = { title: "Record a control test" };

export default async function NewControlTestPage({ searchParams }: { searchParams: Promise<{ control?: string }> }) {
  const ctx = await getContext();
  if (!can(ctx, "control.test")) return <Alert tone="error">Your role does not allow recording control tests.</Alert>;
  const { control } = await searchParams;
  const options = await getTestFormOptions(ctx);
  const testable = options.controls.filter((c) => c.operatorId !== ctx.userId);
  const today = todayUtc().toISOString().slice(0, 10);
  return (
    <>
      <Breadcrumbs items={[{ label: "Control testing", href: "/controls/tests" }, { label: "Record a test" }]} />
      <PageHeader title="Record a control test" description="The test opens as a draft. Complete the result, the conclusions and the working papers, then submit it for independent review. Controls you operate are not offered: nobody tests a control they operate." />
      <ControlTestForm
        controls={testable.map((c) => ({ id: c.controlCode, name: `${c.controlCode} ${c.name}` }))}
        initial={{
          controlCode: testable.some((c) => c.controlCode === control) ? (control ?? "") : "",
          periodStart: "",
          periodEnd: today,
          procedurePerformed: "",
          populationDescription: "",
          sampleSize: "",
          sampleSelection: "",
          exceptionsFound: "",
          expectedResult: "",
          actualResult: "",
          designConclusion: "NOT_TESTED",
          operatingConclusion: "NOT_TESTED",
          evidenceReference: "",
          deficiencySeverity: "",
          deficiencyRootCause: "",
          deficiencyImpact: "",
          proposedClassification: "",
        }}
      />
    </>
  );
}
