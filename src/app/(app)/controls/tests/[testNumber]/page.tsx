import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { ReviewTestForm, SubmitTestButton, TestReasonForm } from "@/components/ControlTestForms";
import { EventsPanel } from "@/components/record/EventsPanel";
import { RecordHeader, RecordTabs, SummaryItem as Summary } from "@/components/record/RecordHeader";
import { Alert, Badge, EffectivenessBadge, Field, Panel, Prose, StatusBadge } from "@/components/ui";
import { CLASSIFICATION_LABEL, TEST_STATUS_LABEL } from "@/lib/controltests";
import { fmtDate, fmtDateTime, label } from "@/lib/format";
import { currentTab } from "@/lib/record-tabs";
import { getContext } from "@/server/auth/session";
import { AppError } from "@/server/errors";
import { getControlTestDetail, getTestFormOptions, listControlTestActivity, type ControlTestDetail } from "@/server/domains/controltest/service";
import { CONTROL_TEST_TABS } from "../../tabs";

type Props = { params: Promise<{ testNumber: string }>; searchParams: Promise<{ tab?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: (await params).testNumber };
}

const NotRecorded = () => <span className="text-muted">Not recorded</span>;

export default async function ControlTestDetailPage({ params, searchParams }: Props) {
  const { testNumber } = await params;
  const { tab: tabParam } = await searchParams;
  const ctx = await getContext();
  let detail: ControlTestDetail;
  try {
    detail = await getControlTestDetail(ctx, testNumber);
  } catch (e) {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
  const { test: t } = detail;
  const tab = currentTab(CONTROL_TEST_TABS, tabParam);

  return (
    <>
      <Breadcrumbs items={[{ label: "Control testing", href: "/controls/tests" }, { label: t.testNumber }]} />
      <RecordHeader
        identifier={t.testNumber}
        testId="control-test-header"
        badges={
          <>
            <Badge className="border-line bg-surface-2 text-fg">{TEST_STATUS_LABEL[t.status] ?? t.status}</Badge>
            {t.status === "REVIEWED" && detail.fails && <Badge className="bg-critical-bg text-critical border-critical/40">Deficiency found</Badge>}
          </>
        }
        title={`Test of ${t.control.controlCode} ${t.control.name}`}
        summary={
          <>
            <Summary name="Period">
              {fmtDate(t.periodStart)} to {fmtDate(t.periodEnd)}
            </Summary>
            <Summary name="Design">
              <EffectivenessBadge value={t.designConclusion} />
            </Summary>
            <Summary name="Operation">
              <EffectivenessBadge value={t.operatingConclusion} />
            </Summary>
            <Summary name="Tester">{t.tester.name}</Summary>
            <Summary name="Reviewer">{t.reviewer?.name ?? <span className="text-muted">Not reviewed</span>}</Summary>
          </>
        }
        actions={
          <div className="flex flex-wrap items-start gap-2">
            {detail.can.edit && (
              <Link className="btn" href={`/controls/tests/${t.testNumber}/edit`}>
                Edit draft
              </Link>
            )}
            {(detail.can.submit || detail.can.review) && (
              <Link className="btn btn-primary" href={`/controls/tests/${t.testNumber}?tab=review`}>
                {detail.can.review ? "Review this test" : "Submit for review"}
              </Link>
            )}
          </div>
        }
      />
      <RecordTabs label="Control test sections" tabs={CONTROL_TEST_TABS} current={tab} basePath={`/controls/tests/${t.testNumber}`} />

      {tab === "overview" && <OverviewTab detail={detail} />}
      {tab === "review" && <ReviewTab detail={detail} people={detail.can.review && detail.fails ? (await getTestFormOptions(ctx)).people : []} />}
      {tab === "history" && <EventsPanel events={await listControlTestActivity(ctx, t.id)} />}
    </>
  );
}

function OverviewTab({ detail }: { detail: ControlTestDetail }) {
  const { test: t } = detail;
  return (
    <div className="space-y-3">
      {t.status === "DRAFT" && t.returnReason && <Alert tone="warning">Returned by the reviewer: {t.returnReason}</Alert>}
      {t.status === "CANCELLED" && <Alert tone="info">Cancelled: {t.cancellationReason}</Alert>}
      <Panel title="Control">
        <dl>
          <Field name="Control">
            <Link className="link font-mono text-xs" href={`/controls/${t.control.controlCode}?tab=testing`}>
              {t.control.controlCode}
            </Link>{" "}
            {t.control.name}
          </Field>
          <Field name="Control owner">{t.control.owner?.name ?? <NotRecorded />}</Field>
          <Field name="Control operator">{t.control.operator?.name ?? <NotRecorded />}</Field>
          <Field name="Test plan">{t.plan ? `${label(t.plan.frequency)}${t.plan.isActive ? "" : " (retired)"}` : "Tested outside a plan"}</Field>
        </dl>
      </Panel>
      <Panel title="Procedure and sample">
        <dl>
          <Field name="Period tested">
            {fmtDate(t.periodStart)} to {fmtDate(t.periodEnd)}
          </Field>
          <Field name="Procedure performed">
            <Prose>{t.procedurePerformed}</Prose>
          </Field>
          <Field name="Population">{t.populationDescription ? <Prose>{t.populationDescription}</Prose> : <NotRecorded />}</Field>
          <Field name="Sample size">{t.sampleSize ?? <NotRecorded />}</Field>
          <Field name="Sample selection">{t.sampleSelection ? <Prose>{t.sampleSelection}</Prose> : <NotRecorded />}</Field>
          <Field name="Exceptions found">{t.exceptionsFound ?? <NotRecorded />}</Field>
        </dl>
      </Panel>
      <Panel title="Result" actions="Overall uses the project default roll-up rule">
        <dl>
          <Field name="Expected result">
            <Prose>{t.expectedResult}</Prose>
          </Field>
          <Field name="Actual result">{t.actualResult ? <Prose>{t.actualResult}</Prose> : <NotRecorded />}</Field>
          <Field name="Design conclusion">
            <EffectivenessBadge value={t.designConclusion} />
          </Field>
          <Field name="Operating conclusion">
            <EffectivenessBadge value={t.operatingConclusion} />
          </Field>
          <Field name="Overall (project rule)">
            <EffectivenessBadge value={detail.overall} />
          </Field>
          <Field name="Working papers">{t.evidenceReference ?? <NotRecorded />}</Field>
        </dl>
      </Panel>
      {detail.fails && (
        <Panel title="Deficiency">
          <dl>
            <Field name="Severity">{t.deficiencySeverity ? label(t.deficiencySeverity) : <NotRecorded />}</Field>
            <Field name="Root cause">{t.deficiencyRootCause ? <Prose>{t.deficiencyRootCause}</Prose> : <NotRecorded />}</Field>
            <Field name="Impact">{t.deficiencyImpact ? <Prose>{t.deficiencyImpact}</Prose> : <NotRecorded />}</Field>
            <Field name="Proposed classification">{t.proposedClassification ? CLASSIFICATION_LABEL[t.proposedClassification] : <NotRecorded />}</Field>
          </dl>
        </Panel>
      )}
    </div>
  );
}

function ReviewTab({ detail, people }: { detail: ControlTestDetail; people: { id: string; name: string; title: string | null }[] }) {
  const { test: t, result } = detail;
  return (
    <div className="space-y-3">
      {t.status === "DRAFT" && (
        <Panel title="Submit for review">
          <div className="space-y-2 p-3">
            {detail.issues.length > 0 ? (
              <Alert tone="warning">
                Before submitting: {detail.issues.map((i) => i.message).join(" ")}
              </Alert>
            ) : (
              <p>The test is complete. Submit it for an independent reviewer to conclude.</p>
            )}
            {detail.can.submit && <SubmitTestButton testId={t.id} rowVersion={t.rowVersion} />}
            {!detail.can.submit && <p className="text-muted">Only the tester who recorded the test submits it.</p>}
            {detail.can.cancel && <TestReasonForm testId={t.id} rowVersion={t.rowVersion} mode="cancel" />}
          </div>
        </Panel>
      )}
      {t.status === "PENDING_REVIEW" && (
        <Panel title="Independent review" actions={`Submitted ${fmtDateTime(t.submittedAt)}`}>
          {detail.can.review ? (
            <>
              <ReviewTestForm testId={t.id} rowVersion={t.rowVersion} fails={detail.fails} people={people.map((p) => ({ id: p.id, name: p.title ? `${p.name} — ${p.title}` : p.name }))} defaultOwnerId={t.control.ownerId ?? ""} />
              <div className="px-3 pb-3">
                <TestReasonForm testId={t.id} rowVersion={t.rowVersion} mode="return" />
              </div>
            </>
          ) : (
            <p className="p-3 text-muted">{detail.reviewBlocker ?? "Awaiting an independent reviewer."}</p>
          )}
        </Panel>
      )}
      {t.status === "REVIEWED" && (
        <Panel title="Review" actions={`Reviewed ${fmtDateTime(t.reviewedAt)}`}>
          <dl>
            <Field name="Reviewer">{t.reviewer?.name}</Field>
            <Field name="Review notes">
              <Prose>{t.reviewNotes ?? ""}</Prose>
            </Field>
            <Field name="Recorded result">
              {result ? (
                <span className="flex flex-wrap gap-2">
                  Design <EffectivenessBadge value={result.designResult} /> Operation <EffectivenessBadge value={result.operatingResult} /> Overall <EffectivenessBadge value={result.overallResult} />
                  <span className="text-xs text-muted">({result.ruleVersion})</span>
                </span>
              ) : (
                <NotRecorded />
              )}
            </Field>
            {detail.fails && (
              <>
                <Field name="Control deficiency">
                  {result?.deficiencyFinding ? (
                    <>
                      <Link className="link font-mono text-xs" href={`/findings/${result.deficiencyFinding.findingNumber}`}>
                        {result.deficiencyFinding.findingNumber}
                      </Link>{" "}
                      <StatusBadge value={result.deficiencyFinding.status} />
                      <span className="ml-2">
                        {result.deficiencyFinding.remediation.map((a) => (
                          <Link key={a.actionNumber} className="link mr-2 font-mono text-xs" href={`/remediation/${a.actionNumber}`}>
                            {a.actionNumber}
                          </Link>
                        ))}
                      </span>
                    </>
                  ) : result?.deficiencyHidden ? (
                    <span className="text-muted">Recorded; you cannot see it.</span>
                  ) : (
                    <NotRecorded />
                  )}
                </Field>
                <Field name="Exceptions flagged">{detail.exceptionsFlagged === 0 ? "None rely on this control as a required compensating control" : `${detail.exceptionsFlagged} open exception${detail.exceptionsFlagged === 1 ? "" : "s"}, with their linked risks flagged for reassessment`}</Field>
              </>
            )}
          </dl>
        </Panel>
      )}
      {t.status === "CANCELLED" && <Alert tone="info">This test was cancelled and will not be reviewed.</Alert>}
    </div>
  );
}
