import clsx from "clsx";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { ActivityPanel } from "@/components/record/ActivityPanel";
import { RecordHeader, RecordTabs, SummaryItem as Summary } from "@/components/record/RecordHeader";
import { RelatedRecordsPanel } from "@/components/record/RelatedRecordsPanel";
import { LinkPicker, UnlinkButton } from "@/components/InventoryActions";
import { RiskActions } from "@/components/RiskActions";
import { Alert, AppetiteBadge, CrownJewelBadge, EmptyState, ExceptionStatusBadge, Field, Panel, Prose, RatingBadge, StatusBadge, ValidityBadge } from "@/components/ui";
import { fmtDate, fmtDateTime, label } from "@/lib/format";
import { currentTab } from "@/lib/record-tabs";
import { getContext } from "@/server/auth/session";
import { TreatmentActions } from "@/components/TreatmentActions";
import { can as hasPermission, canOnRisk, type RequestContext } from "@/server/authz/authorize";
import { allowedTreatmentActions } from "@/server/domains/treatment/rules";
import { treatmentFacts } from "@/server/domains/treatment/service";
import { getDb } from "@/server/db";
import { AppError } from "@/server/errors";
import { evaluateAppetiteForRisk } from "@/server/domains/assessment/service";
import { countRiskReassessmentFlags, listExceptionsForRisk } from "@/server/domains/exception/service";
import { listRiskInventory, listRiskLinkChoices } from "@/server/domains/inventory/service";
import { listVendorLinkChoices, listVendorsForRisk } from "@/server/domains/vendor/service";
import { vendorCategoryLabel } from "@/lib/vendors";
import { getRiskByNumber, getRiskFormOptions, type RiskDetail } from "@/server/domains/risk/service";
import { scoreIfComplete } from "@/server/domains/scoring/engine";
import { loadScoringDefinition } from "@/server/domains/scoring/repository";
import { ASSESSABLE_STATES } from "@/server/domains/workflow/lifecycle";
import { listRecordTimeline } from "@/server/platform/comments/service";
import { isModuleEnabled } from "@/lib/modules";
import { visibleRiskTabs } from "./tabs";

type Props = { params: Promise<{ riskNumber: string }>; searchParams: Promise<{ tab?: string; submitted?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: (await params).riskNumber };
}

