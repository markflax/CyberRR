import type { Metadata } from "next";
import { AssessmentRegister, type SearchParams } from "../_components/AssessmentRegister";

export const metadata: Metadata = { title: "All Assessments" };

export default function AllAssessmentsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  return (
    <AssessmentRegister
      basePath="/assessments/all"
      title="All Assessments"
      description="Every assessment you may see, answered on a published template version and scored under the scoring model version it was set up with. An approved assessment is bound to the submission that was approved and is never recalculated. Scores describe the answers; they are not risk ratings, and an assessment without scored answers shows as not scored."
      savedViews
      searchParams={searchParams}
    />
  );
}
