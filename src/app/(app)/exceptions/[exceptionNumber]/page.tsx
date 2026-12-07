import clsx from "clsx";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { RemediationPanel } from "@/app/(app)/remediation/_components/RemediationPanel";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { EvidenceAddForm, EvidenceLinkExistingForm } from "@/components/EvidenceForms";
import { ROLE_STATE_LABEL } from "@/components/evidence/badges";
import { EvidenceDocumentCard } from "@/components/evidence/EvidenceDocumentCard";
import { catalogOptions, classificationsFrom, roleOptions } from "@/components/evidence/options";
import { ExceptionActions, type ExceptionActionGrants } from "@/components/ExceptionActions";
import { ActivityPanel } from "@/components/record/ActivityPanel";
import { RecordHeader, RecordTabs, SummaryItem as Summary } from "@/components/record/RecordHeader";
import { RelatedRecordsPanel } from "@/components/record/RelatedRecordsPanel";
import { ExceptionRiskLinkForm, ExceptionRiskUnlink } from "@/components/ExceptionRiskLinks";
import { ExceptionStepDecision } from "@/components/ExceptionStepDecision";
import { Alert, AppetiteBadge, EmptyState, ExceptionStatusBadge, Field, Panel, Prose, RatingBadge, StatusBadge, ValidityBadge } from "@/components/ui";
import { APPETITE_LABEL, fmtDate, fmtDateTime, label, type RatingKey } from "@/lib/format";
import { isModuleEnabled } from "@/lib/modules";
import { currentTab } from "@/lib/record-tabs";
import { ExceptionDocumentKind } from "@/generated/prisma/enums";
import { getContext } from "@/server/auth/session";
import { can, canOnException, canViewRisk, type RequestContext } from "@/server/authz/authorize";
import { getEvidenceFormOptions, getExceptionEvidenceWorkspace, listLinkableEvidence } from "@/server/domains/evidence/service";
import { evidenceFrozen, FROZEN_MESSAGE } from "@/server/domains/exception/evidence-rules";
import { AppError } from "@/server/errors";
import {
  CLOSURE_REQUESTABLE,
  daysRemaining,
  effectiveStatus,
  isReviewOverdue,
  isValidAuthorization,
  nextReviewDue,
  periodCovers,
  RENEWABLE,
  REVIEWABLE,
  REVOCABLE,
  SUSPENDABLE,
  WITHDRAWABLE,
} from "@/server/domains/exception/lifecycle";
import { STEP_LABEL } from "@/server/domains/exception/routing";
import { durationLimitDays } from "@/server/domains/exception/rules";
import {
  closureValidationBlocker,
  contentEditable,
  getExceptionByNumber,
  getExceptionFormOptions,
  openRenewal,
  pendingStepsFor,
  previewAppetite,
  scopeItemAsset,
  type ExceptionDetail,
} from "@/server/domains/exception/service";
import { requirementLabel } from "@/server/domains/exception/taxonomy";
import { getFindingFormOptions } from "@/server/domains/finding/service";
import { describePolicyVersion } from "@/server/domains/policy/service";
import { listRemediationFor } from "@/server/domains/remediation/service";
import { listRecordTimeline } from "@/server/platform/comments/service";
import { isoDay, todayUtc } from "@/server/validation";
import { EXCEPTION_TABS } from "./tabs";

type Props = { params: Promise<{ exceptionNumber: string }>; searchParams: Promise<{ tab?: string; submitted?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: (await params).exceptionNumber };
}

