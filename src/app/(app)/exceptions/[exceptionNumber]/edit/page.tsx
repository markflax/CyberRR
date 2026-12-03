import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { ExceptionWizard } from "@/components/ExceptionWizard";
import { Alert, PageHeader } from "@/components/ui";
import { fmtDate } from "@/lib/format";
import { getContext } from "@/server/auth/session";
import { AppError } from "@/server/errors";
import { getExceptionWorkspace } from "@/server/domains/exception/service";
import { describePolicyVersion, listPublishedPolicyVersions } from "@/server/domains/policy/service";
import { requirementLabel } from "@/server/domains/exception/taxonomy";

export const metadata: Metadata = { title: "Edit exception" };

export default async function EditExceptionPage({ params }: { params: Promise<{ exceptionNumber: string }> }) {
  const { exceptionNumber } = await params;
  const ctx = await getContext();
  let workspace: Awaited<ReturnType<typeof getExceptionWorkspace>>;
  try {
    workspace = await getExceptionWorkspace(ctx, exceptionNumber);
  } catch (e) {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    if (e instanceof AppError && (e.code === "FORBIDDEN" || e.code === "WORKFLOW")) {
      return (
        <>
          <Breadcrumbs items={[{ label: "Exception Register", href: "/exceptions/register" }, { label: exceptionNumber, href: `/exceptions/${exceptionNumber}` }, { label: "Edit" }]} />
          <Alert tone="error">
            {e.code === "FORBIDDEN" ? "You are not authorized to edit this exception." : e.message}{" "}
            <Link className="underline" href={`/exceptions/${exceptionNumber}`}>Back to the exception</Link>
          </Alert>
        </>
      );
    }
    throw e;
  }
  const { exception: ex, definition, options, view, assets, canAssess, renewal } = workspace;
  const [published, linkedPolicy] = await Promise.all([listPublishedPolicyVersions(ctx), describePolicyVersion(ctx, ex.deviatedPolicyVersionId)]);
  const libraryPolicies = published.map((p) => ({ id: p.id, name: p.label }));
  if (ex.deviatedPolicyVersionId && !libraryPolicies.some((p) => p.id === ex.deviatedPolicyVersionId)) {
    libraryPolicies.unshift({ id: ex.deviatedPolicyVersionId, name: linkedPolicy ? `${linkedPolicy.label} (no longer in force)` : "A policy you cannot see" });
  }
  const a = ex.assessment;
  const s = (value: string | null | undefined) => value ?? "";
  const d = (value: Date | null | undefined) => (value ? fmtDate(value) : "");

  return (
    <>
      <Breadcrumbs items={[{ label: "Exception Register", href: "/exceptions/register" }, { label: ex.exceptionNumber, href: `/exceptions/${ex.exceptionNumber}` }, { label: "Edit" }]} />
      <PageHeader title={renewal ? `Renew ${ex.exceptionNumber}` : `Edit ${ex.exceptionNumber}`} description={`${ex.title} · ${ex.category.name} · Requested by ${ex.requester.name}`} />
      <ExceptionWizard
        exceptionId={ex.id}
        exceptionNumber={ex.exceptionNumber}
        status={ex.status}
        informationRequest={ex.status === "INFORMATION_REQUIRED" && ex.informationRequest ? { question: ex.informationRequest, by: ex.informationRequestedBy?.name ?? null } : null}
        methodology={`${definition.modelName} v${definition.version}`}
        likelihoodLevels={definition.likelihoodLevels}
        impactLevels={definition.impactLevels}
        bands={definition.bands}
        canAssess={canAssess}
        categories={options.categories.map((c) => ({
          id: c.id,
          name: c.name,
          maxDurationDays: c.maxDurationDays,
          requirements: c.requirements.map((key) => ({ key, label: requirementLabel(key) })),
        }))}
        subcategories={options.subcategories.map((c) => ({ id: c.id, name: c.name, parentId: c.parentId }))}
        businessUnits={options.businessUnits}
        legalEntities={options.legalEntities}
        regions={options.regions}
        people={options.people.map(({ id, name, title }) => ({ id, name, title }))}
        acceptors={options.acceptors.map(({ id, name, title }) => ({ id, name, title }))}
        controlsLibrary={options.controls}
        libraryPolicies={libraryPolicies}
        assets={assets}
        policy={{ name: "Exception policy", version: options.policyVersion, maxDurationDays: options.policy.maxDurationDays }}
        initialValues={{
          title: ex.title,
          description: s(ex.description),
          categoryId: ex.categoryId,
          subcategoryId: s(ex.subcategoryId),
          requestSource: ex.requestSource,
          tags: ex.tags.join(", "),
          classification: ex.classification,
          businessPurpose: s(ex.businessPurpose),
          constraints: s(ex.constraints),
          alternativesConsidered: s(ex.alternativesConsidered),
          alternativesRejectedReason: s(ex.alternativesRejectedReason),
          impactIfDenied: s(ex.impactIfDenied),
          estimatedRemediationCost: ex.estimatedRemediationCost == null ? "" : String(ex.estimatedRemediationCost),
          dependencies: s(ex.dependencies),
          fundingRequirements: s(ex.fundingRequirements),
          fundingStatus: s(ex.fundingStatus),
          policyReference: s(ex.policyReference),
          policyDocumentVersion: s(ex.policyDocumentVersion),
          deviatedPolicyVersionId: s(ex.deviatedPolicyVersionId),
          requirement: s(ex.requirement),
          clauseReference: s(ex.clauseReference),
          expectedState: s(ex.expectedState),
          actualState: s(ex.actualState),
          deviationReason: s(ex.deviationReason),
          proposedDeviation: s(ex.proposedDeviation),
          obligations: s(ex.obligations),
          exceptionOwnerId: s(ex.exceptionOwnerId),
          businessOwnerId: s(ex.businessOwnerId),
          riskOwnerId: s(ex.riskOwnerId),
          technicalOwnerId: s(ex.technicalOwnerId),
          controlOwnerId: s(ex.controlOwnerId),
          businessUnitId: s(ex.businessUnitId),
          department: s(ex.department),
          legalEntityId: s(ex.legalEntityId),
          country: s(ex.country),
          regionId: s(ex.regionId),
          internetExposed: ex.internetExposed,
          crownJewel: ex.crownJewel,
          dataClassifications: ex.dataClassifications,
          privacyImpact: ex.privacyImpact,
          soxRelevant: ex.soxRelevant,
          scopeItems: ex.scopeItems.map((i) => ({ kind: i.kind, identifier: i.identifier, description: s(i.description), excluded: i.excluded, assetId: s(i.assetId) })),
          threatScenario: s(a?.threatScenario),
          vulnerabilities: s(a?.vulnerabilities),
          consequences: s(a?.consequences),
          inherentLikelihood: a?.inherentLikelihood ?? null,
          impactRatings: Object.fromEntries((a?.impactRatings ?? []).map((r) => [r.dimension, r.level])),
          inherentRationale: s(a?.inherentRationale),
          residualLikelihood: a?.residualLikelihood ?? null,
          residualImpact: a?.residualImpact ?? null,
          residualRationale: s(a?.residualRationale),
          overrideRationale: s(a?.overrideRationale),
          projectedLikelihood: a?.projectedLikelihood ?? null,
          projectedImpact: a?.projectedImpact ?? null,
          projectedRationale: s(a?.projectedRationale),
          targetLikelihood: a?.targetLikelihood ?? null,
          targetImpact: a?.targetImpact ?? null,
          targetRationale: s(a?.targetRationale),
          confidence: s(a?.confidence),
          controls: ex.controls.map((c) => ({
            controlId: c.controlId,
            status: c.status,
            required: c.required,
            originalRequirement: s(c.originalRequirement),
            mitigationRationale: s(c.mitigationRationale),
            designEffectiveness: c.designEffectiveness,
            operatingEffectiveness: c.operatingEffectiveness,
            evidenceReference: s(c.evidenceReference),
          })),
          monitoringApproach: s(ex.monitoringApproach),
          exitStrategy: s(ex.exitStrategy),
          remediationTargetDate: d(ex.remediationTargetDate),
          requestedEffectiveDate: d(ex.requestedEffectiveDate),
          requestedExpirationDate: d(ex.requestedExpirationDate),
          documents: ex.documents.map((doc) => ({ kind: doc.kind, title: doc.title, description: s(doc.description), reference: doc.reference, classification: doc.classification })),
        }}
        initialServer={view}
        renewal={renewal && ex.currentExpirationDate ? { sequence: renewal.sequence, extendsFrom: fmtDate(ex.currentExpirationDate), startsOn: d(ex.requestedEffectiveDate) } : null}
        emergency={ex.emergency ? { maxHours: options.policy.emergencyMaxHours } : null}
      />
    </>
  );
}
