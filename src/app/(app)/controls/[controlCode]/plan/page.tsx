import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { TestPlanForm } from "@/components/ControlTestForms";
import { Alert, PageHeader } from "@/components/ui";
import { TEST_FREQUENCY_OPTIONS } from "@/lib/controltests";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { AppError } from "@/server/errors";
import { getControlDetail, type ControlDetail } from "@/server/domains/control/service";
import { getControlTesting, getTestFormOptions } from "@/server/domains/controltest/service";
import { isoDay, todayUtc } from "@/server/validation";

type Props = { params: Promise<{ controlCode: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: `Test plan for ${(await params).controlCode}` };
}

export default async function TestPlanPage({ params }: Props) {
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
  if (!can(ctx, "control.planTests")) return <Alert tone="error">Your role does not allow keeping test plans.</Alert>;
  const [testing, options] = await Promise.all([getControlTesting(ctx, control.id), getTestFormOptions(ctx)]);
  const plan = testing.schedule?.plan ?? null;
  const back = `/controls/${control.controlCode}?tab=testing`;
  return (
    <>
      <Breadcrumbs items={[{ label: "Control Library", href: "/controls" }, { label: control.controlCode, href: back }, { label: "Test plan" }]} />
      <PageHeader title={`${plan ? "Edit" : "Create"} the test plan for ${control.controlCode}`} description={control.name} />
      <TestPlanForm
        target={plan ? { planId: plan.id } : { controlId: control.id }}
        rowVersion={plan?.rowVersion}
        cancelHref={back}
        people={options.people.filter((p) => p.id !== testing.control.operatorId).map((p) => ({ id: p.id, name: p.title ? `${p.name} — ${p.title}` : p.name }))}
        initial={{
          frequency: plan?.frequency ?? (control.testingFrequency && TEST_FREQUENCY_OPTIONS.some((o) => o.id === control.testingFrequency) ? control.testingFrequency : ""),
          procedure: plan?.procedure ?? "",
          population: plan?.population ?? "",
          samplingMethod: plan?.samplingMethod ?? "",
          sampleSize: plan?.sampleSize ? String(plan.sampleSize) : "",
          testsDesign: plan?.testsDesign ?? true,
          testsOperating: plan?.testsOperating ?? true,
          firstDueOn: plan ? isoDay(plan.firstDueOn) : isoDay(todayUtc()),
          testerId: plan?.testerId ?? "",
        }}
      />
    </>
  );
}
