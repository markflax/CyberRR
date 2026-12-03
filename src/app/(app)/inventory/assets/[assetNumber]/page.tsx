import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { RetireForm } from "@/components/InventoryActions";
import { ActivityPanel } from "@/components/record/ActivityPanel";
import { RecordHeader, RecordTabs, SummaryItem as Summary } from "@/components/record/RecordHeader";
import { RelatedRecordsPanel } from "@/components/record/RelatedRecordsPanel";
import { Alert, AppetiteBadge, CrownJewelBadge, ExceptionStatusBadge, Field, Panel, Prose, RatingBadge, StatusBadge, ValidityBadge } from "@/components/ui";
import { fmtDate, fmtDateTime, label } from "@/lib/format";
import { currentTab } from "@/lib/record-tabs";
import { getContext } from "@/server/auth/session";
import { can, canOnAsset, type RequestContext } from "@/server/authz/authorize";
import { AppError } from "@/server/errors";
import { listExceptionsForAsset } from "@/server/domains/exception/service";
import { provenanceSummary } from "@/server/domains/inventory/rules";
import { getAssetByNumber, listProcessesForAsset, listRisksForAsset, type AssetDetail } from "@/server/domains/inventory/service";
import { listRecordTimeline } from "@/server/platform/comments/service";
import { INVENTORY_TABS } from "../../tabs";

type Props = { params: Promise<{ assetNumber: string }>; searchParams: Promise<{ tab?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: (await params).assetNumber };
}