async function load(exceptionNumber: string) {
  const ctx = await getContext();
  try {
    return { ctx, ex: await getExceptionByNumber(ctx, exceptionNumber) };
  } catch (e) {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
}

export default async function ExceptionDetailPage({ params, searchParams }: Props) {
  const { exceptionNumber } = await params;
  const { tab: tabParam, submitted } = await searchParams;
  const { ctx, ex } = await load(exceptionNumber);
  const tab = currentTab(EXCEPTION_TABS, tabParam);
  const today = todayUtc();
  const status = effectiveStatus(ex, today);
  const valid = isValidAuthorization(ex, today);
  const remaining = valid ? daysRemaining(ex.currentExpirationDate, today) : null;
  const pending = pendingStepsFor(ctx, ex);
  const appetite = ex.submittedAt && ex.assessment ? { status: ex.assessment.appetiteStatus, explanation: null } : await previewAppetite(ctx, ex).then((a) => ({ status: a.status, explanation: a.explanation }));
  const canEdit = canOnException(ctx, "exception.edit", ex);
  const renewal = openRenewal(ex);
  const party = ex.requesterId === ctx.userId || ex.exceptionOwnerId === ctx.userId;
  const may = (p: Parameters<typeof canOnException>[1]) => canOnException(ctx, p, ex);
  const can: ExceptionActionGrants = {
    edit: canEdit && contentEditable(ex),
    withdraw: WITHDRAWABLE.includes(ex.status) && party,
    requestInformation: ["UNDER_REVIEW", "PENDING_APPROVAL"].includes(ex.status) && !renewal && pending.some((p) => p.blocker === null),
    startRenewal: canEdit && RENEWABLE.includes(status) && !ex.emergency && !renewal,
    withdrawRenewal: !!renewal && (party || renewal.requestedById === ctx.userId || may("exception.suspend")),
    suspend: may("exception.suspend") && SUSPENDABLE.includes(status),
    reinstate: may("exception.suspend") && status === "SUSPENDED",
    revoke: may("exception.revoke") && REVOCABLE.includes(status),
    requestClosure: canEdit && CLOSURE_REQUESTABLE.includes(status) && !renewal,
    validateClosure: may("exception.validateClosure") && closureValidationBlocker(ctx, ex) === null,
    review: may("exception.review") && REVIEWABLE.includes(status),
  };
  const reviewDates = ex.currentExpirationDate
    ? { suggested: isoDay(nextReviewDue(today, ex.category.reviewFrequencyDays, ex.currentExpirationDate)), latest: isoDay(ex.currentExpirationDate) }
    : undefined;
  const editLabel = renewal?.status === "DRAFT" ? "Continue renewal" : ex.status === "INFORMATION_REQUIRED" ? "Update and resubmit" : "Continue editing";
  const closureBlocker = status === "PENDING_CLOSURE_VALIDATION" && may("exception.validateClosure") ? closureValidationBlocker(ctx, ex) : null;
  const retrospectivePending = ex.steps.some((s) => s.kind === "RETROSPECTIVE_REVIEW" && s.status === "PENDING");
  const reviewOverdue = isReviewOverdue(ex, today);
  const showingWorkingCopy = !!ex.approvedVersionId && (renewal !== null || ex.currentVersionId !== ex.approvedVersionId);
  const approvedVersion = ex.versions.find((v) => v.id === ex.approvedVersionId);
  const a = ex.assessment;

  return (
    <>
      <Breadcrumbs items={[{ label: "Exception Register", href: "/exceptions/register" }, { label: ex.exceptionNumber }]} />

      {submitted && (
        <div className="mb-2">
          <Alert tone="success">
            {renewal?.status === "PENDING"
              ? "Renewal submitted. The current authorization continues unchanged until the renewal is approved."
              : "Exception submitted. It authorizes nothing until every approval is recorded and the effective date is reached."}
          </Alert>
        </div>
      )}
      {ex.status === "INFORMATION_REQUIRED" && ex.informationRequest && (
        <div className="mb-2">
          <Alert tone="warning">
            <span className="font-semibold">Information requested{ex.informationRequestedBy ? ` by ${ex.informationRequestedBy.name}` : ""}:</span> {ex.informationRequest}
          </Alert>
        </div>
      )}
      {status === "EXPIRED" && (
        <div className="mb-2">
          <Alert tone="error">This exception expired on {fmtDate(ex.currentExpirationDate)}. The deviation is no longer authorized.</Alert>
        </div>
      )}
      <div className="mb-2 space-y-2 empty:hidden">
        {renewal && (
          <Alert tone={renewal.status === "DRAFT" ? "info" : "warning"}>
            <span className="font-semibold">
              Renewal {renewal.sequence} {renewal.status === "DRAFT" ? "is being prepared" : "is awaiting approval"}.
            </span>{" "}
            A renewal does not extend the authorization while it is {renewal.status === "DRAFT" ? "prepared" : "pending"}: it still ends on {fmtDate(ex.currentExpirationDate)}.
            {renewal.status === "DRAFT" && " Update the request and submit it from the last step of the wizard."}
          </Alert>
        )}
        {status === "SUSPENDED" && (
          <Alert tone="warning">
            <span className="font-semibold">Suspended{ex.suspendedAt ? ` on ${fmtDate(ex.suspendedAt)}` : ""}{ex.suspendedBy ? ` by ${ex.suspendedBy.name}` : ""}:</span> {ex.suspensionReason} The
            exception is not a valid authorization while suspended, and it still expires on {fmtDate(ex.currentExpirationDate)}.
          </Alert>
        )}
        {status === "PENDING_CLOSURE_VALIDATION" && (
          <Alert tone="info">
            <span className="font-semibold">Closure requested{ex.closureRequestedBy ? ` by ${ex.closureRequestedBy.name}` : ""} on {fmtDate(ex.closureRequestedAt)}:</span> {ex.closureSummary}{" "}
            <span className="font-semibold">Evidence:</span> {ex.closureEvidence}. Awaiting validation by someone independent of the request.
            {closureBlocker && <span className="block">{closureBlocker}</span>}
          </Alert>
        )}
        {status === "REVOKED" && (
          <Alert tone="error">
            <span className="font-semibold">Revoked on {fmtDate(ex.revokedAt)}{ex.revokedBy ? ` by ${ex.revokedBy.name}` : ""}:</span> {ex.revocationReason}
          </Alert>
        )}
        {status === "CLOSED" && (
          <Alert tone="success">
            <span className="font-semibold">Closed on {fmtDate(ex.closedAt)}{ex.closureValidatedBy ? `, validated by ${ex.closureValidatedBy.name}` : ""}:</span> {ex.closureValidationNote}
          </Alert>
        )}
        {retrospectivePending && (
          <Alert tone="warning">Emergency authorization: the mandatory retrospective review is pending. Rejecting it revokes the exception.</Alert>
        )}
        {reviewOverdue && <Alert tone="warning">The periodic review was due on {fmtDate(ex.nextReviewDate)} and is overdue.</Alert>}
        {showingWorkingCopy && approvedVersion && (
          <Alert tone="info">
            The content below is the latest proposed version. The authorized content is version {approvedVersion.version}, kept unchanged in the Approvals tab.
          </Alert>
        )}
      </div>

      <RecordHeader
        identifier={ex.exceptionNumber}
        sticky
        testId="exception-summary"
        badges={
          <>
            <ExceptionStatusBadge status={status} />
            <ValidityBadge valid={valid} />
            <AppetiteBadge status={appetite.status} />
            {ex.emergency && <StatusBadge value="EMERGENCY" />}
            {reviewOverdue && <StatusBadge value="REVIEW_OVERDUE" />}
            {ex.classification !== "INTERNAL" && <StatusBadge value={ex.classification} />}
          </>
        }
        title={ex.title}
        subtitle={
          <>
            {ex.category.name}
            {ex.subcategory && ` · ${ex.subcategory.name}`}
            {ex.policyReference && ` · Deviates from ${ex.policyReference}${ex.clauseReference ? ` ${ex.clauseReference}` : ""}`}
          </>
        }
        summaryColumns={8}
        summary={
          <>
            <Summary name="Current residual">
              <RatingBadge rating={a?.residualRating} score={a?.residualScore} />
            </Summary>
            <Summary name="Exception owner">{ex.exceptionOwner?.name ?? <span className="font-medium text-moderate">Not named</span>}</Summary>
            <Summary name="Risk owner">{ex.riskOwner?.name ?? <span className="font-medium text-moderate">Not named</span>}</Summary>
            <Summary name="Requested by">{ex.requester.name}</Summary>
            <Summary name="Effective"><span className="whitespace-nowrap">{fmtDate(ex.approvedEffectiveDate ?? ex.requestedEffectiveDate)}</span>{!ex.approvedEffectiveDate && ex.requestedEffectiveDate && <span className="ml-1 text-xs font-normal text-muted">requested</span>}</Summary>
            <Summary name="Expires">
              <span className="whitespace-nowrap">{fmtDate(ex.currentExpirationDate ?? ex.requestedExpirationDate)}</span>
              {!ex.currentExpirationDate && ex.requestedExpirationDate && <span className="ml-1 text-xs font-normal text-muted">requested</span>}
              {remaining != null && <span className="ml-1 text-xs font-normal text-muted">{remaining} days left</span>}
            </Summary>
            <Summary name="Next review">{ex.nextReviewDate && REVIEWABLE.includes(status) ? <span className="whitespace-nowrap">{fmtDate(ex.nextReviewDate)}</span> : "—"}</Summary>
            <Summary name="Version">
              {ex.versions[0] ? `v${ex.versions[0].version}` : "Not submitted"}
              {ex.renewalCount > 0 && <span className="ml-1 text-xs font-normal text-muted">{ex.renewalCount} renewal{ex.renewalCount === 1 ? "" : "s"}</span>}
            </Summary>
          </>
        }
        actions={<ExceptionActions exceptionId={ex.id} exceptionNumber={ex.exceptionNumber} rowVersion={ex.rowVersion} can={can} editLabel={editLabel} review={reviewDates} />}
      />

      <RecordTabs label="Exception sections" tabs={EXCEPTION_TABS} current={tab} basePath={`/exceptions/${ex.exceptionNumber}`} />

      {tab === "overview" && <OverviewTab ex={ex} libraryPolicy={await describePolicyVersion(ctx, ex.deviatedPolicyVersionId)} />}
      {tab === "scope" && <ScopeTab ctx={ctx} ex={ex} />}
      {tab === "assessment" && <AssessmentTab ex={ex} appetiteExplanation={appetite.explanation} />}
      {tab === "controls" && <ControlsTab ex={ex} />}
      {tab === "remediation" && <RemediationTab ex={ex} ctx={ctx} />}
      {tab === "approvals" && <ApprovalsTab ex={ex} pending={pending} />}
      {tab === "lifecycle" && <LifecycleTab ex={ex} today={today} />}
      {tab === "documents" && <DocumentsTab ex={ex} ctx={ctx} />}
      {tab === "related" && <RelatedTab ex={ex} ctx={ctx} canLink={canEdit && !["REVOKED", "REJECTED", "WITHDRAWN", "CLOSED"].includes(ex.status)} />}
      {tab === "activity" && <ActivityTab exceptionId={ex.id} />}
    </>
  );
}

function person(p: { name: string; title: string | null } | null) {
  return p ? `${p.name}${p.title ? `, ${p.title}` : ""}` : null;
}

function OverviewTab({ ex, libraryPolicy }: { ex: ExceptionDetail; libraryPolicy: Awaited<ReturnType<typeof describePolicyVersion>> }) {
  return (
    <div className="grid gap-3 xl:grid-cols-2">
      <div className="space-y-3">
        <Panel title="Justification">
          <dl>
            <Field name="Description"><Prose>{ex.description}</Prose></Field>
            <Field name="Business purpose"><Prose>{ex.businessPurpose}</Prose></Field>
            <Field name="Constraints"><Prose>{ex.constraints}</Prose></Field>
            <Field name="Alternatives considered"><Prose>{ex.alternativesConsidered}</Prose></Field>
            <Field name="Why rejected"><Prose>{ex.alternativesRejectedReason}</Prose></Field>
            <Field name="Impact if denied"><Prose>{ex.impactIfDenied}</Prose></Field>
            <Field name="Request source">{label(ex.requestSource)}</Field>
            <Field name="Tags">{ex.tags.length ? ex.tags.join(", ") : null}</Field>
          </dl>
        </Panel>
        <Panel title="Policy deviation">
          <dl>
            <Field name="Policy or standard">{ex.policyReference}{ex.policyDocumentVersion && ` (version ${ex.policyDocumentVersion})`}</Field>
            {ex.deviatedPolicyVersionId && (
              <Field name="Policy Library document">
                {libraryPolicy ? (
                  <>
                    {libraryPolicy.href ? (
                      <Link className="link" href={libraryPolicy.href}>{libraryPolicy.label}</Link>
                    ) : (
                      <span>{libraryPolicy.label}</span>
                    )}
                    {libraryPolicy.status !== "PUBLISHED" && <span className="text-muted"> (no longer in force)</span>}
                  </>
                ) : (
                  <span className="text-muted">A policy you cannot see</span>
                )}
              </Field>
            )}
            <Field name="Clause or control">{ex.clauseReference}</Field>
            <Field name="Requirement not met"><Prose>{ex.requirement}</Prose></Field>
            <Field name="Expected state"><Prose>{ex.expectedState}</Prose></Field>
            <Field name="Actual state"><Prose>{ex.actualState}</Prose></Field>
            <Field name="Reason"><Prose>{ex.deviationReason}</Prose></Field>
            <Field name="Proposed deviation"><Prose>{ex.proposedDeviation}</Prose></Field>
            <Field name="Obligations"><Prose>{ex.obligations}</Prose></Field>
          </dl>
        </Panel>
      </div>
      <div className="space-y-3">
        <Panel title="Accountability">
          <dl>
            <Field name="Requester">{person(ex.requester)}</Field>
            <Field name="Exception owner">{person(ex.exceptionOwner)}</Field>
            <Field name="Accountable risk owner">{person(ex.riskOwner)}</Field>
            <Field name="Business owner">{person(ex.businessOwner)}</Field>
            <Field name="Technical owner">{person(ex.technicalOwner)}</Field>
            <Field name="Control owner">{person(ex.controlOwner)}</Field>
          </dl>
        </Panel>
        <Panel title="Organizational context">
          <dl>
            <Field name="Business unit">{ex.businessUnit?.name}</Field>
            <Field name="Department">{ex.department}</Field>
            <Field name="Legal entity">{ex.legalEntity?.name}</Field>
            <Field name="Country">{ex.country}</Field>
            <Field name="Region">{ex.region?.name}</Field>
            <Field name="Confidentiality">{label(ex.classification)}</Field>
          </dl>
        </Panel>
        <Panel title="Cost and funding">
          <dl>
            <Field name="Estimated remediation cost">{ex.estimatedRemediationCost == null ? null : String(ex.estimatedRemediationCost)}</Field>
            <Field name="Funding status">{ex.fundingStatus ? label(ex.fundingStatus) : null}</Field>
            <Field name="Funding requirements"><Prose>{ex.fundingRequirements}</Prose></Field>
            <Field name="Dependencies"><Prose>{ex.dependencies}</Prose></Field>
          </dl>
        </Panel>
      </div>
    </div>
  );
}

function ScopeTab({ ctx, ex }: { ctx: RequestContext; ex: ExceptionDetail }) {
  const showInventoryAsset = isModuleEnabled("inventory");
  const flags = [ex.internetExposed && "Internet-exposed", ex.crownJewel && "Crown jewel", ex.privacyImpact && "Privacy implications", ex.soxRelevant && "SOX-relevant"].filter(Boolean);
  const scopeHeaders = ["Kind", "Identifier", ...(showInventoryAsset ? ["Inventory asset"] : []), "Description", "In scope"];
  return (
    <div className="space-y-3">
      <Panel title="Characteristics">
        <dl>
          <Field name="Flags">{flags.length ? flags.join(" · ") : "None"}</Field>
          <Field name="Data classifications">{ex.dataClassifications.length ? ex.dataClassifications.map(label).join(", ") : null}</Field>
          <Field name="Category requirements">{ex.category.requirements.length ? ex.category.requirements.map(requirementLabel).join("; ") : "None"}</Field>
        </dl>
      </Panel>
      <Panel
        title="Items in scope"
        actions={showInventoryAsset ? "Recorded by identifier, with an inventory asset where one is linked" : "Recorded by identifier"}
      >
        {ex.scopeItems.length === 0 ? (
          <EmptyState title="No scope items recorded" />
        ) : (
          <table className="w-full border-collapse">
            <thead>
              <tr>{scopeHeaders.map((h) => <th key={h} scope="col" className="th">{h}</th>)}</tr>
            </thead>
            <tbody>
              {ex.scopeItems.map((i) => {
                const asset = scopeItemAsset(ctx, i);
                return (
                  <tr key={i.id}>
                    <td className="td">{label(i.kind)}</td>
                    <td className="td font-mono text-xs">{i.identifier}</td>
                    {showInventoryAsset && (
                      <td className="td">
                        {asset === null ? (
                          <span className="text-muted">Not linked</span>
                        ) : asset === "hidden" ? (
                          <span className="text-muted">An asset you do not have access to</span>
                        ) : (
                          <Link className="link" href={`/inventory/assets/${asset.assetNumber}`}>
                            {asset.assetNumber} · {asset.name}
                            {asset.status === "RETIRED" ? " (retired)" : ""}
                          </Link>
                        )}
                      </td>
                    )}
                    <td className="td">{i.description ?? "—"}</td>
                    <td className="td">{i.excluded ? "Excluded" : "Included"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Panel>
    </div>
  );
}

function AssessmentTab({ ex, appetiteExplanation }: { ex: ExceptionDetail; appetiteExplanation: string | null }) {
  const a = ex.assessment;
  if (!a) return <EmptyState title="No risk assessment recorded" />;
  const model = `${a.scoringModelVersion.scoringModel.name} v${a.scoringModelVersion.version}`;
  const positions = [
    { title: "Inherent", note: "Before compensating controls", l: a.inherentLikelihood, i: a.inherentImpact, score: a.inherentScore, rating: a.inherentRating, rationale: a.inherentRationale },
    { title: "Current residual", note: "With controls in place today", l: a.residualLikelihood, i: a.residualImpact, score: a.residualScore, rating: a.residualRating, rationale: a.residualRationale },
    { title: "Projected residual", note: "Once planned controls are in place", l: a.projectedLikelihood, i: a.projectedImpact, score: a.projectedScore, rating: a.projectedRating, rationale: a.projectedRationale },
    { title: "Target", note: "After remediation", l: a.targetLikelihood, i: a.targetImpact, score: a.targetScore, rating: a.targetRating, rationale: a.targetRationale },
  ];
  return (
    <div className="space-y-3">
      <section aria-label="Risk positions" className="grid gap-2 md:grid-cols-4">
        {positions.map((p) => (
          <div key={p.title} className={clsx("panel p-3", p.title === "Current residual" && "border-accent")}>
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-muted">{p.title}</span>
              <RatingBadge rating={p.rating as RatingKey | null} score={p.score} />
            </div>
            <div className="mt-1 text-sm">{p.score == null ? <span className="text-muted">Not assessed</span> : <>Likelihood {p.l} × Impact {p.i} = <strong>{p.score}</strong></>}</div>
            <div className="text-[11px] text-muted">{p.note}</div>
          </div>
        ))}
      </section>
      <div className="grid gap-3 xl:grid-cols-2">
        <Panel title="How the scores were reached">
          <dl>
            <Field name="Scoring model">{model}</Field>
            <Field name="Rule">Score = likelihood × impact. Overall impact is the highest rated dimension; unrated dimensions are not applicable. Each position is assessed independently, never derived from another.</Field>
            <Field name="Assessor">{person(a.assessor)}</Field>
            <Field name="Assessed">{fmtDateTime(a.assessedAt)}</Field>
            <Field name="Confidence">{a.confidence ? label(a.confidence) : null}</Field>
            <Field name="Appetite">
              <AppetiteBadge status={a.appetiteStatus} />{" "}
              {ex.submittedAt ? (
                <span className="text-muted">
                  Captured at submission{a.appetiteMaxScore != null && `: appetite up to ${a.appetiteMaxScore}`}
                  {a.toleranceMaxScore != null && `, tolerance up to ${a.toleranceMaxScore}`}.
                </span>
              ) : (
                <span className="text-muted">{appetiteExplanation ?? APPETITE_LABEL[a.appetiteStatus]}</span>
              )}
            </Field>
          </dl>
        </Panel>
        <Panel title="Inherent impact by dimension">
          {a.impactRatings.length === 0 ? (
            <EmptyState title="No impact dimensions rated" />
          ) : (
            <dl>
              {a.impactRatings.map((r) => (
                <Field key={r.dimension} name={label(r.dimension)}>{r.level}</Field>
              ))}
            </dl>
          )}
        </Panel>
      </div>
      <Panel title="Scenario and rationale">
        <dl>
          <Field name="Threat scenario"><Prose>{a.threatScenario}</Prose></Field>
          <Field name="Vulnerabilities"><Prose>{a.vulnerabilities}</Prose></Field>
          <Field name="Consequences"><Prose>{a.consequences}</Prose></Field>
          {positions.map((p) => (
            <Field key={p.title} name={`${p.title} rationale`}><Prose>{p.rationale}</Prose></Field>
          ))}
          {a.overrideRationale && <Field name="Override rationale"><Prose>{a.overrideRationale}</Prose></Field>}
        </dl>
      </Panel>
    </div>
  );
}

function ControlsTab({ ex }: { ex: ExceptionDetail }) {
  return (
    <div className="space-y-3">
      <Panel title="Compensating controls">
        {ex.controls.length === 0 ? (
          <EmptyState title="No compensating controls recorded" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr>{["Control", "Status", "Required", "Design", "Operating", "Evidence", "How it mitigates"].map((h) => <th key={h} scope="col" className="th">{h}</th>)}</tr>
              </thead>
              <tbody>
                {ex.controls.map((c) => (
                  <tr key={c.id}>
                    <td className="td">
                      <span className="font-mono text-xs">{c.control.controlCode}</span> {c.control.name}
                      {c.failedTest && (
                        <p className="mt-1 text-xs font-medium text-critical" data-testid={`failed-test-${c.control.controlCode}`}>
                          Failed control test {c.failedTest.testNumber}, reviewed {fmtDate(c.testFailureFlaggedAt)}. Reassess whether this exception is still acceptable.
                        </p>
                      )}
                    </td>
                    <td className="td">{c.status === "IN_PLACE" ? "In place" : "Planned"}</td>
                    <td className="td">{c.required ? "Yes" : "No"}</td>
                    <td className="td">{label(c.designEffectiveness)}</td>
                    <td className="td">{label(c.operatingEffectiveness)}</td>
                    <td className="td">{c.evidenceReference ?? "—"}</td>
                    <td className="td">{c.mitigationRationale ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      <Panel title="Monitoring">
        <dl>
          <Field name="Monitoring approach"><Prose>{ex.monitoringApproach}</Prose></Field>
        </dl>
      </Panel>
    </div>
  );
}

async function RemediationTab({ ex, ctx }: { ex: ExceptionDetail; ctx: RequestContext }) {
  const { policy } = await getExceptionFormOptions(ctx);
  const max = durationLimitDays(policy, ex.assessment?.residualRating ?? null, ex.category.maxDurationDays, ex.emergency);
  const terminal = ["REVOKED", "REJECTED", "WITHDRAWN", "CLOSED"].includes(ex.status);
  const canAdd = !terminal && can(ctx, "remediation.manage");
  const actions =
    isModuleEnabled("finding") && can(ctx, "finding.view") ? await listRemediationFor(ctx, { exceptionId: ex.id }) : null;
  return (
    <div className="space-y-3">
    <div className="grid gap-3 xl:grid-cols-2">
      <Panel title="Exit strategy">
        <dl>
          <Field name="Exit strategy"><Prose>{ex.exitStrategy}</Prose></Field>
          <Field name="Remediation target">{fmtDate(ex.remediationTargetDate)}</Field>
        </dl>
      </Panel>
      <Panel title="Authorization period">
        <dl>
          <Field name="Requested">{fmtDate(ex.requestedEffectiveDate)} to {fmtDate(ex.requestedExpirationDate)}</Field>
          <Field name="Authorized">{ex.approvedEffectiveDate ? `${fmtDate(ex.approvedEffectiveDate)} to ${fmtDate(ex.currentExpirationDate)}` : "Not yet authorized"}</Field>
          <Field name="Original expiration">{fmtDate(ex.originalExpirationDate)}</Field>
          <Field name="Maximum duration">
            {ex.emergency
              ? `Emergency: at most ${policy.emergencyMaxHours} hours (the effective day and ${max} more)`
              : max != null
                ? `${max} days for the current residual rating`
                : "Set once the current residual risk is rated"}
          </Field>
          <Field name="Renewals">{ex.emergency ? "Emergency exceptions cannot be renewed" : ex.renewalCount}</Field>
          <Field name="First authorized">{fmtDate(ex.firstAuthorizedAt)}</Field>
        </dl>
      </Panel>
    </div>
    {actions && (
      <RemediationPanel
        title="Remediation plan"
        rows={actions}
        parent={{ exceptionId: ex.id }}
        people={canAdd ? (await getFindingFormOptions(ctx)).people : []}
        canAdd={canAdd}
        emptyText={terminal ? "The exception is no longer open." : "Add the actions that will end this exception: what will be done, by whom and by when."}
      />
    )}
    </div>
  );
}

function ApprovalsTab({ ex, pending }: { ex: ExceptionDetail; pending: ReturnType<typeof pendingStepsFor<ExceptionDetail>> }) {
  const byVersion = new Map<number, ExceptionDetail["steps"]>();
  for (const s of ex.steps) byVersion.set(s.exceptionVersion.version, [...(byVersion.get(s.exceptionVersion.version) ?? []), s]);
  const versions = [...byVersion.entries()].sort(([x], [y]) => y - x);
  const decidable = pending.filter((p) => p.blocker === null);
  const blocked = pending.filter((p) => p.blocker !== null);
  return (
    <div className="space-y-3">
      {decidable.map(({ step }) => (
        <Panel key={step.id} title={`Your decision: ${STEP_LABEL[step.kind]}`}>
          <div className="p-3">
            <ExceptionStepDecision
              exceptionId={ex.id}
              exceptionNumber={ex.exceptionNumber}
              rowVersion={ex.rowVersion}
              step={{ id: step.id, label: STEP_LABEL[step.kind], versionId: step.exceptionVersionId, version: step.exceptionVersion.version, sha256: step.exceptionVersion.contentSha256 }}
              requestedExpirationDate={ex.requestedExpirationDate ? fmtDate(ex.requestedExpirationDate) : null}
              kind={step.kind}
            />
          </div>
        </Panel>
      ))}
      {blocked.length > 0 && (
        <Alert tone="info">
          <ul className="space-y-0.5">
            {blocked.map(({ step, blocker }) => (
              <li key={step.id}><span className="font-semibold">{STEP_LABEL[step.kind]}:</span> {blocker}</li>
            ))}
          </ul>
        </Alert>
      )}

      <Panel title="Approval steps">
        {versions.length === 0 ? (
          <EmptyState title="Not submitted yet">Approvals are routed when the request is submitted.</EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr>{["Version", "Step", "Who may decide", "Status", "Decided by", "Decision", "Rationale and conditions"].map((h) => <th key={h} scope="col" className="th">{h}</th>)}</tr>
              </thead>
              <tbody>
                {versions.flatMap(([version, steps]) =>
                  steps.map((s) => (
                    <tr key={s.id} className={clsx(s.status === "INVALIDATED" && "text-muted")}>
                      <td className="td">v{version}</td>
                      <td className="td">{STEP_LABEL[s.kind]}</td>
                      <td className="td">{s.namedApprover ? s.namedApprover.name : s.eligibleRoles.map(label).join(" or ")}</td>
                      <td className="td">
                        <StatusBadge value={s.status} />
                        {s.status === "PENDING" && s.slaDueAt && <span className="ml-1 text-xs text-muted">due {fmtDate(s.slaDueAt)}</span>}
                      </td>
                      <td className="td">{s.decision ? `${s.decision.decidedBy.name}, ${fmtDateTime(s.decision.decidedAt)}` : "—"}</td>
                      <td className="td">{s.decision ? label(s.decision.decision) : "—"}</td>
                      <td className="td">
                        {s.decision ? (
                          <>
                            <span className="whitespace-pre-wrap">{s.decision.rationale}</span>
                            {s.decision.conditions && <div className="mt-1 text-xs"><span className="font-semibold">Conditions:</span> {s.decision.conditions}</div>}
                            {s.decision.approvedExpirationDate && <div className="mt-1 text-xs">Shortened expiry to {fmtDate(s.decision.approvedExpirationDate)}</div>}
                          </>
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                  )),
                )}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel title="Risk acceptance records" actions="Append-only">
        {ex.acceptances.length === 0 ? (
          <EmptyState title="No acceptance record yet">A record is written when the last approval authorizes the exception.</EmptyState>
        ) : (
          <dl>
            {ex.acceptances.map((r) => {
              if (!r.exceptionVersion) return null;
              return (
              <Field key={r.id} name={fmtDate(r.acceptedAt)}>
                <span className="font-semibold">{r.acceptedBy.name}</span> accepted <RatingBadge rating={r.acceptedRating as RatingKey | null} score={r.acceptedScore} /> residual risk (<AppetiteBadge status={r.appetiteStatus} />) for version {r.exceptionVersion.version}, valid {fmtDate(r.validFrom)} to {fmtDate(r.validTo)}, under {r.decisionAuthority}.
                <div className="mt-1 text-muted">{r.rationale}</div>
                {r.conditions && <div className="mt-1 text-xs"><span className="font-semibold">Conditions:</span> {r.conditions}</div>}
              </Field>
              );
            })}
          </dl>
        )}
      </Panel>

      <Panel title="Versions" actions="Each submission freezes the request's content; approvals are bound to one version">
        {ex.versions.length === 0 ? (
          <EmptyState title="No submitted versions" />
        ) : (
          <table className="w-full border-collapse">
            <thead>
              <tr>{["Version", "Created", "By", "Reason", "Content fingerprint (SHA-256)"].map((h) => <th key={h} scope="col" className="th">{h}</th>)}</tr>
            </thead>
            <tbody>
              {ex.versions.map((v) => (
                <tr key={v.id}>
                  <td className="td">v{v.version}{v.id === ex.approvedVersionId && <span className="ml-1 text-xs font-semibold text-low">approved</span>}</td>
                  <td className="td whitespace-nowrap">{fmtDateTime(v.createdAt)}</td>
                  <td className="td">{v.createdBy.name}</td>
                  <td className="td">{label(v.reason)}</td>
                  <td className="td font-mono text-xs break-all">{v.contentSha256}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </div>
  );
}

async function DocumentsTab({ ex, ctx }: { ex: ExceptionDetail; ctx: RequestContext }) {
  const subject = { type: "EXCEPTION" as const, id: ex.id };
  const [workspace, candidates, options] = await Promise.all([
    getExceptionEvidenceWorkspace(ctx, ex.exceptionNumber),
    listLinkableEvidence(ctx, subject),
    getEvidenceFormOptions(ctx),
  ]);
  const frozen = evidenceFrozen(ex.status);
  const kinds = roleOptions(Object.values(ExceptionDocumentKind));
  const unscanned = workspace.documents.some((d) => d.supersededAt === null && d.versions[0]?.scanStatus === "NOT_SCANNED");
  const base = `/api/v1/exceptions/${ex.exceptionNumber}/evidence`;
  return (
    <div className="space-y-4">
      {workspace.completeness.kinds.length > 0 && (
        <Panel title="Required documentation" actions={workspace.completeness.complete ? "Complete" : `${workspace.completeness.kinds.filter((k) => !["PRESENT", "UNSCANNED", "REFERENCE_ONLY"].includes(k.state)).length} not covered`}>
          <ul className="space-y-1 p-3">
            {workspace.completeness.kinds.map((k) => (
              <li key={k.kind}>
                {label(k.kind)}: <span className={clsx(["MISSING", "EXPIRED", "REJECTED"].includes(k.state) && "font-semibold text-critical")}>{ROLE_STATE_LABEL[k.state]}</span>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      <Panel title="Evidence" actions="Files, notes and links, kept in versions. Nothing is deleted.">
        {unscanned && (
          <div className="p-3">
            <Alert tone="warning">Some files were stored without a malware scan because no scanner is configured. Handle them with care.</Alert>
          </div>
        )}
        {workspace.hiddenCount > 0 && (
          <div className="p-3">
            <Alert tone="info">{workspace.hiddenCount} linked evidence item(s) not visible to you. They still count toward the required documentation.</Alert>
          </div>
        )}
        {frozen && (
          <div className="p-3">
            <Alert tone="info">{FROZEN_MESSAGE}</Alert>
          </div>
        )}
        {workspace.documents.length === 0 ? (
          <EmptyState title="No evidence added yet" />
        ) : (
          workspace.documents.map((doc) => (
            <EvidenceDocumentCard
              key={doc.id}
              doc={doc}
              subject={subject}
              frozen={frozen}
              frozenMessage={FROZEN_MESSAGE}
              can={workspace.can}
              downloadUrl={(v) => `${base}/${doc.id}/versions/${v}`}
              versionUploadUrl={`${base}/${doc.id}/versions`}
            />
          ))
        )}
      </Panel>
      {workspace.can.add && (
        <Panel title="Add evidence">
          <EvidenceAddForm
            subject={subject}
            uploadUrl={base}
            recordNoun="exception"
            kinds={kinds}
            classifications={classificationsFrom(ex.classification)}
            defaultClassification={ex.classification}
            canManage={workspace.can.manage}
            catalog={catalogOptions(options.people)}
          />
        </Panel>
      )}
      {workspace.can.add && isModuleEnabled("evidence") && can(ctx, "evidence.view") && (
        <Panel title="Link existing evidence" actions="Reuse a document already in the evidence library">
          {candidates.length === 0 ? (
            <EmptyState title="No library documents can be linked here">Documents must be current, visible to you, and classified at or above this exception.</EmptyState>
          ) : (
            <EvidenceLinkExistingForm subject={subject} candidates={candidates} roles={kinds} canManage={workspace.can.manage} />
          )}
        </Panel>
      )}
      <Panel title="Supporting references" actions="References from the request to where documents are held elsewhere">
        {ex.documents.length === 0 ? (
          <EmptyState title="No supporting references recorded" />
        ) : (
          <table className="w-full border-collapse">
            <thead>
              <tr>{["Kind", "Title", "Where it is held", "Classification", "Added by"].map((h) => <th key={h} scope="col" className="th">{h}</th>)}</tr>
            </thead>
            <tbody>
              {ex.documents.map((d) => (
                <tr key={d.id}>
                  <td className="td">{label(d.kind)}</td>
                  <td className="td">{d.title}{d.description && <div className="text-xs text-muted">{d.description}</div>}</td>
                  <td className="td break-all">{d.reference}</td>
                  <td className="td">{label(d.classification)}</td>
                  <td className="td">{d.createdBy.name}, {fmtDate(d.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </div>
  );
}

function RelatedTab({ ex, ctx, canLink }: { ex: ExceptionDetail; ctx: RequestContext; canLink: boolean }) {
  const visible = ex.riskLinks.filter((l) => canViewRisk(ctx, l.risk));
  return (
    <RelatedRecordsPanel
      title="Linked risks"
      actions="A link never changes the risk's approved rating"
      count={visible.length}
      hidden={ex.riskLinks.length - visible.length}
      noun="risk"
      empty="No risks linked"
      hiddenTestId="hidden-risks"
      footer={
        canLink ? (
          <>
            <ExceptionRiskLinkForm exceptionId={ex.id} />
            {can(ctx, "risk.create") && (
              <p className="px-3 pb-3 text-sm">
                If this exception creates a risk the register does not hold yet,{" "}
                <Link className="link" href={`/risks/new?fromException=${ex.exceptionNumber}`}>
                  propose a risk from {ex.exceptionNumber}
                </Link>
                . The risk is created as a Draft, unassessed, and linked here as Proposed.
              </p>
            )}
          </>
        ) : undefined
      }
    >
      <table className="w-full border-collapse">
        <thead>
          <tr>{["Risk", "Title", "Residual", "Relationship", "Rationale", "Reassessment", ""].map((h, i) => <th key={i} scope="col" className="th">{h || <span className="sr-only">Actions</span>}</th>)}</tr>
        </thead>
        <tbody>
          {visible.map((l) => (
            <tr key={l.id}>
              <td className="td font-mono text-xs"><Link className="link" href={`/risks/${l.risk.riskNumber}`}>{l.risk.riskNumber}</Link></td>
              <td className="td">{l.risk.title}</td>
              <td className="td"><RatingBadge rating={l.risk.residualRating} score={l.risk.residualScore} /></td>
              <td className="td">{label(l.relationship)}</td>
              <td className="td">{l.rationale ?? "—"}</td>
              <td className="td">
                {l.reassessmentRequired ? (
                  <>
                    <StatusBadge value="REASSESSMENT_REQUIRED" />
                    <div className="mt-1 text-xs text-muted">{l.reassessmentReason}</div>
                  </>
                ) : (
                  "—"
                )}
              </td>
              <td className="td">{canLink && l.relationship !== "PROPOSED" && <ExceptionRiskUnlink exceptionId={ex.id} riskId={l.riskId} riskNumber={l.risk.riskNumber} />}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </RelatedRecordsPanel>
  );
}

const OUTCOME_LABEL: Record<string, string> = {
  CONTINUE: "Continue",
  ACTION_REQUIRED: "Action required",
  RECOMMEND_CLOSURE: "Recommend closure",
  RECOMMEND_REVOCATION: "Recommend revocation",
};

function LifecycleTab({ ex, today }: { ex: ExceptionDetail; today: Date }) {
  return (
    <div className="space-y-3">
      <Panel title="Authorization periods" actions="Append-only; an early end is recorded as a termination">
        {ex.periods.length === 0 ? (
          <EmptyState title="Not authorized yet">A period is recorded each time the exception or a renewal is approved.</EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr>{["From", "To", "Version", "Granted", "Ended early", "Covers today"].map((h) => <th key={h} scope="col" className="th">{h}</th>)}</tr>
              </thead>
              <tbody>
                {ex.periods.map((p) => (
                  <tr key={p.id}>
                    <td className="td whitespace-nowrap">{fmtDate(p.effectiveFrom)}</td>
                    <td className="td whitespace-nowrap">{fmtDate(p.expiresOn)}</td>
                    <td className="td">v{p.exceptionVersion.version}</td>
                    <td className="td whitespace-nowrap">{fmtDateTime(p.grantedAt)}</td>
                    <td className="td">
                      {p.termination ? (
                        <>
                          {label(p.termination.reason)} from {fmtDate(p.termination.terminatedOn)} by {p.termination.terminatedBy.name}
                          <div className="text-xs text-muted">{p.termination.note}</div>
                        </>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="td">{periodCovers(p, today) && ex.status !== "SUSPENDED" ? "Yes" : "No"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel title="Renewal requests" actions={ex.emergency ? "Emergency exceptions cannot be renewed" : "No automatic renewal; each renewal is a new approved request"}>
        {ex.renewals.length === 0 ? (
          <EmptyState title="No renewal requested" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr>{["Renewal", "Status", "Requested", "Extends from", "Version", "Justification and progress", "Outcome"].map((h) => <th key={h} scope="col" className="th">{h}</th>)}</tr>
              </thead>
              <tbody>
                {ex.renewals.map((r) => (
                  <tr key={r.id}>
                    <td className="td">R{r.sequence}</td>
                    <td className="td"><StatusBadge value={r.status} /></td>
                    <td className="td whitespace-nowrap">{r.requestedBy.name}, {fmtDate(r.requestedAt)}</td>
                    <td className="td whitespace-nowrap">{fmtDate(r.previousExpirationDate)}</td>
                    <td className="td">{r.version ? `v${r.version.version}` : "—"}</td>
                    <td className="td">
                      <div className="whitespace-pre-wrap">{r.justification}</div>
                      <div className="mt-1 text-xs text-muted"><span className="font-semibold">Progress:</span> {r.progressSummary}</div>
                    </td>
                    <td className="td">{r.decidedAt ? <>{fmtDate(r.decidedAt)}{r.outcomeNote && <div className="text-xs text-muted">{r.outcomeNote}</div>}</> : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel title="Periodic reviews" actions={`Every ${ex.category.reviewFrequencyDays} days for this category, never after expiry`}>
        {ex.reviews.length === 0 ? (
          <EmptyState title="No periodic review recorded">{ex.nextReviewDate ? `The first review is due on ${fmtDate(ex.nextReviewDate)}.` : null}</EmptyState>
        ) : (
          <table className="w-full border-collapse">
            <thead>
              <tr>{["Reviewed", "By", "Outcome", "Was due", "Next review", "Notes"].map((h) => <th key={h} scope="col" className="th">{h}</th>)}</tr>
            </thead>
            <tbody>
              {ex.reviews.map((r) => (
                <tr key={r.id}>
                  <td className="td whitespace-nowrap">{fmtDate(r.reviewedAt)}</td>
                  <td className="td">{r.reviewedBy.name}</td>
                  <td className="td">{OUTCOME_LABEL[r.outcome] ?? label(r.outcome)}</td>
                  <td className="td whitespace-nowrap">{fmtDate(r.dueDate)}</td>
                  <td className="td whitespace-nowrap">{fmtDate(r.nextReviewDate)}</td>
                  <td className="td whitespace-pre-wrap">{r.notes}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </div>
  );
}

async function ActivityTab({ exceptionId }: { exceptionId: string }) {
  const ctx = await getContext();
  const record = { type: "EXCEPTION", id: exceptionId } as const;
  return <ActivityPanel record={record} timeline={await listRecordTimeline(ctx, record)} />;
}
