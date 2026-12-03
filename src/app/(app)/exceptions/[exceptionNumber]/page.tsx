import clsx from "clsx";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { ChangeSummary } from "@/components/ChangeSummary";
import { EvidenceAddForm, EvidenceDocumentActions, ExceptionCommentForm } from "@/components/EvidenceForms";
import { ExceptionActions, type ExceptionActionGrants } from "@/components/ExceptionActions";
import { Markdown } from "@/components/Markdown";
import { ExceptionRiskLinkForm, ExceptionRiskUnlink } from "@/components/ExceptionRiskLinks";
import { ExceptionStepDecision } from "@/components/ExceptionStepDecision";
import { Alert, AppetiteBadge, EmptyState, ExceptionStatusBadge, Field, Panel, Prose, RatingBadge, StatusBadge, ValidityBadge } from "@/components/ui";
import { APPETITE_LABEL, fmtBytes, fmtDate, fmtDateTime, label, type RatingKey } from "@/lib/format";
import { Classification, ExceptionDocumentKind } from "@/generated/prisma/enums";
import { getContext } from "@/server/auth/session";
import { canOnException, type RequestContext } from "@/server/authz/authorize";
import { classificationAtLeast, supersedeBlocker } from "@/server/domains/evidence/rules";
import { getExceptionEvidenceWorkspace, type EvidenceDocumentView } from "@/server/domains/evidence/service";
import { listExceptionComments } from "@/server/domains/exception/comments";
import { mergeActivity } from "@/server/domains/exception/activity";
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
  listExceptionActivity,
  openRenewal,
  pendingStepsFor,
  previewAppetite,
  type ExceptionDetail,
} from "@/server/domains/exception/service";
import { requirementLabel } from "@/server/domains/exception/taxonomy";
import { isoDay, todayUtc } from "@/server/validation";

type Props = { params: Promise<{ exceptionNumber: string }>; searchParams: Promise<{ tab?: string; submitted?: string }> };

const TABS = [
  { key: "overview", label: "Overview" },
  { key: "scope", label: "Scope" },
  { key: "assessment", label: "Risk Assessment" },
  { key: "controls", label: "Compensating Controls" },
  { key: "remediation", label: "Remediation Plan" },
  { key: "approvals", label: "Approvals and Risk Acceptance" },
  { key: "lifecycle", label: "Renewals and Reviews" },
  { key: "documents", label: "Documentation and Evidence" },
  { key: "related", label: "Related Records" },
  { key: "activity", label: "Activity" },
] as const;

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
  const tab = TABS.find((t) => t.key === tabParam)?.key ?? "overview";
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

      <header className="panel sticky top-0 z-10 mb-3 p-3" data-testid="exception-summary">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs text-muted">{ex.exceptionNumber}</span>
              <ExceptionStatusBadge status={status} />
              <ValidityBadge valid={valid} />
              <AppetiteBadge status={appetite.status} />
              {ex.emergency && <StatusBadge value="EMERGENCY" />}
              {reviewOverdue && <StatusBadge value="REVIEW_OVERDUE" />}
              {ex.classification !== "INTERNAL" && <StatusBadge value={ex.classification} />}
            </div>
            <h1 className="mt-1 text-lg font-semibold leading-tight">{ex.title}</h1>
            <p className="mt-0.5 text-muted">
              {ex.category.name}
              {ex.subcategory && ` · ${ex.subcategory.name}`}
              {ex.policyReference && ` · Deviates from ${ex.policyReference}${ex.clauseReference ? ` ${ex.clauseReference}` : ""}`}
            </p>
          </div>
        </div>
        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 border-t border-line pt-3 md:grid-cols-4 xl:grid-cols-8">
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
        </dl>
        <div className="mt-3 border-t border-line pt-3 empty:hidden">
          <ExceptionActions exceptionId={ex.id} exceptionNumber={ex.exceptionNumber} rowVersion={ex.rowVersion} can={can} editLabel={editLabel} review={reviewDates} />
        </div>
      </header>

      <nav aria-label="Exception sections" className="mb-3 flex flex-wrap gap-1 border-b border-line">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={`/exceptions/${ex.exceptionNumber}?tab=${t.key}`}
            aria-current={tab === t.key ? "page" : undefined}
            className={clsx("-mb-px border-b-2 px-3 py-1.5", tab === t.key ? "border-accent font-semibold text-fg" : "border-transparent text-muted hover:text-fg")}
          >
            {t.label}
          </Link>
        ))}
      </nav>

      {tab === "overview" && <OverviewTab ex={ex} />}
      {tab === "scope" && <ScopeTab ex={ex} />}
      {tab === "assessment" && <AssessmentTab ex={ex} appetiteExplanation={appetite.explanation} />}
      {tab === "controls" && <ControlsTab ex={ex} />}
      {tab === "remediation" && <RemediationTab ex={ex} ctx={ctx} />}
      {tab === "approvals" && <ApprovalsTab ex={ex} pending={pending} />}
      {tab === "lifecycle" && <LifecycleTab ex={ex} today={today} />}
      {tab === "documents" && <DocumentsTab ex={ex} ctx={ctx} />}
      {tab === "related" && <RelatedTab ex={ex} canLink={canEdit && !["REVOKED", "REJECTED", "WITHDRAWN", "CLOSED"].includes(ex.status)} />}
      {tab === "activity" && <ActivityTab exceptionId={ex.id} canComment={may("exception.comment")} />}
    </>
  );
}

