import type { Metadata } from "next";
import { AssessmentRegister, type SearchParams } from "@/app/(app)/assessments/_components/AssessmentRegister";

export const metadata: Metadata = { title: "Control Assessments" };

export default function ControlAssessmentsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  return (
    <AssessmentRegister
      basePath="/controls/assessments"
      title="Control Assessments"
      description="Assessments of control effectiveness: the All Assessments register with the type fixed to control effectiveness. Control tests (G12) are separate and are in Control Testing."
      preset={{ type: "CONTROL_EFFECTIVENESS" }}
      searchParams={searchParams}
    />
  );
}
