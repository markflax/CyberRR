import type { Metadata } from "next";
import { ExceptionRegister, type SearchParams } from "../_components/ExceptionRegister";

export const metadata: Metadata = { title: "Exception Register" };

export default function ExceptionRegisterPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  return (
    <ExceptionRegister
      basePath="/exceptions/register"
      savedViews
      title="Exception Register"
      description="Approved, time-limited deviations from security policy, standards and controls. Status and authorization are worked out from today's date, so an exception past its expiry shows as expired even before any job has run. An exception without an assessment is unassessed, not low."
      searchParams={searchParams}
    />
  );
}
