import type { Metadata } from "next";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { ExceptionCreateForm } from "@/components/ExceptionCreateForm";
import { Alert, PageHeader, Panel } from "@/components/ui";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { getExceptionFormOptions } from "@/server/domains/exception/service";
import { findVisibleRiskByNumber } from "@/server/domains/risk/service";
import { getDb } from "@/server/db";
import { AppError } from "@/server/errors";

export const metadata: Metadata = { title: "Create exception" };

export default async function NewExceptionPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await getContext();
  if (!can(ctx, "exception.create")) return <Alert tone="error">Your role does not allow requesting exceptions.</Alert>;
  const { risk: riskParam } = await searchParams;
  const riskNumber = typeof riskParam === "string" ? riskParam : undefined;
  const [options, risk] = await Promise.all([
    getExceptionFormOptions(ctx),
    riskNumber
      ? findVisibleRiskByNumber(getDb(), ctx, riskNumber).catch((e: unknown) => {
          if (e instanceof AppError && e.code === "NOT_FOUND") return null;
          throw e;
        })
      : Promise.resolve(null),
  ]);
  return (
    <>
      <Breadcrumbs items={[{ label: "Exception Register", href: "/exceptions/register" }, { label: "Create exception" }]} />
      <PageHeader
        title="Create exception"
        description="An exception is a formally approved, time-limited deviation from a security policy, standard or control requirement. Start with a title and category; the guided form then collects the justification, scope, risk assessment, compensating controls and exit plan. Nothing is routed for approval until you submit."
      />
      {riskNumber && !risk && <Alert tone="warning">Risk {riskNumber} was not found. The exception will not be linked to a risk.</Alert>}
      <Panel>
        <ExceptionCreateForm
          categories={options.categories.map((c) => ({ id: c.id, name: c.name, description: c.description }))}
          risk={risk ? { riskNumber: risk.riskNumber, title: risk.title } : null}
          emergencyMaxHours={options.policy.emergencyMaxHours}
        />
      </Panel>
    </>
  );
}
