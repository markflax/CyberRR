import type { Metadata } from "next";
import { ExceptionRegister, type SearchParams } from "@/app/(app)/exceptions/_components/ExceptionRegister";

export const metadata: Metadata = { title: "Policy Exceptions" };

export default function PolicyExceptionsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  return (
    <ExceptionRegister
      basePath="/policies/exceptions"
      title="Policy Exceptions"
      description="Exceptions that deviate from a policy in the Policy Library. Exceptions that cite a policy only as free text are in the full Exception Register."
      preset={{ deviatesFromPolicy: "1" }}
      searchParams={searchParams}
    />
  );
}
