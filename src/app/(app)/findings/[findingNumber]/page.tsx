import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { RemediationPanel } from "@/app/(app)/remediation/_components/RemediationPanel";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { FindingLinkForm, FindingStatusForm, FindingUnlinkButton } from "@/components/FindingForms";
import { EventsPanel } from "@/components/record/EventsPanel";
import { RecordHeader, RecordTabs, SummaryItem as Summary } from "@/components/record/RecordHeader";
import { Alert, Badge, EmptyState, ExceptionStatusBadge, Field, Panel, Prose, StatusBadge } from "@/components/ui";
import { FINDING_SOURCE_LABEL } from "@/lib/findings";
import { fmtDate, fmtDateTime, label, RATING_CLASS } from "@/lib/format";
import { currentTab } from "@/lib/record-tabs";
import { getContext } from "@/server/auth/session";
import { AppError } from "@/server/errors";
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

  return (
    <>
      <Breadcrumbs items={[{ label: "Findings", href: "/findings" }, { label: f.findingNumber }]} />
      <RecordHeader
        identifier={f.findingNumber}
        testId="finding-header"
        badges={
          <>
            <Badge className={RATING_CLASS[f.severity]}>{label(f.severity)} severity</Badge>
            <StatusBadge value={f.status} />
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

      {tab === "overview" && <OverviewTab detail={detail} />}
      {tab === "relationships" && <RelationshipsTab detail={detail} />}
      {tab === "remediation" && (
        <RemediationPanel
          title="Remediation actions"
          rows={actions}
          parent={{ findingId: f.id }}
          people={detail.can.addRemediation ? (await getFindingFormOptions(ctx)).people : []}
          canAdd={detail.can.addRemediation}
          emptyText={f.status === "CLOSED" ? "The finding is closed." : "Add the actions that will remediate this finding."}
        />
      )}
      {tab === "history" && <EventsPanel events={await listFindingActivity(ctx, f.id)} />}
    </>
  );
}

function OverviewTab({ detail }: { detail: FindingDetail }) {
  const { finding: f } = detail;
  return (
    <div className="space-y-3">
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
