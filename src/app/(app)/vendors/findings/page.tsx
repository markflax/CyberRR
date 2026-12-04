import type { Metadata } from "next";
import { FindingRegister, type SearchParams } from "@/app/(app)/findings/_components/FindingRegister";

export const metadata: Metadata = { title: "Vendor Findings" };

export default function VendorFindingsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  return (
    <FindingRegister
      basePath="/vendors/findings"
      title="Findings and Remediation"
      description="Findings linked to vendors. Propose a Draft risk or request an exception with the vendor in scope from the finding."
      preset={{ source: "VENDOR" }}
      showPresets={false}
      searchParams={searchParams}
    />
  );
}