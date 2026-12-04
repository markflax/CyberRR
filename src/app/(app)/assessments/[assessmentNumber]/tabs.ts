import { defineRecordTabs } from "@/lib/record-tabs";

/** Assessment record tabs (ADR-011). */
export const ASSESSMENT_TABS = defineRecordTabs([
  { key: "overview", label: "Overview", standard: "overview" },
  { key: "questionnaire", label: "Questionnaire" },
  { key: "assignments", label: "Assignments" },
  { key: "evidence", label: "Evidence", standard: "evidence" },
  { key: "review", label: "Review and approval", standard: "workflow" },
  { key: "submissions", label: "Submissions" },
  { key: "findings", label: "Findings" },
  { key: "history", label: "History and comments", standard: "history" },
] as const);
