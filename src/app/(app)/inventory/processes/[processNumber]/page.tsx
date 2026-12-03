import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { LinkPicker, RetireForm, UnlinkButton } from "@/components/InventoryActions";
import { ActivityPanel } from "@/components/record/ActivityPanel";
import { RecordHeader, RecordTabs, SummaryItem as Summary } from "@/components/record/RecordHeader";
import { RelatedRecordsPanel } from "@/components/record/RelatedRecordsPanel";
import { Alert, AppetiteBadge, CrownJewelBadge, Field, Panel, Prose, RatingBadge, StatusBadge } from "@/components/ui";
import { fmtDate, fmtDateTime, fmtMinutes, label } from "@/lib/format";
import { currentTab } from "@/lib/record-tabs";
import { getContext } from "@/server/auth/session";
import { canOnProcess, type RequestContext } from "@/server/authz/authorize";
import { AppError } from "@/server/errors";
import { editBlocker, provenanceSummary } from "@/server/domains/inventory/rules";
import { getProcessByNumber, listAssetChoices, listAssetsForProcess, listRisksForProcess, type ProcessDetail } from "@/server/domains/inventory/service";
import { listRecordTimeline } from "@/server/platform/comments/service";
import { INVENTORY_TABS } from "../../tabs";

type Props = { params: Promise<{ processNumber: string }>; searchParams: Promise<{ tab?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: (await params).processNumber };
}