async function load(riskNumber: string) {
  const ctx = await getContext();
  try {
    return { ctx, risk: await getRiskByNumber(ctx, riskNumber) };
  } catch (e) {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
}

export default async function RiskDetailPage({ params, searchParams }: Props) {
  const { riskNumber } = await params;
  const { tab: tabParam, submitted } = await searchParams;
  const { ctx, risk } = await load(riskNumber);
  const tabs = visibleRiskTabs();
  const tab = currentTab(tabs, tabParam);

  const openAssessment = risk.assessments.find((a) => a.status === "DRAFT" || a.status === "SUBMITTED");
  const current = risk.assessments.find((a) => a.id === risk.currentAssessmentId) ?? null;
  const can = {
    edit: canOnRisk(ctx, "risk.edit", risk) && risk.lifecycleStatus !== "CLOSED",
    assignOwner: canOnRisk(ctx, "risk.assignOwner", risk) && risk.lifecycleStatus !== "CLOSED",
    assess: canOnRisk(ctx, "risk.assess", risk) && risk.lifecycleStatus !== "CLOSED",
    close: canOnRisk(ctx, "risk.close", risk) && risk.lifecycleStatus === "MONITORING" && risk.ownerId !== ctx.userId,
    reopen: canOnRisk(ctx, "risk.reopen", risk) && risk.lifecycleStatus === "CLOSED",
  };
  const canStart = !openAssessment && !!risk.ownerId && ASSESSABLE_STATES.includes(risk.lifecycleStatus);
  const blockedReason = risk.lifecycleStatus === "CLOSED"
    ? "This risk is closed. It is kept for the record and is not counted as open exposure. Reopening returns it to Assessment."
    : !risk.ownerId
    ? "Assign an accountable owner to move this risk out of Draft and assess it."
    : risk.lifecycleStatus === "DRAFT"
      ? "Move the risk to Identified to make it active and assessable."
      : openAssessment?.status === "SUBMITTED"
        ? "An assessment is awaiting approval."
        : null;

  const [options, appetite, reassessmentFlags] = await Promise.all([
    can.assignOwner ? getRiskFormOptions(ctx) : null,
    evaluateAppetiteForRisk(getDb(), ctx.organizationId, risk.categoryId, risk.residualScore),
    countRiskReassessmentFlags(ctx, risk.id),
  ]);

  const openTreatments = risk.treatments.filter((t) => t.status === "PLANNED" || t.status === "IN_PROGRESS");

  return (
    <>
      <Breadcrumbs items={[{ label: "Cyber Risk Register", href: "/risks" }, { label: risk.riskNumber }]} />

      {submitted && <div className="mb-2"><Alert tone="success">Assessment submitted for approval. The official risk position will change only if it is approved.</Alert></div>}
      {reassessmentFlags > 0 && (
        <div className="mb-2" data-testid="reassessment-required">
          <Alert tone="warning">
            Reassessment required: {reassessmentFlags === 1 ? "a linked exception accepts" : `${reassessmentFlags} linked exceptions accept`} more residual risk than this risk&apos;s approved assessment, or the risk is unassessed. The rating is not changed
            automatically; approving a new assessment clears this.
          </Alert>
        </div>
      )}

      <RecordHeader
        identifier={risk.riskNumber}
        badges={
          <>
            <StatusBadge value={risk.lifecycleStatus} />
            <AppetiteBadge status={risk.appetiteStatus} />
            {risk.classification !== "INTERNAL" && <StatusBadge value={risk.classification} />}
          </>
        }
        title={risk.title}
        subtitle={risk.riskStatement}
        summary={
          <>
            <Summary name="Residual rating">
              <RatingBadge rating={risk.residualRating} score={risk.residualScore} />
            </Summary>
            {risk.treatmentPriority && (
              <Summary name="Treatment priority">
                <span data-testid="risk-treatment-priority">{label(risk.treatmentPriority)} ({risk.treatmentPriorityScore})</span>
              </Summary>
            )}
            {risk.riskTrend && risk.riskTrend !== "INSUFFICIENT_HISTORY" && (
              <Summary name="Risk trend">{label(risk.riskTrend)}</Summary>
            )}
            <Summary name="Accountable owner">{risk.owner?.name ?? <span className="font-medium text-moderate">Not assigned</span>}</Summary>
            <Summary name="Assessment">{label(risk.assessmentState)}</Summary>
            <Summary name="Last assessed">{fmtDate(risk.lastAssessedAt)}</Summary>
            <Summary name="Next review">{fmtDate(risk.nextReviewDate)}</Summary>
            <Summary name="Open treatments">{openTreatments.length}</Summary>
          </>
        }
        actions={
          <RiskActions
            riskId={risk.id}
            riskNumber={risk.riskNumber}
            ownerId={risk.ownerId}
            ownerCandidates={options?.ownerCandidates ?? []}
            can={can}
            state={{
              canIdentify: risk.lifecycleStatus === "DRAFT" && !!risk.ownerId,
              canStartAssessment: canStart,
              hasDraft: openAssessment?.status === "DRAFT",
              closed: risk.lifecycleStatus === "CLOSED",
              blockedReason,
            }}
          />
        }
      />

      <section aria-label="Risk position" className="mb-3 grid gap-2 md:grid-cols-3">
        <StageCard title="Inherent" note="Before controls · approved" l={risk.inherentLikelihood} i={risk.inherentImpact} score={risk.inherentScore} rating={risk.inherentRating} />
        <StageCard title="Residual" note="After existing controls · approved" l={risk.residualLikelihood} i={risk.residualImpact} score={risk.residualScore} rating={risk.residualRating} emphasised />
        <StageCard title="Target" note="After planned treatment · estimate" l={risk.targetLikelihood} i={risk.targetImpact} score={risk.targetScore} rating={risk.targetRating} />
      </section>

      <RecordTabs label="Risk sections" tabs={tabs} current={tab} basePath={`/risks/${risk.riskNumber}`} />

      {tab === "overview" && <OverviewTab risk={risk} appetiteExplanation={appetite.explanation} />}
      {tab === "assessment" && <AssessmentTab risk={risk} current={current} organizationId={ctx.organizationId} />}
      {tab === "controls" && <ControlsTab risk={risk} current={current} />}
      {tab === "treatment" && <TreatmentTab risk={risk} ctx={ctx} />}
      {tab === "approvals" && <ApprovalsTab risk={risk} />}
      {tab === "inventory" && <InventoryTab risk={risk} ctx={ctx} />}
      {tab === "exceptions" && <ExceptionsTab risk={risk} ctx={ctx} />}
      {tab === "activity" && <ActivityTab riskId={risk.id} />}
    </>
  );
}

function StageCard({ title, note, l, i, score, rating, emphasised }: { title: string; note: string; l: number | null; i: number | null; score: number | null; rating: RiskDetail["residualRating"]; emphasised?: boolean }) {
  return (
    <div className={clsx("panel p-3", emphasised && "border-accent")}>
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-wide text-muted">{title}</span>
        <RatingBadge rating={rating} score={score} />
      </div>
      <div className="mt-1 text-sm">{score == null ? <span className="text-muted">No approved assessment</span> : <>Likelihood {l} × Impact {i} = <strong>{score}</strong></>}</div>
      <div className="text-[11px] text-muted">{note}</div>
    </div>
  );
}

function OverviewTab({ risk, appetiteExplanation }: { risk: RiskDetail; appetiteExplanation: string }) {
  return (
    <div className="grid gap-3 xl:grid-cols-2">
      <Panel title="Risk identification">
        <dl>
          <Field name="Category">{risk.category.name}</Field>
          <Field name="Threat or condition">{risk.threatOrCondition}</Field>
          <Field name="Risk event">{risk.riskEvent}</Field>
          <Field name="Affected asset or process">{risk.affectedAssetOrProcess}</Field>
          <Field name="Business consequence">{risk.businessConsequence}</Field>
          <Field name="Executive summary"><Prose>{risk.executiveSummary}</Prose></Field>
          <Field name="Description"><Prose>{risk.description}</Prose></Field>
          <Field name="Vulnerability"><Prose>{risk.vulnerability}</Prose></Field>
          <Field name="Root cause"><Prose>{risk.rootCause}</Prose></Field>
          <Field name="Date identified">{fmtDate(risk.dateIdentified)}</Field>
          <Field name="Identified by">{risk.identifiedBy.name}</Field>
          <Field name="Confidentiality">{label(risk.classification)}</Field>
        </dl>
      </Panel>
      <div className="space-y-3">
        <Panel title="Accountability">
          <dl>
            <Field name="Accountable owner">{risk.owner ? `${risk.owner.name}${risk.owner.title ? `, ${risk.owner.title}` : ""}` : null}</Field>
            <Field name="Executive sponsor">{risk.executiveSponsor?.name}</Field>
            <Field name="Security risk manager">{risk.securityRiskManager?.name}</Field>
            <Field name="Assigned assessor">{risk.assessor?.name}</Field>
          </dl>
        </Panel>
        <Panel title="Business context">
          <dl>
            <Field name="Business unit">{risk.businessUnit?.name}</Field>
            <Field name="Region">{risk.region?.name}</Field>
            <Field name="Legal entity">{risk.legalEntity?.name}</Field>
          </dl>
        </Panel>
        <Panel title="Governance status">
          <dl>
            <Field name="Lifecycle">{label(risk.lifecycleStatus)}</Field>
            <Field name="Assessment">{label(risk.assessmentState)}</Field>
            <Field name="Approval">{label(risk.approvalStatus)}</Field>
            <Field name="Treatment strategy">{risk.treatmentStrategy ? label(risk.treatmentStrategy) : null}</Field>
            <Field name="Acceptance">
              {risk.acceptanceStatus === "FORMAL_ACCEPTANCE_REQUIRED"
                ? "Accept strategy approved; a formal acceptance record is required. The risk remains active exposure."
                : "Not requested"}
            </Field>
            <Field name="Monitoring">{label(risk.monitoringStatus)}</Field>
            <Field name="Appetite"><AppetiteBadge status={risk.appetiteStatus} /> <span className="text-muted">{appetiteExplanation}</span></Field>
            {risk.treatmentPriority && (
              <Field name="Treatment priority">
                {label(risk.treatmentPriority)} ({risk.treatmentPriorityScore}){" "}
                <span className="text-muted">{risk.treatmentPriorityExplanation}</span>
              </Field>
            )}
            {risk.riskTrend && <Field name="Risk trend">{label(risk.riskTrend)}</Field>}
          </dl>
        </Panel>
      </div>
    </div>
  );
}

async function AssessmentTab({ risk, current, organizationId }: { risk: RiskDetail; current: RiskDetail["assessments"][number] | null; organizationId: string }) {
  if (risk.assessments.length === 0) {
    return (
      <Panel>
        <EmptyState title="This risk has not been assessed">Its exposure is unknown. It is reported as unassessed, not as low risk.</EmptyState>
      </Panel>
    );
  }
  const previous = current ? risk.assessments.find((a) => a.status === "SUPERSEDED" && a.version < current.version) ?? null : null;
  const definition = current ? await loadScoringDefinition(getDb(), organizationId, current.scoringModelVersionId) : null;
  const explain = (l: number | null, i: number | null) => (definition ? scoreIfComplete(definition, l, i)?.explanation : null);

  return (
    <div className="space-y-3">
      {current && (
        <div className="grid gap-3 xl:grid-cols-2">
          <Panel title={`Current approved assessment · version ${current.version}`}>
            <dl>
              <Field name="Methodology">{current.scoringModelVersion.scoringModel.name} v{current.scoringModelVersion.version}</Field>
              <Field name="Assessor">{current.assessor.name}</Field>
              <Field name="Approved by">{current.approvedBy?.name} on {fmtDate(current.approvedAt)}</Field>
              <Field name="Confidence">{label(current.confidence)}</Field>
              {current.factorRatings?.length > 0 && (
                <Field name="Qualitative factors">
                  {current.factorRatings.map((f) => `${label(f.kind)} ${f.level}`).join(" · ")}
                </Field>
              )}
              <Field name="Scenario"><Prose>{current.scenario}</Prose></Field>
              <Field name="Rationale"><Prose>{current.rationale}</Prose></Field>
              <Field name="Assumptions"><Prose>{current.assumptions}</Prose></Field>
              <Field name="Evidence relied on"><Prose>{current.evidenceSummary}</Prose></Field>
              <Field name="Next assessment">{fmtDate(current.nextAssessmentDate)}</Field>
            </dl>
          </Panel>
          <Panel title="How the scores were calculated">
            <dl>
              <Field name="Inherent">
                <p>{explain(current.inherentLikelihood, current.inherentImpact)}</p>
                <p className="mt-1 text-muted">
                  Impact is the highest rated dimension:{" "}
                  {current.impactRatings.filter((r) => r.stage === "INHERENT").sort((a, b) => b.level - a.level).map((r) => `${label(r.dimension)} ${r.level}`).join(", ")}.
                </p>
                <p className="mt-1"><Prose>{current.inherentLikelihoodRationale}</Prose></p>
                <p className="mt-1"><Prose>{current.inherentImpactRationale}</Prose></p>
              </Field>
              <Field name="Residual">
                <p>{explain(current.residualLikelihood, current.residualImpact)}</p>
                <p className="mt-1 text-muted">Assessed directly from likelihood and impact after existing controls. It is not derived from the inherent score.</p>
                <p className="mt-1"><Prose>{current.residualRationale}</Prose></p>
                {current.overrideRationale && <p className="mt-1"><strong>Override rationale:</strong> {current.overrideRationale}</p>}
              </Field>
              <Field name="Target">
                <p>{explain(current.targetLikelihood, current.targetImpact)}</p>
                <p className="mt-1 text-muted">An estimate of exposure after planned treatment, not an observed position.</p>
                <p className="mt-1"><Prose>{current.targetRationale}</Prose></p>
              </Field>
              <Field name="Appetite at approval">
                <AppetiteBadge status={current.appetiteStatus} />{" "}
                {current.appetiteMaxScore != null && <span className="text-muted">Appetite up to {current.appetiteMaxScore}, tolerance up to {current.toleranceMaxScore}.</span>}
              </Field>
            </dl>
          </Panel>
        </div>
      )}

      {current && previous && (
        <Panel title={`Comparison with previous approved assessment (version ${previous.version})`}>
          <table className="w-full border-collapse">
            <thead>
              <tr>
                <th scope="col" className="th">Stage</th>
                <th scope="col" className="th">Version {previous.version} · {fmtDate(previous.approvedAt)}</th>
                <th scope="col" className="th">Version {current.version} · {fmtDate(current.approvedAt)}</th>
                <th scope="col" className="th">Movement</th>
              </tr>
            </thead>
            <tbody>
              {(["inherent", "residual", "target"] as const).map((stage) => {
                const before = previous[`${stage}Score`];
                const after = current[`${stage}Score`];
                const delta = before != null && after != null ? after - before : null;
                return (
                  <tr key={stage}>
                    <th scope="row" className="td text-left font-medium">{label(stage)}</th>
                    <td className="td"><RatingBadge rating={previous[`${stage}Rating`]} score={before} /></td>
                    <td className="td"><RatingBadge rating={current[`${stage}Rating`]} score={after} /></td>
                    <td className="td">{delta == null ? "—" : delta === 0 ? "No change in score" : delta > 0 ? `Increased by ${delta}` : `Decreased by ${-delta}`}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {previous.scoringModelVersionId !== current.scoringModelVersionId && (
            <p className="px-3 py-2 text-xs text-muted">
              These assessments were scored under different methodology versions. Each keeps the rating it was approved with; ratings are not recalculated.
            </p>
          )}
        </Panel>
      )}

      <Panel title="Assessment history">
        <table className="w-full border-collapse">
          <thead>
            <tr>
              {["Version", "Status", "Methodology", "Assessor", "Inherent", "Residual", "Target", "Appetite", "Submitted", "Decided by"].map((h) => (
                <th key={h} scope="col" className="th">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {risk.assessments.map((a) => (
              <tr key={a.id}>
                <td className="td">{a.version}</td>
                <td className="td"><StatusBadge value={a.status} /></td>
                <td className="td whitespace-nowrap">{a.scoringModelVersion.scoringModel.name} v{a.scoringModelVersion.version}</td>
                <td className="td">{a.assessor.name}</td>
                <td className="td"><RatingBadge rating={a.inherentRating} score={a.inherentScore} /></td>
                <td className="td"><RatingBadge rating={a.residualRating} score={a.residualScore} /></td>
                <td className="td">{a.targetRating ? <RatingBadge rating={a.targetRating} score={a.targetScore} /> : "—"}</td>
                <td className="td">{a.status === "DRAFT" ? "—" : <AppetiteBadge status={a.appetiteStatus} />}</td>
                <td className="td whitespace-nowrap">{fmtDate(a.submittedAt)}</td>
                <td className="td">{a.approvedBy?.name ?? a.approvals[0]?.decidedBy?.name ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>
    </div>
  );
}

function ControlsTab({ risk, current }: { risk: RiskDetail; current: RiskDetail["assessments"][number] | null }) {
  if (risk.controls.length === 0) {
    return (
      <Panel>
        <EmptyState title="No controls are linked to this risk">Controls are identified and evaluated during assessment.</EmptyState>
      </Panel>
    );
  }
  const evaluated = new Map(current?.controls.map((c) => [c.controlId, c]) ?? []);
  return (
    <Panel title="Controls relied on" actions={current ? `Effectiveness as asserted in approved assessment v${current.version}` : "No approved assessment"}>
      <table className="w-full border-collapse">
        <thead>
          <tr>
            {["Control", "Type", "Owner", "Design", "Operating", "Supporting evidence"].map((h) => (
              <th key={h} scope="col" className="th">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {risk.controls.map(({ control }) => {
            const e = evaluated.get(control.id);
            return (
              <tr key={control.id}>
                <td className="td"><span className="font-mono text-xs">{control.controlCode}</span> {control.name}</td>
                <td className="td whitespace-nowrap">{label(control.nature)} · {label(control.automation)}</td>
                <td className="td">{control.owner?.name ?? "—"}</td>
                <td className="td">{e ? <StatusBadge value={e.designEffectiveness} /> : <span className="text-muted">Not evaluated</span>}</td>
                <td className="td">{e ? <StatusBadge value={e.operatingEffectiveness} /> : <span className="text-muted">Not evaluated</span>}</td>
                <td className="td">
                  {e?.evidence && <span className="font-mono text-xs">{e.evidence.evidenceNumber}</span>}
                  {e?.evidence && e.evidenceReference && " · "}
                  {e?.evidenceReference}
                  {!e?.evidence && !e?.evidenceReference && <span className="text-muted">None identified</span>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="px-3 py-2 text-xs text-muted">
        Evidence is a library item, a reference, or both. A reference alone does not prove effectiveness; library items show their review and expiry on their own page.
      </p>
    </Panel>
  );
}

function TreatmentTab({ risk, ctx }: { risk: RiskDetail; ctx: RequestContext }) {
  const today = new Date().toISOString().slice(0, 10);
  return (
    <div className="space-y-3">
      <Alert>
        Completing a treatment does not change the risk rating. Completion is reported by the person doing the work, validated by someone else, and
        the residual rating changes only when a new assessment is approved.
      </Alert>
      {risk.treatmentStrategy === "ACCEPT" && (
        <Alert tone="warning">
          The approved strategy is Accept. This risk remains active exposure and continues to count against appetite. A formal acceptance record with an
          authorized approver and expiry date is required; that workflow is not implemented yet.
        </Alert>
      )}
      <Panel title="Treatment plans">
        {risk.treatments.length === 0 ? (
          <EmptyState title="No treatment plans">A treatment plan is created when an assessment with a Mitigate, Avoid, Transfer or Share strategy is approved.</EmptyState>
        ) : (
          <ul>
            {risk.treatments.map((t) => {
              const overdue = (t.status === "PLANNED" || t.status === "IN_PROGRESS") && fmtDate(t.currentDueDate) < today;
              const allowed = allowedTreatmentActions(treatmentFacts(ctx, t, risk));
              return (
                <li key={t.id} className="border-b border-line p-3 last:border-b-0" data-treatment={t.treatmentNumber}>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs text-muted">{t.treatmentNumber}</span>
                    <StatusBadge value={t.status === "COMPLETED_SELF_REPORTED" ? "COMPLETION_REPORTED_AWAITING_VALIDATION" : t.status} />
                    {overdue && <span className="font-semibold text-critical">Overdue</span>}
                    <span className="text-muted">{label(t.strategy)} · owner {t.owner.name}</span>
                  </div>
                  <p className="mt-1">{t.action}</p>
                  <dl className="mt-2 grid gap-x-4 gap-y-1 text-xs md:grid-cols-2">
                    <div>
                      <dt className="inline text-muted">Due: </dt>
                      <dd className="inline">
                        {fmtDate(t.currentDueDate)}
                        {t.dueDateChanges.length > 0 && (
                          <span className="ml-1 font-medium text-moderate">
                            changed {t.dueDateChanges.length} {t.dueDateChanges.length === 1 ? "time" : "times"}; originally {fmtDate(t.originalDueDate)}
                          </span>
                        )}
                      </dd>
                    </div>
                    {t.startedAt && <div><dt className="inline text-muted">Started: </dt><dd className="inline">{fmtDate(t.startedAt)}</dd></div>}
                    {t.completedAt && (
                      <div className="md:col-span-2">
                        <dt className="inline text-muted">Completion reported by {t.completedBy?.name} on {fmtDate(t.completedAt)}: </dt>
                        <dd className="inline">{t.completionSummary} <span className="text-muted">Evidence: {t.completionEvidence}</span></dd>
                      </div>
                    )}
                    {t.validatedAt && <div><dt className="inline text-muted">Validated by: </dt><dd className="inline">{t.validatedBy?.name} on {fmtDate(t.validatedAt)}</dd></div>}
                    {t.cancellationReason && <div className="md:col-span-2"><dt className="inline text-muted">Cancelled: </dt><dd className="inline">{t.cancellationReason}</dd></div>}
                    {t.dueDateChanges.map((c) => (
                      <div key={c.id} className="md:col-span-2">
                        <dt className="inline text-muted">Due date moved {fmtDate(c.previousDueDate)} → {fmtDate(c.newDueDate)} by {c.changedBy.name} on {fmtDate(c.changedAt)}: </dt>
                        <dd className="inline">{c.reason}</dd>
                      </div>
                    ))}
                  </dl>
                  {allowed.length > 0 && (
                    <div className="mt-2">
                      <TreatmentActions treatmentId={t.id} treatmentNumber={t.treatmentNumber} riskNumber={risk.riskNumber} rowVersion={t.rowVersion} allowed={allowed} />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
    </div>
  );
}

function ApprovalsTab({ risk }: { risk: RiskDetail }) {
  const approvals = risk.assessments.flatMap((a) => a.approvals.map((p) => ({ ...p, version: a.version })));
  return (
    <Panel title="Approval decisions">
      {approvals.length === 0 ? (
        <EmptyState title="No approvals have been requested" />
      ) : (
        <table className="w-full border-collapse">
          <thead>
            <tr>
              {["Subject", "Requested by", "Requested", "Status", "Decided by", "Decided", "Decision rationale"].map((h) => (
                <th key={h} scope="col" className="th">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {approvals.map((p) => (
              <tr key={p.id}>
                <td className="td whitespace-nowrap">Assessment v{p.version}</td>
                <td className="td">{p.requestedBy.name}</td>
                <td className="td whitespace-nowrap">{fmtDateTime(p.requestedAt)}</td>
                <td className="td">
                  <StatusBadge value={p.status} />
                  {p.status === "PENDING" && <Link className="link ml-2" href="/approvals">Open approvals</Link>}
                </td>
                <td className="td">{p.decidedBy?.name ?? "—"}</td>
                <td className="td whitespace-nowrap">{fmtDateTime(p.decidedAt)}</td>
                <td className="td">{p.decisionRationale ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}

async function ExceptionsTab({ risk, ctx }: { risk: RiskDetail; ctx: RequestContext }) {
  if (!hasPermission(ctx, "exception.view")) return <Alert tone="info">Your role does not include viewing exceptions.</Alert>;
  const { rows, hidden } = await listExceptionsForRisk(ctx, risk.id);
  return (
    <RelatedRecordsPanel
      title="Linked exceptions"
      actions={
        hasPermission(ctx, "exception.create") && risk.lifecycleStatus !== "CLOSED" ? (
          <Link className="link" href={`/exceptions/new?risk=${risk.riskNumber}`}>Request exception</Link>
        ) : undefined
      }
      note={<>Exceptions authorize a deviation from policy for a limited period. They do not change this risk&apos;s approved rating; an accepted exception still counts against appetite.</>}
      count={rows.length}
      hidden={hidden}
      noun="exception"
      empty="No exceptions are linked to this risk"
      hiddenTestId="hidden-exceptions"
    >
      <table className="w-full border-collapse">
        <thead>
          <tr>{["Exception", "Title", "Relationship", "Residual", "Status", "Authorization", "Expires", "Reassessment"].map((h) => <th key={h} scope="col" className="th">{h}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map(({ exception: e, relationship, reassessmentRequired, reassessmentReason }) => (
            <tr key={e.id}>
              <td className="td font-mono text-xs"><Link className="link" href={`/exceptions/${e.exceptionNumber}`}>{e.exceptionNumber}</Link></td>
              <td className="td">{e.title}</td>
              <td className="td">{label(relationship)}</td>
              <td className="td"><RatingBadge rating={e.assessment?.residualRating} score={e.assessment?.residualScore} /></td>
              <td className="td"><ExceptionStatusBadge status={e.effectiveStatus} /></td>
              <td className="td"><ValidityBadge valid={e.valid} /></td>
              <td className="td whitespace-nowrap">{fmtDate(e.currentExpirationDate ?? e.requestedExpirationDate)}</td>
              <td className="td text-xs">{reassessmentRequired ? reassessmentReason : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </RelatedRecordsPanel>
  );
}

async function InventoryTab({ risk, ctx }: { risk: RiskDetail; ctx: RequestContext }) {
  const showInventory = isModuleEnabled("inventory") && hasPermission(ctx, "inventory.view");
  const showVendors = isModuleEnabled("vendor") && hasPermission(ctx, "vendor.view");
  if (!showInventory && !showVendors) return <Alert tone="info">Your role does not include viewing linked inventory or vendors.</Alert>;
  const [{ assets, processes, canEdit }, choices, vendors, vendorChoices] = await Promise.all([
    showInventory ? listRiskInventory(ctx, risk.id) : Promise.resolve({ assets: { rows: [], hidden: 0 }, processes: { rows: [], hidden: 0 }, canEdit: false }),
    showInventory ? listRiskLinkChoices(ctx, risk.id) : Promise.resolve({ assets: [], processes: [] }),
    showVendors ? listVendorsForRisk(ctx, risk.id) : Promise.resolve({ rows: [], hidden: 0 }),
    showVendors && canOnRisk(ctx, "risk.edit", risk) ? listVendorLinkChoices(ctx, risk.id) : Promise.resolve([]),
  ]);
  const vendorTarget = { kind: "risk-vendor", riskId: risk.id } as const;
  const assetTarget = { kind: "risk-asset", riskId: risk.id } as const;
  const processTarget = { kind: "risk-process", riskId: risk.id } as const;
  const canEditVendors = canOnRisk(ctx, "risk.edit", risk) && showVendors;
  return (
    <div className="space-y-3">
      {showInventory && (
        <RelatedRecordsPanel
          title="Affected assets"
          note={<>The free-text &ldquo;affected asset or process&rdquo; in the risk statement is kept as written; these links name the inventory records it refers to.</>}
          count={assets.rows.length}
          hidden={assets.hidden}
          noun="asset"
          empty="No inventory assets are linked to this risk"
          hiddenTestId="hidden-assets"
          footer={canEdit ? <LinkPicker target={assetTarget} label="Link an asset" choices={choices.assets.map((a) => ({ id: a.id, label: `${a.assetNumber} · ${a.name}` }))} empty="There are no other active assets you can see to link." /> : undefined}
        >
          <table className="w-full border-collapse">
            <thead>
              <tr>{["Asset", "Name", "Kind", "Data classification", "Status", ...(canEdit ? [""] : [])].map((h, i) => <th key={`${h}-${i}`} scope="col" className="th">{h}</th>)}</tr>
            </thead>
            <tbody>
              {assets.rows.map((a) => (
                <tr key={a.id}>
                  <td className="td font-mono text-xs">
                    <Link className="link" href={`/inventory/assets/${a.assetNumber}`}>{a.assetNumber}</Link>
                  </td>
                  <td className="td">{a.name} {a.crownJewel && <CrownJewelBadge />}</td>
                  <td className="td">{label(a.kind)}</td>
                  <td className="td">{a.dataClassification ? label(a.dataClassification) : <span className="text-muted">Not recorded</span>}</td>
                  <td className="td"><StatusBadge value={a.status} /></td>
                  {canEdit && <td className="td"><UnlinkButton target={assetTarget} targetId={a.id} name={a.assetNumber} /></td>}
                </tr>
              ))}
            </tbody>
          </table>
        </RelatedRecordsPanel>
      )}
      {showInventory && (
        <RelatedRecordsPanel
          title="Affected business processes"
          count={processes.rows.length}
          hidden={processes.hidden}
          noun="business process"
          empty="No business processes are linked to this risk"
          footer={canEdit ? <LinkPicker target={processTarget} label="Link a business process" choices={choices.processes.map((p) => ({ id: p.id, label: `${p.processNumber} · ${p.name}` }))} empty="There are no other active business processes you can see to link." /> : undefined}
        >
          <table className="w-full border-collapse">
            <thead>
              <tr>{["Process", "Name", "Criticality", "Status", ...(canEdit ? [""] : [])].map((h, i) => <th key={`${h}-${i}`} scope="col" className="th">{h}</th>)}</tr>
            </thead>
            <tbody>
              {processes.rows.map((p) => (
                <tr key={p.id}>
                  <td className="td font-mono text-xs">
                    <Link className="link" href={`/inventory/processes/${p.processNumber}`}>{p.processNumber}</Link>
                  </td>
                  <td className="td">{p.name} {p.crownJewel && <CrownJewelBadge />}</td>
                  <td className="td">{p.criticality ? label(p.criticality) : <span className="text-muted">Not recorded</span>}</td>
                  <td className="td"><StatusBadge value={p.status} /></td>
                  {canEdit && <td className="td"><UnlinkButton target={processTarget} targetId={p.id} name={p.processNumber} /></td>}
                </tr>
              ))}
            </tbody>
          </table>
        </RelatedRecordsPanel>
      )}
      {showVendors && (
        <RelatedRecordsPanel
          title="Linked vendors"
          count={vendors.rows.length}
          hidden={vendors.hidden}
          noun="vendor"
          empty="No vendors are linked to this risk"
          hiddenTestId="hidden-vendors"
          footer={canEditVendors ? <LinkPicker target={vendorTarget} label="Link a vendor" choices={vendorChoices.map((v) => ({ id: v.id, label: `${v.vendorNumber} · ${v.legalName}` }))} empty="There are no other active vendors you can see to link." /> : undefined}
        >
          <table className="w-full border-collapse">
            <thead>
              <tr>{["Vendor", "Legal name", "Category", "Status", ...(canEditVendors ? [""] : [])].map((h, i) => <th key={`${h}-${i}`} scope="col" className="th">{h}</th>)}</tr>
            </thead>
            <tbody>
              {vendors.rows.map((v) => (
                <tr key={v.id}>
                  <td className="td font-mono text-xs">
                    <Link className="link" href={`/vendors/inventory/${v.vendorNumber}`}>{v.vendorNumber}</Link>
                  </td>
                  <td className="td">{v.legalName}</td>
                  <td className="td">{vendorCategoryLabel(v.category)}</td>
                  <td className="td"><StatusBadge value={v.lifecycleStatus} /></td>
                  {canEditVendors && <td className="td"><UnlinkButton target={vendorTarget} targetId={v.id} name={v.vendorNumber} /></td>}
                </tr>
              ))}
            </tbody>
          </table>
        </RelatedRecordsPanel>
      )}
    </div>
  );
}

async function ActivityTab({ riskId }: { riskId: string }) {
  const ctx = await getContext();
  const record = { type: "RISK", id: riskId } as const;
  return <ActivityPanel record={record} timeline={await listRecordTimeline(ctx, record)} title="Activity history" showRecord />;
}
