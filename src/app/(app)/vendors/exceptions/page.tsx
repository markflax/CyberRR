import type { Metadata } from "next";
import { ExceptionRegister, type SearchParams } from "@/app/(app)/exceptions/_components/ExceptionRegister";

export const metadata: Metadata = { title: "Vendor Exceptions" };

export default function VendorExceptionsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  return (
    <ExceptionRegister
      basePath="/vendors/exceptions"
      title="Vendor Exceptions"
      description="Exceptions that include a vendor in scope."
      preset={{ scopeVendor: "1" }}
      searchParams={searchParams}
    />
  );
}