export default async function ProcessDetailPage({ params, searchParams }: Props) {
  const { processNumber } = await params;
  const { tab: tabParam } = await searchParams;
  const ctx = await getContext();
  let process: ProcessDetail;
  try {
    process = await getProcessByNumber(ctx, processNumber);
  } catch (e) {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
  const tab = currentTab(INVENTORY_TABS, tabParam);
  const canManage = canOnProcess(ctx, "inventory.manage", process);
  const retired = process.status === "RETIRED";
  const provenance = provenanceSummary(process);

  return (
    <>
      <Breadcrumbs items={[{ label: "Business Processes", href: "/inventory/processes" }, { label: process.processNumber }]} />
      {retired && (
        <div className="mb-2">
          <Alert tone="warning">
            Retired on {fmtDate(process.retiredAt)} by {process.retiredBy?.name ?? "an unknown user"}: {process.retirementReason}. Existing links are kept; new links are refused.
          </Alert>
        </div>
      )}
      <RecordHeader
        identifier={process.processNumber}
        testId="process-header"
        badges={
          <>
            <StatusBadge value={process.status} />
            {process.crownJewel && <CrownJewelBadge />}
            {process.classification !== "INTERNAL" && <StatusBadge value={process.classification} />}
            {process.verificationStatus === "SIMULATED" && <StatusBadge value="DEMO_DATA" />}
          </>
        }
        title={process.name}
        subtitle={process.description ?? undefined}
        summary={
          <>
            <Summary name="Criticality">{process.criticality ? label(process.criticality) : <span className="text-muted">Not recorded</span>}</Summary>
            <Summary name="Owner">{process.owner?.name ?? <span className="font-medium text-moderate">Not assigned</span>}</Summary>
            <Summary name="Stated RTO">{fmtMinutes(process.rtoMinutes)}</Summary>
            <Summary name="Stated RPO">{fmtMinutes(process.rpoMinutes)}</Summary>
            <Summary name="Business unit">{process.businessUnit?.name ?? <span className="text-muted">Not set</span>}</Summary>
            <Summary name="Source">{provenance ?? "Entered in this application"}</Summary>
          </>
        }
        actions={
          canManage ? (
            <div className="flex flex-wrap items-start gap-2">
              {!retired && (
                <Link className="btn" href={`/inventory/processes/${process.processNumber}/edit`}>
                  Edit business process
                </Link>
              )}
              <RetireForm kind="process" id={process.id} rowVersion={process.rowVersion} retired={retired} />
            </div>
          ) : undefined
        }
      />

      <RecordTabs label="Business process sections" tabs={INVENTORY_TABS} current={tab} basePath={`/inventory/processes/${process.processNumber}`} />

      {tab === "overview" && <OverviewTab process={process} />}
      {tab === "relationships" && <RelationshipsTab process={process} ctx={ctx} canLink={canManage && editBlocker("business process", process) === null} />}
      {tab === "history" && <ActivityPanel record={{ type: "BUSINESS_PROCESS", id: process.id }} timeline={await listRecordTimeline(ctx, { type: "BUSINESS_PROCESS", id: process.id })} title="History" />}
    </>
  );
}

function OverviewTab({ process }: { process: ProcessDetail }) {
  return (
    <div className="grid gap-3 xl:grid-cols-2">
      <Panel title="Business process">
        <dl>
          <Field name="Name">{process.name}</Field>
          <Field name="Description"><Prose>{process.description}</Prose></Field>
          <Field name="Criticality">{process.criticality ? label(process.criticality) : <span className="text-muted">Not recorded</span>}</Field>
          <Field name="Stated RTO">{fmtMinutes(process.rtoMinutes)}</Field>
          <Field name="Stated RPO">{fmtMinutes(process.rpoMinutes)}</Field>
          <Field name="Crown jewel">{process.crownJewel ? "Yes" : "No"}</Field>
          <Field name="Data classification">{process.dataClassification ? label(process.dataClassification) : <span className="text-muted">Not recorded</span>}</Field>
          <Field name="Record confidentiality">{label(process.classification)}</Field>
        </dl>
      </Panel>
      <Panel title="Ownership and scope">
        <dl>
          <Field name="Owner">{process.owner ? `${process.owner.name}${process.owner.title ? `, ${process.owner.title}` : ""}` : <span className="text-moderate">Not assigned</span>}</Field>
          <Field name="Business unit">{process.businessUnit?.name ?? "Not set"}</Field>
          <Field name="Legal entity">{process.legalEntity?.name}</Field>
          <Field name="Region">{process.region?.name}</Field>
          <Field name="Source system">{process.sourceSystem ?? "Entered in this application"}</Field>
          <Field name="Verification">{process.verificationStatus ? label(process.verificationStatus) : null}</Field>
          <Field name="Recorded by">{`${process.createdBy.name}, ${fmtDateTime(process.createdAt)}`}</Field>
        </dl>
      </Panel>
      <p className="text-xs text-muted xl:col-span-2">Recovery objectives are what the business has stated. They are not measured or tested here.</p>
    </div>
  );
}

async function RelationshipsTab({ process, ctx, canLink }: { process: ProcessDetail; ctx: RequestContext; canLink: boolean }) {
  const [assets, risks] = await Promise.all([listAssetsForProcess(ctx, process.id), listRisksForProcess(ctx, process.id)]);
  const choices = canLink ? await listAssetChoices(ctx, assets.rows.map((a) => a.id)) : [];
  const target = { kind: "process-asset", processId: process.id } as const;
  return (
    <div className="space-y-3">
      <RelatedRecordsPanel
        title="Assets it depends on"
        count={assets.rows.length}
        hidden={assets.hidden}
        noun="asset"
        empty="No assets are linked to this business process"
        hiddenTestId="hidden-assets"
        footer={canLink ? <LinkPicker target={target} label="Link an asset" choices={choices.map((a) => ({ id: a.id, label: `${a.assetNumber} · ${a.name}` }))} empty="There are no other active assets you can see to link." /> : undefined}
      >
        <table className="w-full border-collapse">
          <thead>
            <tr>{["Asset", "Name", "Kind", "Data classification", "Status", ...(canLink ? [""] : [])].map((h, i) => <th key={`${h}-${i}`} scope="col" className="th">{h}</th>)}</tr>
          </thead>
          <tbody>
            {assets.rows.map((a) => (
              <tr key={a.id}>
                <td className="td font-mono text-xs"><Link className="link" href={`/inventory/assets/${a.assetNumber}`}>{a.assetNumber}</Link></td>
                <td className="td">{a.name} {a.crownJewel && <CrownJewelBadge />}</td>
                <td className="td">{label(a.kind)}</td>
                <td className="td">{a.dataClassification ? label(a.dataClassification) : <span className="text-muted">Not recorded</span>}</td>
                <td className="td"><StatusBadge value={a.status} /></td>
                {canLink && <td className="td"><UnlinkButton target={target} targetId={a.id} name={a.assetNumber} /></td>}
              </tr>
            ))}
          </tbody>
        </table>
      </RelatedRecordsPanel>

      <RelatedRecordsPanel
        title="Related risks"
        note="Links are made from the risk, by someone who can edit it."
        count={risks.rows.length}
        hidden={risks.hidden}
        noun="risk"
        empty="No risks are linked to this business process"
        hiddenTestId="hidden-risks"
      >
        <table className="w-full border-collapse">
          <thead>
            <tr>{["Risk", "Title", "Residual", "Appetite", "Lifecycle"].map((h) => <th key={h} scope="col" className="th">{h}</th>)}</tr>
          </thead>
          <tbody>
            {risks.rows.map((r) => (
              <tr key={r.id}>
                <td className="td font-mono text-xs"><Link className="link" href={`/risks/${r.riskNumber}`}>{r.riskNumber}</Link></td>
                <td className="td">{r.title}</td>
                <td className="td"><RatingBadge rating={r.residualRating} score={r.residualScore} /></td>
                <td className="td"><AppetiteBadge status={r.appetiteStatus} /></td>
                <td className="td"><StatusBadge value={r.lifecycleStatus} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </RelatedRecordsPanel>
    </div>
  );
}
