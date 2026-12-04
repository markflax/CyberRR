import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";

export const metadata: Metadata = { title: "Assessment findings" };

/** Assessment findings preset: proposed findings from assessments awaiting triage. */
export default async function AssessmentFindingsPage() {
  const ctx = await getContext();
  if (!can(ctx, "finding.view")) redirect("/assessments/templates");
  redirect("/findings?status=PROPOSED&source=ASSESSMENT");
}