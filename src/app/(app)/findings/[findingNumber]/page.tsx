import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { RemediationPanel } from "@/app/(app)/remediation/_components/RemediationPanel";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { DeficiencyClassificationForm } from "@/components/ControlTestForms";
import { FindingLinkForm, FindingStatusForm, FindingTriagePanel, FindingUnlinkButton } from "@/components/FindingForms";
import { EventsPanel } from "@/components/record/EventsPanel";
import { RecordHeader, RecordTabs, SummaryItem as Summary } from "@/components/record/RecordHeader";
import { Alert, Badge, EmptyState, ExceptionStatusBadge, Field, Panel, Prose, StatusBadge } from "@/components/ui";
import { CLASSIFICATION_LABEL } from "@/lib/controltests";
import { FINDING_SOURCE_LABEL, FINDING_STATUS_LABEL } from "@/lib/findings";
import { fmtDate, fmtDateTime, label, RATING_CLASS } from "@/lib/format";
import { currentTab } from "@/lib/record-tabs";
import { getContext } from "@/server/auth/session";
import { AppError } from "@/server/errors";
import { getDeficiencyPanel, type DeficiencyPanel as DeficiencyPanelData } from "@/server/domains/finding/deficiency";
import { readCitation } from "@/server/domains/finding/evaluate";
import { untriagedBlocker } from "@/server/domains/finding/rules";
import { getFindingDetail, getFindingFormOptions, listFindingActivity, type FindingDetail } from "@/server/domains/finding/service";
import { listRemediationFor } from "@/server/domains/remediation/service";
import { FINDING_TABS } from "../tabs";

type Props = { params: Promise<{ findingNumber: string }>; searchParams: Promise<{ tab?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: (await params).findingNumber };
}

const NotRecorded = () => <span className="text-muted">Not recorded</span>;

