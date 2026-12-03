import type { Metadata } from "next";
import { ExceptionRegister, type SearchParams } from "../_components/ExceptionRegister";

export const metadata: Metadata = { title: "Overdue Exceptions" };

export default function OverdueExceptionsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  return (
    <ExceptionRegister
      basePath="/exceptions/overdue"
      title="Overdue Exceptions"
      description="Exceptions whose authorization has expired, and exceptions whose periodic review is overdue. An expired deviation is no longer authorized: remediate it, or request a new exception. Expired exceptions are never treated as valid."
      preset={{ overdue: "true" }}
      searchParams={searchParams}
    />
  );
}