function Summary({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-[11px] uppercase tracking-wide text-muted">{name}</dt>
      <dd className="mt-0.5 font-medium">{children}</dd>
    </div>
  );
}

function person(p: { name: string; title: string | null } | null) {
  return p ? `${p.name}${p.title ? `, ${p.title}` : ""}` : null;
}

function OverviewTab({ ex }: { ex: ExceptionDetail }) {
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

function ScopeTab({ ex }: { ex: ExceptionDetail }) {
  const flags = [ex.internetExposed && "Internet-exposed", ex.crownJewel && "Crown jewel", ex.privacyImpact && "Privacy implications", ex.soxRelevant && "SOX-relevant"].filter(Boolean);
  return (
    <div className="space-y-3">
      <Panel title="Characteristics">
        <dl>
          <Field name="Flags">{flags.length ? flags.join(" · ") : "None"}</Field>
          <Field name="Data classifications">{ex.dataClassifications.length ? ex.dataClassifications.map(label).join(", ") : null}</Field>
          <Field name="Category requirements">{ex.category.requirements.length ? ex.category.requirements.map(requirementLabel).join("; ") : "None"}</Field>
        </dl>
      </Panel>
      <Panel title="Items in scope" actions="Recorded by identifier; asset inventory links arrive with the Business Context module">
        {ex.scopeItems.length === 0 ? (
          <EmptyState title="No scope items recorded" />
        ) : (
          <table className="w-full border-collapse">
            <thead>
              <tr>{["Kind", "Identifier", "Description", "In scope"].map((h) => <th key={h} scope="col" className="th">{h}</th>)}</tr>
            </thead>
            <tbody>
              {ex.scopeItems.map((i) => (
                <tr key={i.id}>
                  <td className="td">{label(i.kind)}</td>
                  <td className="td font-mono text-xs">{i.identifier}</td>
                  <td className="td">{i.description ?? "—"}</td>
                  <td className="td">{i.excluded ? "Excluded" : "Included"}</td>
                </tr>
              ))}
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
                    <td className="td"><span className="font-mono text-xs">{c.control.controlCode}</span> {c.control.name}</td>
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
  return (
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
            {ex.acceptances.map((r) => (
              <Field key={r.id} name={fmtDate(r.acceptedAt)}>
                <span className="font-semibold">{r.acceptedBy.name}</span> accepted <RatingBadge rating={r.acceptedRating as RatingKey | null} score={r.acceptedScore} /> residual risk (<AppetiteBadge status={r.appetiteStatus} />) for version {r.exceptionVersion.version}, valid {fmtDate(r.validFrom)} to {fmtDate(r.validTo)}, under {r.decisionAuthority}.
                <div className="mt-1 text-muted">{r.rationale}</div>
                {r.conditions && <div className="mt-1 text-xs"><span className="font-semibold">Conditions:</span> {r.conditions}</div>}
              </Field>
            ))}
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

const SCAN_NOTE: Record<string, string> = {
  NOT_SCANNED: "Not scanned: no malware scanner is configured",
  CLEAN: "Scanned: clean",
};

const KIND_STATE: Record<string, string> = {
  PRESENT: "Present",
  UNSCANNED: "Present, file not scanned",
  REFERENCE_ONLY: "Reference only, no content held",
  MISSING: "Missing",
};

function EvidenceDocument({ doc, exceptionNumber, frozen, can }: { doc: EvidenceDocumentView; exceptionNumber: string; frozen: boolean; can: { add: boolean; manage: boolean } }) {
  const latest = doc.versions[0];
  const superseded = doc.supersededAt !== null;
  const blocker = supersedeBlocker(doc, { frozen, frozenMessage: FROZEN_MESSAGE });
  return (
    <section className="space-y-2 border-b border-line p-3 last:border-b-0" aria-label={`Evidence: ${doc.title}`}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-semibold">{doc.title}</h3>
        <span className="text-xs text-muted">{label(doc.role)}</span>
        <span className="text-xs text-muted">{label(doc.classification)}</span>
        {doc.required && <span className="rounded border border-line px-1 text-xs">Required</span>}
        {doc.legalHold && <span className="rounded border border-moderate/40 bg-moderate-bg px-1 text-xs text-moderate">Legal hold</span>}
        {superseded && <span className="rounded border border-line px-1 text-xs">Superseded</span>}
      </div>
      {doc.description && <p className="text-muted">{doc.description}</p>}
      {doc.labels.length > 0 && <p className="text-xs text-muted">Labels: {doc.labels.join(", ")}</p>}
      {superseded && <p className="text-xs text-muted">Superseded {fmtDate(doc.supersededAt)} by {doc.supersededBy?.name}: {doc.supersededReason}</p>}
      {doc.retainUntil && <p className="text-xs text-muted">Keep until {fmtDate(doc.retainUntil)}</p>}
      {latest && (
        <div className="rounded border border-line p-2">
          <p className="text-xs text-muted">Version {latest.version}, {fmtDateTime(latest.createdAt)}, {latest.createdBy.name}</p>
          {latest.contentKind === "FILE" && (
            <p>
              <a className="text-accent underline" href={`/api/v1/exceptions/${exceptionNumber}/evidence/${doc.id}/versions/${latest.version}`}>
                Download {latest.fileName}
              </a>{" "}
              <span className="text-xs text-muted">
                {fmtBytes(latest.sizeBytes)}, SHA-256 {latest.sha256?.slice(0, 12)}…, {SCAN_NOTE[latest.scanStatus] ?? ""}
              </span>
            </p>
          )}
          {latest.contentKind === "NOTE" && latest.body && <Markdown source={latest.body} />}
          {latest.contentKind === "LINK" && latest.externalUrl && (
            <p>
              <a className="break-all text-accent underline" href={latest.externalUrl} target="_blank" rel="noopener noreferrer nofollow">{latest.externalUrl}</a>{" "}
              <span className="text-xs text-muted">External link, not checked by the platform</span>
            </p>
          )}
        </div>
      )}
      {doc.versions.length > 1 && (
        <details>
          <summary className="cursor-pointer text-xs">Version history ({doc.versions.length})</summary>
          <ul className="mt-1 space-y-1 text-xs">
            {doc.versions.map((v) => (
              <li key={v.id}>
                Version {v.version}, {fmtDateTime(v.createdAt)}, {v.createdBy.name}
                {v.changeNote ? `: ${v.changeNote}` : ""}
                {v.contentKind === "FILE" && (
                  <>
                    {" "}
                    <a className="text-accent underline" href={`/api/v1/exceptions/${exceptionNumber}/evidence/${doc.id}/versions/${v.version}`}>Download {v.fileName}</a>
                  </>
                )}
                {v.contentKind === "LINK" && <> {v.externalUrl}</>}
                {v.contentKind === "NOTE" && <> Note, {v.body?.length ?? 0} characters</>}
              </li>
            ))}
          </ul>
        </details>
      )}
      <EvidenceDocumentActions
        exceptionNumber={exceptionNumber}
        evidenceId={doc.id}
        title={doc.title}
        rowVersion={doc.rowVersion}
        required={doc.required}
        legalHold={doc.legalHold}
        retainUntil={doc.retainUntil ? isoDay(doc.retainUntil) : ""}
        superseded={superseded}
        canAdd={can.add}
        canManage={can.manage}
        supersedeBlocker={blocker}
      />
    </section>
  );
}

async function DocumentsTab({ ex, ctx }: { ex: ExceptionDetail; ctx: RequestContext }) {
  const workspace = await getExceptionEvidenceWorkspace(ctx, ex.exceptionNumber);
  const frozen = evidenceFrozen(ex.status);
  const kinds = Object.values(ExceptionDocumentKind).map((value) => ({ value, label: label(value) }));
  const classifications = Object.values(Classification)
    .filter((c) => classificationAtLeast(c, ex.classification))
    .map((value) => ({ value, label: label(value) }));
  const unscanned = workspace.documents.some((d) => d.supersededAt === null && d.versions[0]?.scanStatus === "NOT_SCANNED");
  return (
    <div className="space-y-4">
      {workspace.completeness.kinds.length > 0 && (
        <Panel title="Required documentation" actions={workspace.completeness.complete ? "Complete" : `${workspace.completeness.missing.length} missing`}>
          <ul className="space-y-1 p-3">
            {workspace.completeness.kinds.map((k) => (
              <li key={k.kind}>
                {label(k.kind)}: <span className={clsx(k.state === "MISSING" && "font-semibold text-critical")}>{KIND_STATE[k.state]}</span>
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
            <Alert tone="info">{workspace.hiddenCount} document(s) above your clearance are not shown. They still count toward the required documentation.</Alert>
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
          workspace.documents.map((doc) => <EvidenceDocument key={doc.id} doc={doc} exceptionNumber={ex.exceptionNumber} frozen={frozen} can={workspace.can} />)
        )}
      </Panel>
      {workspace.can.add && (
        <Panel title="Add evidence">
          <EvidenceAddForm
            exceptionId={ex.id}
            exceptionNumber={ex.exceptionNumber}
            kinds={kinds}
            classifications={classifications}
            defaultClassification={ex.classification}
            canManage={workspace.can.manage}
          />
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

function RelatedTab({ ex, canLink }: { ex: ExceptionDetail; canLink: boolean }) {
  return (
    <Panel title="Linked risks" actions="A link never changes the risk's approved rating">
      {ex.riskLinks.length === 0 ? (
        <EmptyState title="No risks linked" />
      ) : (
        <table className="w-full border-collapse">
          <thead>
            <tr>{["Risk", "Title", "Residual", "Relationship", "Rationale", "Reassessment", ""].map((h, i) => <th key={i} scope="col" className="th">{h || <span className="sr-only">Actions</span>}</th>)}</tr>
          </thead>
          <tbody>
            {ex.riskLinks.map((l) => (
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
                <td className="td">{canLink && <ExceptionRiskUnlink exceptionId={ex.id} riskId={l.riskId} riskNumber={l.risk.riskNumber} />}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {canLink && (
        <div className="border-t border-line">
          <ExceptionRiskLinkForm exceptionId={ex.id} />
        </div>
      )}
    </Panel>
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

async function ActivityTab({ exceptionId, canComment }: { exceptionId: string; canComment: boolean }) {
  const ctx = await getContext();
  const [events, comments] = await Promise.all([listExceptionActivity(ctx, exceptionId), listExceptionComments(ctx, exceptionId)]);
  const entries = mergeActivity(events, comments);
  return (
    <div className="space-y-4">
      {canComment && (
        <Panel title="Comments" actions="Part of the record; they cannot be edited or removed">
          <ExceptionCommentForm exceptionId={exceptionId} />
        </Panel>
      )}
      <Panel title="Activity" actions="Audit events and comments, newest first. The audit record is append-only.">
        <table className="w-full border-collapse">
          <thead>
            <tr>{["When", "Who", "Action", "Change", "Rationale"].map((h) => <th key={h} scope="col" className="th">{h}</th>)}</tr>
          </thead>
          <tbody>
            {entries.map((entry) =>
              entry.kind === "event" ? (
                <tr key={entry.id}>
                  <td className="td whitespace-nowrap">{fmtDateTime(entry.event.occurredAt)}</td>
                  <td className="td whitespace-nowrap">{entry.event.actorLabel.replace(/ <.*>$/, "")}</td>
                  <td className="td whitespace-nowrap font-mono text-xs">{entry.event.action}</td>
                  <td className="td"><ChangeSummary previous={entry.event.previousValues} next={entry.event.newValues} /></td>
                  <td className="td">{entry.event.rationale ?? "—"}</td>
                </tr>
              ) : (
                <tr key={entry.id}>
                  <td className="td whitespace-nowrap">{fmtDateTime(entry.comment.createdAt)}</td>
                  <td className="td whitespace-nowrap">{entry.comment.author.name}</td>
                  <td className="td whitespace-nowrap text-xs">Comment</td>
                  <td className="td whitespace-pre-wrap" colSpan={2}>{entry.comment.correctsId && <span className="text-xs text-muted">Correction of an earlier comment. </span>}{entry.comment.body}</td>
                </tr>
              ),
            )}
          </tbody>
        </table>
      </Panel>
    </div>
  );
}