export default async function AssetDetailPage({ params, searchParams }: Props) {
  const { assetNumber } = await params;
  const { tab: tabParam } = await searchParams;
  const ctx = await getContext();
  let asset: AssetDetail;
  try {
    asset = await getAssetByNumber(ctx, assetNumber);
  } catch (e) {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
  const tab = currentTab(INVENTORY_TABS, tabParam);
  const canManage = canOnAsset(ctx, "inventory.manage", asset);
  const retired = asset.status === "RETIRED";
  const provenance = provenanceSummary(asset);

  return (
    <>
      <Breadcrumbs items={[{ label: "Asset Inventory", href: "/inventory/assets" }, { label: asset.assetNumber }]} />
      {retired && (
        <div className="mb-2">
          <Alert tone="warning">
            Retired on {fmtDate(asset.retiredAt)} by {asset.retiredBy?.name ?? "an unknown user"}: {asset.retirementReason}. Existing links are kept; new links are refused.
          </Alert>
        </div>
      )}
      <RecordHeader
        identifier={asset.assetNumber}
        testId="asset-header"
        badges={
          <>
            <StatusBadge value={asset.status} />
            {asset.crownJewel && <CrownJewelBadge />}
            {asset.classification !== "INTERNAL" && <StatusBadge value={asset.classification} />}
            {asset.verificationStatus === "SIMULATED" && <StatusBadge value="DEMO_DATA" />}
          </>
        }
        title={asset.name}
        subtitle={asset.description ?? undefined}
        summary={
          <>
            <Summary name="Kind">{label(asset.kind)}</Summary>
            <Summary name="Business owner">{asset.businessOwner?.name ?? <span className="font-medium text-moderate">Not assigned</span>}</Summary>
            <Summary name="Technical owner">{asset.technicalOwner?.name ?? <span className="text-muted">Not assigned</span>}</Summary>
            <Summary name="Data classification">{asset.dataClassification ? label(asset.dataClassification) : <span className="text-muted">Not recorded</span>}</Summary>
            <Summary name="Business unit">{asset.businessUnit?.name ?? <span className="text-muted">Not set</span>}</Summary>
            <Summary name="Source">{provenance ?? "Entered in this application"}</Summary>
          </>
        }
        actions={
          canManage ? (
            <div className="flex flex-wrap items-start gap-2">
              {!retired && (
                <Link className="btn" href={`/inventory/assets/${asset.assetNumber}/edit`}>
                  Edit asset
                </Link>
              )}
              <RetireForm kind="asset" id={asset.id} rowVersion={asset.rowVersion} retired={retired} />
            </div>
          ) : undefined
        }
      />

      <RecordTabs label="Asset sections" tabs={INVENTORY_TABS} current={tab} basePath={`/inventory/assets/${asset.assetNumber}`} />

      {tab === "overview" && <OverviewTab asset={asset} />}
      {tab === "relationships" && <RelationshipsTab asset={asset} ctx={ctx} />}
      {tab === "history" && <ActivityPanel record={{ type: "ASSET", id: asset.id }} timeline={await listRecordTimeline(ctx, { type: "ASSET", id: asset.id })} title="History" />}
    </>
  );
}

function OverviewTab({ asset }: { asset: AssetDetail }) {
  return (
    <div className="grid gap-3 xl:grid-cols-2">
      <Panel title="Asset">
        <dl>
          <Field name="Name">{asset.name}</Field>
          <Field name="Kind">{label(asset.kind)}</Field>
          <Field name="Description"><Prose>{asset.description}</Prose></Field>
          <Field name="Crown jewel">{asset.crownJewel ? "Yes" : "No"}</Field>
          <Field name="Data classification">{asset.dataClassification ? label(asset.dataClassification) : <span className="text-muted">Not recorded</span>}</Field>
          <Field name="Record confidentiality">{label(asset.classification)}</Field>
        </dl>
      </Panel>
      <Panel title="Ownership and scope">
        <dl>
          <Field name="Business owner">{asset.businessOwner ? `${asset.businessOwner.name}${asset.businessOwner.title ? `, ${asset.businessOwner.title}` : ""}` : <span className="text-moderate">Not assigned</span>}</Field>
          <Field name="Technical owner">{asset.technicalOwner ? `${asset.technicalOwner.name}${asset.technicalOwner.title ? `, ${asset.technicalOwner.title}` : ""}` : <span className="text-muted">Not assigned</span>}</Field>
          <Field name="Business unit">{asset.businessUnit?.name ?? "Not set"}</Field>
          <Field name="Legal entity">{asset.legalEntity?.name}</Field>
          <Field name="Region">{asset.region?.name}</Field>
        </dl>
      </Panel>
      <Panel title="Provenance">
        <dl>
          <Field name="Source system">{asset.sourceSystem ?? "Entered in this application"}</Field>
          <Field name="Source record">{asset.sourceRecordId}</Field>
          <Field name="Observed at source">{asset.observedAt ? fmtDate(asset.observedAt) : null}</Field>
          <Field name="Retrieved">{asset.retrievedAt ? fmtDateTime(asset.retrievedAt) : null}</Field>
          <Field name="Verification">{asset.verificationStatus ? label(asset.verificationStatus) : null}</Field>
          <Field name="Confidence">{asset.confidence ? label(asset.confidence) : null}</Field>
          <Field name="Recorded by">{`${asset.createdBy.name}, ${fmtDateTime(asset.createdAt)}`}</Field>
        </dl>
      </Panel>
    </div>
  );
}

async function RelationshipsTab({ asset, ctx }: { asset: AssetDetail; ctx: RequestContext }) {
  const [risks, processes, exceptions] = await Promise.all([
    listRisksForAsset(ctx, asset.id),
    listProcessesForAsset(ctx, asset.id),
    can(ctx, "exception.view") ? listExceptionsForAsset(ctx, asset.id) : null,
  ]);
  return (
    <div className="space-y-3">
      <RelatedRecordsPanel
        title="Related risks"
        note="Links are made from the risk, by someone who can edit it."
        count={risks.rows.length}
        hidden={risks.hidden}
        noun="risk"
        empty="No risks are linked to this asset"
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

      <RelatedRecordsPanel
        title="Business processes that depend on it"
        note="Links are made from the business process."
        count={processes.rows.length}
        hidden={processes.hidden}
        noun="business process"
        empty="No business processes are linked to this asset"
      >
        <table className="w-full border-collapse">
          <thead>
            <tr>{["Process", "Name", "Criticality", "Status"].map((h) => <th key={h} scope="col" className="th">{h}</th>)}</tr>
          </thead>
          <tbody>
            {processes.rows.map((p) => (
              <tr key={p.id}>
                <td className="td font-mono text-xs"><Link className="link" href={`/inventory/processes/${p.processNumber}`}>{p.processNumber}</Link></td>
                <td className="td">{p.name} {p.crownJewel && <CrownJewelBadge />}</td>
                <td className="td">{p.criticality ? label(p.criticality) : <span className="text-muted">Not recorded</span>}</td>
                <td className="td"><StatusBadge value={p.status} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </RelatedRecordsPanel>

      {exceptions ? (
        <RelatedRecordsPanel
          title="Exceptions that name it in scope"
          note="Set in the exception's scope step."
          count={exceptions.rows.length}
          hidden={exceptions.hidden}
          noun="exception"
          empty="No exceptions name this asset"
          hiddenTestId="hidden-exceptions"
        >
          <table className="w-full border-collapse">
            <thead>
              <tr>{["Exception", "Title", "Scope", "Status", "Authorization", "Expires"].map((h) => <th key={h} scope="col" className="th">{h}</th>)}</tr>
            </thead>
            <tbody>
              {exceptions.rows.map(({ exception: e, excluded }) => (
                <tr key={e.id}>
                  <td className="td font-mono text-xs"><Link className="link" href={`/exceptions/${e.exceptionNumber}`}>{e.exceptionNumber}</Link></td>
                  <td className="td">{e.title}</td>
                  <td className="td">{excluded ? "Excluded from scope" : "In scope"}</td>
                  <td className="td"><ExceptionStatusBadge status={e.effectiveStatus} /></td>
                  <td className="td"><ValidityBadge valid={e.valid} /></td>
                  <td className="td whitespace-nowrap">{fmtDate(e.currentExpirationDate ?? e.requestedExpirationDate)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </RelatedRecordsPanel>
      ) : (
        <Alert tone="info">Your role does not include viewing exceptions.</Alert>
      )}
    </div>
  );
}
