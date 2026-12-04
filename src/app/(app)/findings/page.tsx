import type { Metadata } from "next";
import { FINDING_PRESETS } from "@/lib/findings";
import type { SearchParams } from "@/lib/register";
import { getContext } from "@/server/auth/session";
import { FindingRegister } from "./_components/FindingRegister";

export const metadata: Metadata = { title: "Findings" };

export default async function FindingsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  return (
    <FindingRegister
      ctx={await getContext()}
      searchParams={await searchParams}
      path="/findings"
      title="Findings"
      description="One register for findings from assessments, control tests, vendor reviews, audits, monitoring and those recorded by hand. Severity describes the finding; it is not a risk rating. A risk is created from a finding only when a person proposes it, and it starts as an unassessed Draft."
      presets={FINDING_PRESETS}
      savedViews
      createLink
    />
  );
}