export default async function FindingDetailPage({ params, searchParams }: Props) {
  const { findingNumber } = await params;
  const { tab: tabParam } = await searchParams;
  const ctx = await getContext();
  let detail: FindingDetail;
  try {
    detail = await getFindingDetail(ctx, findingNumber);
  } catch (e) {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
  const { finding: f } = detail;
  const tab = currentTab(FINDING_TABS, tabParam);
  const actions = await listRemediationFor(ctx, { findingId: f.id });
  const unfinished = actions.filter((a) => a.status !== "VALIDATED" && a.status !== "CANCELLED").length;
  const risks = detail.links.rows.filter((l) => l.risk);
  const deficiency = f.kind === "DEFICIENCY" ? await getDeficiencyPanel(ctx, f) : null;
  const triagePeople = detail.can.triage && !detail.can.triageBlocker ? (await getFindingFormOptions(ctx)).people.map((p) => ({ id: p.id, name: p.title ? `${p.name} — ${p.title}` : p.name })) : [];

  return (
    <>
      <Breadcrumbs items={[{ label: "Findings", href: "/findings" }, { label: f.findingNumber }]} />
      <RecordHeader
        identifier={f.findingNumber}
        testId="finding-header"
        badges={
          <>
            <Badge className={RATING_CLASS[f.severity]}>{label(f.severity)} severity</Badge>
            <Badge className="border-line bg-surface-2 text-fg">{FINDING_STATUS_LABEL[f.status] ?? label(f.status)}</Badge>
            {f.kind === "DEFICIENCY" && <Badge className="border-line bg-surface-2 text-fg">Control deficiency</Badge>}
          </>
        }
        title={f.title}
        summary={
          <>
            <Summary name="Source">{FINDING_SOURCE_LABEL[f.source] ?? label(f.source)}</Summary>
            <Summary name="Owner">{f.owner?.name ?? <span className="font-medium text-moderate">No owner</span>}</Summary>
            <Summary name="Identified">{fmtDate(f.identifiedOn)}</Summary>
            <Summary name="Target date">{f.targetDate ? fmtDate(f.targetDate) : <span className="text-muted">Not set</span>}</Summary>
            <Summary name="Remediation">{actions.length === 0 ? "No actions" : `${unfinished} of ${actions.length} unfinished`}</Summary>
            <Summary name="Linked risks">{risks.length + (detail.links.hidden > 0 ? ` (+${detail.links.hidden} hidden links)` : "")}</Summary>
          </>
        }
        actions={
          <div className="flex flex-wrap items-start gap-2">
            {detail.can.manage && f.status !== "CLOSED" && (
              <Link className="btn" href={`/findings/${f.findingNumber}/edit`}>
                Edit finding
              </Link>
            )}
            {detail.can.proposeRisk && (
              <Link className="btn" href={`/risks/new?fromFinding=${f.findingNumber}`}>
                Propose a risk
              </Link>
            )}
            {detail.can.manage && <FindingStatusForm findingId={f.id} rowVersion={f.rowVersion} mode={f.status === "CLOSED" ? "reopen" : "close"} />}
          </div>
        }
      />
      <RecordTabs label="Finding sections" tabs={FINDING_TABS} current={tab} basePath={`/findings/${f.findingNumber}`} />

      {tab === "overview" && (
        <>
          {f.assessmentId && <GeneratedPanel detail={detail} people={triagePeople} />}
          {deficiency && <DeficiencyPanel findingId={f.id} panel={deficiency} />}
          <OverviewTab detail={detail} />
        </>
      )}
      {tab === "relationships" && <RelationshipsTab detail={detail} />}
      {tab === "remediation" && (
        <RemediationPanel
          title="Remediation actions"
          rows={actions}
          parent={{ findingId: f.id }}
          people={detail.can.addRemediation ? (await getFindingFormOptions(ctx)).people : []}
          canAdd={detail.can.addRemediation}
          emptyText={untriagedBlocker(f.status) ?? (f.status === "CLOSED" ? "The finding is closed." : "Add the actions that will remediate this finding.")}
        />
      )}
      {tab === "history" && <EventsPanel events={await listFindingActivity(ctx, f.id)} />}
    </>
  );
}

function DeficiencyPanel({ findingId, panel }: { findingId: string; panel: DeficiencyPanelData }) {
  const { detail: d, can } = panel;
  return (
    <Panel title="Control deficiency" className="mb-3" actions={`Found by ${d.test.testNumber}`}>
      <dl>
        <Field name="Control">
          {can.seeControl ? (
            <Link className="link font-mono text-xs" href={`/controls/${d.control.controlCode}?tab=testing`}>
              {d.control.controlCode}
            </Link>
          ) : (
            <span className="font-mono text-xs">{d.control.controlCode}</span>
          )}{" "}
          {d.control.name}
        </Field>
        <Field name="Test">
          <Link className="link font-mono text-xs" href={`/controls/tests/${d.test.testNumber}`}>
            {d.test.testNumber}
          </Link>{" "}
          design {label(d.test.designConclusion).toLowerCase()}, operation {label(d.test.operatingConclusion).toLowerCase()}
        </Field>
        <Field name="Affected requirements">
          {d.affectedRequirements.length === 0
            ? "No approved mapping to an active framework version when the deficiency was found"
            : d.affectedRequirements.map((r) => `${r.framework} ${r.version} ${r.identifier}`).join("; ")}
        </Field>
        <Field name="Compensating controls">{d.compensatingControls.length === 0 ? "None recorded when the deficiency was found" : d.compensatingControls.map((c) => `${c.controlCode} ${c.name}`).join("; ")}</Field>
        <Field name="Retest">{!d.retestRequired ? "Not required" : d.retestTest ? `Passed by ${d.retestTest.testNumber} on ${fmtDate(d.retestSatisfiedAt)}` : "Required: the deficiency stays open until a later reviewed test passes"}</Field>
        <Field name="Proposed classification">{d.proposedClassification ? `${CLASSIFICATION_LABEL[d.proposedClassification]}${d.proposedBy ? ` (by ${d.proposedBy.name})` : ""}` : <NotRecorded />}</Field>
        <Field name="Final classification">
          {d.finalClassification ? (
            <>
              {CLASSIFICATION_LABEL[d.finalClassification]} — by {d.finalizedBy?.name}, {fmtDateTime(d.finalizedAt)}: {d.finalRationale}
            </>
          ) : (
            <span className="font-medium text-moderate">Not finalized. Internal audit or the CISO finalizes it.</span>
          )}
        </Field>
      </dl>
      {(can.propose || can.finalize) && (
        <div className="grid gap-3 p-3 md:grid-cols-2">
          {can.propose && <DeficiencyClassificationForm findingId={findingId} rowVersion={d.rowVersion} mode="propose" current={d.proposedClassification} />}
          {can.finalize && <DeficiencyClassificationForm findingId={findingId} rowVersion={d.rowVersion} mode="finalize" current={d.proposedClassification} />}
        </div>
      )}
    </Panel>
  );
}

function GeneratedPanel({ detail, people }: { detail: FindingDetail; people: { id: string; name: string }[] }) {
  const { finding: f, assessment } = detail;
  const c = readCitation(f.generation);
  return (
    <Panel title="Proposed by an assessment's finding rule" className="mb-3" actions={f.ruleStillMatches ? `Rule still matched at submission ${f.lastEvaluatedVersion}` : `Rule no longer matched at submission ${f.lastEvaluatedVersion}`}>
      <dl data-testid="finding-citation">
        <Field name="Assessment">
          {assessment?.visible ? (
            <Link className="link font-mono text-xs" href={`/assessments/${assessment.assessmentNumber}?tab=findings`}>
              {assessment.assessmentNumber}
            </Link>
          ) : (
            <span className="font-mono text-xs">{c?.assessment.assessmentNumber ?? assessment?.assessmentNumber}</span>
          )}{" "}
          {c?.assessment.title}, submission {f.generatedFromVersion}
          {c && ` (${c.submission.trigger === "APPROVAL" ? "evaluated at approval" : "evaluated at submission"})`}
        </Field>
        {c ? (
          <>
            <Field name="Template">
              {c.template.templateNumber} {c.template.name}, version {c.template.version}
            </Field>
            <Field name="Rule">
              <span className="font-mono text-xs">{c.rule.key}</span>: {c.rule.condition}
            </Field>
            <Field name="Question">
              <span className="font-mono text-xs">{c.question.key}</span> {c.question.prompt} <span className="text-muted">({c.question.section})</span>
            </Field>
            <Field name="Answer">{c.question.shown}</Field>
            {c.alsoRead.length > 0 && <Field name="Other answers the rule read">{c.alsoRead.map((x) => `${x.key} ${x.prompt}: ${x.shown}`).join("; ")}</Field>}
            <Field name="Severity proposed">{label(c.rule.severity)}</Field>
          </>
        ) : (
          <Field name="Citation">
            <span className="text-muted">Not readable</span>
          </Field>
        )}
        <Field name="Triage">
          {f.status === "PROPOSED" ? (
            <span className="font-medium text-moderate">Awaiting triage</span>
          ) : (
            <>
              {f.status === "MERGED" ? "Merged" : f.status === "DISMISSED" ? "Dismissed" : "Accepted"} by {f.triagedBy?.name ?? "a former user"}, {fmtDateTime(f.triagedAt)}
              {f.triageReason && `: ${f.triageReason}`}
            </>
          )}
        </Field>
      </dl>
      {f.status === "MERGED" && detail.mergedInto && (
        <div className="p-3">
          <Alert tone="info">
            Merged into{" "}
            {detail.mergedInto.visible ? (
              <Link className="link font-mono text-xs" href={`/findings/${detail.mergedInto.findingNumber}`}>
                {detail.mergedInto.findingNumber}
              </Link>
            ) : (
              "a finding you cannot see"
            )}
            . A merged finding is final; work continues on the finding it was merged into.
          </Alert>
        </div>
      )}
      {f.status === "DISMISSED" && (
        <div className="p-3">
          <Alert tone="info">Dismissed. A dismissed finding is final; the rule&apos;s match stays on record here and in the audit history.</Alert>
        </div>
      )}
      {f.status === "PROPOSED" &&
        (detail.can.triage ? (
          detail.can.triageBlocker ? (
            <div className="p-3">
              <Alert tone="info">{detail.can.triageBlocker}</Alert>
            </div>
          ) : (
            <FindingTriagePanel findingId={f.id} rowVersion={f.rowVersion} severity={f.severity} people={people} />
          )
        ) : (
          <p className="p-3 text-sm text-muted">
            The CISO, the cyber risk manager or the compliance manager triages it: accepts it as a finding, merges it into an existing one, or dismisses it with a reason. Until then it cannot be edited, linked or remediated, and no risk can be proposed from it.
          </p>
        ))}
    </Panel>
  );
}

function OverviewTab({ detail }: { detail: FindingDetail }) {
  const { finding: f } = detail;
  return (
    <div className="space-y-3">
      {detail.mergedFrom.rows.length + detail.mergedFrom.hidden > 0 && (
        <Panel title="Merged into this finding" actions={detail.mergedFrom.hidden > 0 ? `${detail.mergedFrom.hidden} more you cannot see` : undefined}>
          <ul className="p-3 text-sm">
            {detail.mergedFrom.rows.map((m) => (
              <li key={m.id}>
                <Link className="link font-mono text-xs" href={`/findings/${m.findingNumber}`}>
                  {m.findingNumber}
                </Link>{" "}
                {m.title} (rule {m.assessmentRuleKey}, {fmtDate(m.triagedAt)})
              </li>
            ))}
          </ul>
        </Panel>
      )}
      {f.status === "CLOSED" && (
        <Alert tone="info">
          Closed {fmtDateTime(f.closedAt)} by {f.closedBy?.name ?? "a former user"}: {f.closureReason}. Closing a finding does not close, accept or rescore any linked risk.
        </Alert>
      )}
      <Panel title="Finding">
        <dl>
          <Field name="Title">{f.title}</Field>
          <Field name="Description"><Prose>{f.description}</Prose></Field>
          <Field name="Severity">{label(f.severity)}</Field>
          <Field name="Kind">{f.kind === "DEFICIENCY" ? "Control deficiency" : "Finding"}</Field>
          <Field name="Source">{FINDING_SOURCE_LABEL[f.source] ?? label(f.source)}</Field>
          <Field name="Source reference">{f.sourceReference ?? <NotRecorded />}</Field>
          <Field name="Evidence reference">{f.evidenceReference ?? <NotRecorded />}</Field>
          <Field name="Date identified">{fmtDate(f.identifiedOn)}</Field>
          <Field name="Target remediation date">{f.targetDate ? fmtDate(f.targetDate) : <NotRecorded />}</Field>
        </dl>
      </Panel>
      <Panel title="Analysis">
        <dl>
          <Field name="Root cause">{f.rootCause ? <Prose>{f.rootCause}</Prose> : <NotRecorded />}</Field>
          <Field name="Business impact">{f.businessImpact ? <Prose>{f.businessImpact}</Prose> : <NotRecorded />}</Field>
          <Field name="Recommended remediation">{f.recommendation ? <Prose>{f.recommendation}</Prose> : <NotRecorded />}</Field>
        </dl>
      </Panel>
      <Panel title="Ownership and scope">
        <dl>
          <Field name="Owner">{f.owner ? `${f.owner.name}${f.owner.title ? `, ${f.owner.title}` : ""}` : <span className="font-medium text-moderate">No owner</span>}</Field>
          <Field name="Recorded by">{f.createdBy.name}</Field>
          <Field name="Classification">{label(f.classification)}</Field>
          <Field name="Business unit">{f.businessUnit?.name ?? "Organization-wide"}</Field>
          <Field name="Legal entity">{f.legalEntity?.name ?? <NotRecorded />}</Field>
          <Field name="Region">{f.region?.name ?? <NotRecorded />}</Field>
        </dl>
      </Panel>
    </div>
  );
}

function RelationshipsTab({ detail }: { detail: FindingDetail }) {
  const { finding: f, links } = detail;
  return (
    <div className="space-y-3">
      <Panel title="Linked records" actions={links.hidden > 0 ? `${links.hidden} more linked record${links.hidden === 1 ? "" : "s"} you cannot see` : undefined}>
        {links.rows.length === 0 ? (
          <EmptyState title="No linked records">Link the affected assets, the related controls, a risk or an exception.</EmptyState>
        ) : (
          <table className="w-full border-collapse">
            <thead>
              <tr>
                {["Type", "Record", "Status", "Relationship", "Linked", ""].map((h) => (
                  <th key={h} scope="col" className="th">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {links.rows.map((l) => {
                const [href, id, name, status] = l.risk
                  ? [`/risks/${l.risk.riskNumber}`, l.risk.riskNumber, l.risk.title, <StatusBadge key="s" value={l.risk.lifecycleStatus} />]
                  : l.control
                    ? [`/controls/${l.control.controlCode}`, l.control.controlCode, l.control.name, <StatusBadge key="s" value={l.control.implementationStatus} />]
                    : l.exception
                      ? [`/exceptions/${l.exception.exceptionNumber}`, l.exception.exceptionNumber, l.exception.title, <ExceptionStatusBadge key="s" status={l.exception.status} />]
                      : l.asset
                        ? [`/inventory/assets/${l.asset.assetNumber}`, l.asset.assetNumber, l.asset.name, <StatusBadge key="s" value={l.asset.status} />]
                        : ["#", "", "", null];
                return (
                  <tr key={l.id}>
                    <td className="td">{label(l.targetType)}</td>
                    <td className="td">
                      <Link className="link font-mono text-xs" href={href}>
                        {id}
                      </Link>{" "}
                      {name}
                    </td>
                    <td className="td">{status}</td>
                    <td className="td">{l.relation === "PROPOSED_RISK" ? "Risk proposed from this finding" : (l.rationale ?? "Related")}</td>
                    <td className="td whitespace-nowrap text-xs text-muted">
                      {fmtDate(l.createdAt)} by {l.createdBy.name}
                    </td>
                    <td className="td">{detail.can.manage && l.relation !== "PROPOSED_RISK" && <FindingUnlinkButton findingId={f.id} linkId={l.id} name={id} />}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {detail.can.manage && f.status !== "CLOSED" && <FindingLinkForm findingId={f.id} />}
      </Panel>
      {detail.can.proposeRisk && (
        <Panel title="Propose a risk">
          <p className="p-3">
            If this finding describes a risk the register does not hold yet, propose one. The form opens prefilled from the finding for you to review and complete. The risk is created as a Draft, unassessed, and linked back to this finding.{" "}
            <Link className="link" href={`/risks/new?fromFinding=${f.findingNumber}`}>
              Propose a risk from {f.findingNumber}
            </Link>
          </p>
        </Panel>
      )}
    </div>
  );
}
