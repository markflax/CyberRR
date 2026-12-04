import type { Metadata } from "next";
import { EngagementRegister, type SearchParams } from "@/app/(app)/assessments/_components/EngagementRegister";

export const metadata: Metadata = { title: "Vendor Assessments" };

export default function VendorAssessmentsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  return (
    <EngagementRegister
      basePath="/vendors/assessments"
      title="Vendor Assessments"
      description="Questionnaire-based assessments linked to vendors. Intake questionnaires are listed under Vendor Intake."
      preset={{ vendorAssessments: "1" }}
      searchParams={searchParams}
    />
  );
}