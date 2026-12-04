import type { Metadata } from "next";
import Link from "next/link";
import { FindingRegister } from "@/app/(app)/findings/_components/FindingRegister";
import { Alert } from "@/components/ui";
import { ASSESSMENT_FINDING_PRESETS } from "@/lib/findings";
import type { SearchParams } from "@/lib/register";
import { getContext } from "@/server/auth/session";
import { listFindingsToTriage } from "@/server/domains/finding/triage";

export const metadata: Metadata = { title: "Assessment Findings" };

export default async function AssessmentFindingsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await getContext();
  const queue = await listFindingsToTriage(ctx, 0);
  return (
    <FindingRegister
      ctx={ctx}
      searchParams={await searchParams}
      path="/assessments/findings"
      title="Assessment Findings"
      description="Findings from assessments, including those an assessment's finding rules proposed when it was submitted or approved. A proposed finding cites the rule, the question and the answer, and waits for a person to accept it, merge it into an existing finding, or dismiss it with a reason. Accepting a finding never creates or approves a risk."
      presets={ASSESSMENT_FINDING_PRESETS}
      fixed={{ source: "ASSESSMENT" }}
      savedViews={false}
      createLink={false}
      intro={
        queue.total > 0 ? (
          <Alert tone="info">
            {queue.total} proposed finding{queue.total === 1 ? " is" : "s are"} waiting for you to triage.{" "}
            <Link className="link" href="/assessments/findings?status=PROPOSED">
              Show them
            </Link>
          </Alert>
        ) : undefined
      }
    />
  );
}
