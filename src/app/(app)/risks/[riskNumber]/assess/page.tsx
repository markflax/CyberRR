import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AssessmentWizard } from "@/components/AssessmentWizard";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { Alert, PageHeader } from "@/components/ui";
import { fmtDate } from "@/lib/format";
import { isModuleEnabled } from "@/lib/modules";
import { getContext } from "@/server/auth/session";
import { AppError } from "@/server/errors";
import { submissionIssues } from "@/server/domains/assessment/rules";
import { factsOf, getAssessmentWorkspace } from "@/server/domains/assessment/service";
import { ASSESSMENT_FACTOR_KINDS, FACTOR_KIND_HINT, FACTOR_KIND_LABEL } from "@/server/domains/prioritization/factors";
import { latestResultsForControls } from "@/server/domains/controltest/service";
import { listControlEvidenceChoices } from "@/server/domains/evidence/service";
import { todayUtc } from "@/server/validation";

export const metadata: Metadata = { title: "Risk assessment" };

export default async function AssessPage({ params }: { params: Promise<{ riskNumber: string }> }) {
  const { riskNumber } = await params;
  const ctx = await getContext();
  let workspace: Awaited<ReturnType<typeof getAssessmentWorkspace>>;
  try {
    workspace = await getAssessmentWorkspace(ctx, riskNumber);
  } catch (e) {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    if (e instanceof AppError && e.code === "FORBIDDEN") return <Alert tone="error">You are not authorized to assess this risk.</Alert>;
    throw e;
  }
  const { risk, draft } = workspace;
  const crumbs = [{ label: "Cyber Risk Register", href: "/risks" }, { label: risk.riskNumber, href: `/risks/${risk.riskNumber}` }, { label: "Assessment" }];

  if (!draft) {
    return (
      <>
        <Breadcrumbs items={crumbs} />
        <Alert tone="info">
          There is no draft assessment for this risk. Start one from the{" "}
          <Link className="link" href={`/risks/${risk.riskNumber}`}>risk page</Link>.
        </Alert>
      </>
    );
  }

  const { definition, previousApproved, controls, people, appetite, treatmentPriority } = workspace as Required<typeof workspace>;
  const s = (value: string | null) => value ?? "";
  const evidenceChoices = await listControlEvidenceChoices(ctx, controls.map((c) => c.id), risk.classification);
  const latest = await latestResultsForControls(ctx, [...new Set([...controls.map((c) => c.id), ...draft.controls.map((c) => c.controlId)])]);
  const latestTests = Object.fromEntries(
    [...latest].map(([id, t]) => [id, { testNumber: t.testNumber, design: t.design, operating: t.operating, overall: t.overall, reviewedAt: t.reviewedAt.toISOString(), ruleVersion: t.ruleVersion }]),
  );
  const selectedEvidence = Object.fromEntries(draft.controls.filter((c) => c.evidenceId && c.evidence).map((c) => [c.evidenceId, c.evidence?.evidenceNumber ?? ""]));

  return (
    <>
      <Breadcrumbs items={crumbs} />
      <PageHeader title={`Assess ${risk.riskNumber}`} description={`${risk.title} · ${risk.category.name} · Owner: ${risk.owner?.name ?? "not assigned"} · Assessment version ${draft.version}`} />
      <AssessmentWizard
        assessmentId={draft.id}
        version={draft.version}
        risk={{ riskNumber: risk.riskNumber, title: risk.title, riskStatement: risk.riskStatement, category: risk.category.name, owner: risk.owner?.name ?? null }}
        methodology={`${definition.modelName} v${definition.version}`}
        likelihoodLevels={definition.likelihoodLevels}
        impactLevels={definition.impactLevels}
        bands={definition.bands}
        controlsLibrary={controls}
        evidenceChoices={evidenceChoices}
        selectedEvidence={selectedEvidence}
        latestTests={latestTests}
        linkControlTests={isModuleEnabled("control")}
        controlTestCheck={draft.controlTestCheck}
        factorKinds={ASSESSMENT_FACTOR_KINDS.map((kind) => ({ kind, label: FACTOR_KIND_LABEL[kind], hint: FACTOR_KIND_HINT[kind] }))}
        people={people}
        previous={
          previousApproved
            ? {
                version: previousApproved.version,
                approvedAt: previousApproved.approvedAt?.toISOString() ?? null,
                inherentScore: previousApproved.inherentScore,
                inherentRating: previousApproved.inherentRating,
                residualScore: previousApproved.residualScore,
                residualRating: previousApproved.residualRating,
                targetScore: previousApproved.targetScore,
                targetRating: previousApproved.targetRating,
              }
            : null
        }
        initialValues={{
          scenario: s(draft.scenario),
          affectedContext: s(draft.affectedContext),
          threats: s(draft.threats),
          vulnerabilities: s(draft.vulnerabilities),
          predisposingConditions: s(draft.predisposingConditions),
          inherentLikelihood: draft.inherentLikelihood,
          inherentLikelihoodRationale: s(draft.inherentLikelihoodRationale),
          impactRatings: Object.fromEntries(draft.impactRatings.filter((r) => r.stage === "INHERENT").map((r) => [r.dimension, r.level])),
          inherentImpactRationale: s(draft.inherentImpactRationale),
          controls: draft.controls.map((c) => ({
            controlId: c.controlId,
            designEffectiveness: c.designEffectiveness,
            operatingEffectiveness: c.operatingEffectiveness,
            evidenceReference: s(c.evidenceReference),
            evidenceId: s(c.evidenceId),
            testOverrideRationale: s(c.testOverrideRationale),
          })),
          residualLikelihood: draft.residualLikelihood,
          residualImpact: draft.residualImpact,
          residualRationale: s(draft.residualRationale),
          overrideRationale: s(draft.overrideRationale),
          treatmentStrategy: s(draft.treatmentStrategy),
          treatmentRationale: s(draft.treatmentRationale),
          treatmentAction: s(draft.treatmentAction),
          treatmentOwnerId: s(draft.treatmentOwnerId),
          treatmentTargetDate: draft.treatmentTargetDate ? fmtDate(draft.treatmentTargetDate) : "",
          targetLikelihood: draft.targetLikelihood,
          targetImpact: draft.targetImpact,
          targetRationale: s(draft.targetRationale),
          confidence: s(draft.confidence),
          assumptions: s(draft.assumptions),
          evidenceSummary: s(draft.evidenceSummary),
          rationale: s(draft.rationale),
          nextAssessmentDate: draft.nextAssessmentDate ? fmtDate(draft.nextAssessmentDate) : "",
          factorRatings: Object.fromEntries(draft.factorRatings.map((f) => [f.kind, f.level])),
        }}
        initialServer={{
          rowVersion: draft.rowVersion,
          wizardStep: draft.wizardStep,
          inherentImpact: draft.inherentImpact,
          inherentScore: draft.inherentScore,
          inherentRating: draft.inherentRating,
          residualScore: draft.residualScore,
          residualRating: draft.residualRating,
          targetScore: draft.targetScore,
          targetRating: draft.targetRating,
          appetite: { status: appetite.status, explanation: appetite.explanation },
          treatmentPriority: { score: treatmentPriority.score, level: treatmentPriority.level, explanation: treatmentPriority.explanation },
          issues: submissionIssues(factsOf(draft, latest), todayUtc()),
        }}
      />
    </>
  );
}
