import type { Metadata } from "next";
import { AuditHistory, type Params } from "@/components/AuditHistory";

export const metadata: Metadata = { title: "Audit history" };

const RECORD_TYPES = ["Risk", "RiskAssessment", "ApprovalRequest", "RiskTreatment", "Control", "ControlLibrary", "ControlTest", "ControlTestRegister", "AssessmentControl", "Evidence", "EvidenceLibrary", "Exception", "ExceptionRegister", "PolicyDocument", "PolicyVersion", "PolicyLibrary", "Framework", "ControlRequirementMapping", "FrameworkMapping", "ObligationDetail", "StatementOfApplicability", "AssessmentTemplate", "QuestionLibraryItem", "Assessment", "AssessmentRegister", "Finding", "FindingRegister", "RemediationAction", "RemediationRegister", "WorkflowDefinitionVersion", "ApprovalDelegation", "Notification", "JobRun", "RiskRegister", "ImportBatch", "User"];

export default function AuditPage({ searchParams }: { searchParams: Promise<Params> }) {
  return (
    <AuditHistory
      basePath="/audit"
      title="Audit history"
      description="Append-only record of changes. The application database role cannot update or delete these entries; this is a control against alteration, not a guarantee against a database administrator."
      recordTypes={RECORD_TYPES}
      searchParams={searchParams}
    />
  );
}
