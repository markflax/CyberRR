import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { ActivityPanel } from "@/components/record/ActivityPanel";
import { RecordHeader, RecordTabs, SummaryItem as Summary } from "@/components/record/RecordHeader";
import { RelatedRecordsPanel } from "@/components/record/RelatedRecordsPanel";
import { ConfirmTierForm, OverrideTierForm, TierFactorsForm, VendorRetireForm } from "@/components/VendorForms";
import { Alert, AppetiteBadge, Field, Panel, Prose, RatingBadge, StatusBadge } from "@/components/ui";
import { fmtDate, fmtDateTime, label } from "@/lib/format";
import { currentTab } from "@/lib/record-tabs";
import { vendorAccessFields } from "@/lib/vendor-access";
import { vendorCategoryLabel, vendorTierLabel, TIER_FACTOR_FIELDS, tierFactorLabel } from "@/lib/vendors";
import { getContext } from "@/server/auth/session";
import { canOnVendor, type RequestContext } from "@/server/authz/authorize";
import { AppError } from "@/server/errors";
import { getVendorByNumber, listRisksForVendor, type VendorDetail } from "@/server/domains/vendor/service";
import { tierLabel } from "@/server/domains/vendor/tiering/engine";
import { EvidenceAddForm } from "@/components/EvidenceForms";
import { EvidenceDocumentCard } from "@/components/evidence/EvidenceDocumentCard";
import { catalogOptions, classificationsFrom, roleOptions } from "@/components/evidence/options";
import { getEvidenceFormOptions } from "@/server/domains/evidence/service";
import { VENDOR_DUE_DILIGENCE_ROLES, VENDOR_EVIDENCE_FROZEN_MESSAGE } from "@/server/domains/vendor/due-diligence/evidence-rules";
import { getVendorDueDiligenceWorkspace } from "@/server/domains/vendor/due-diligence/service";
import { findVendorForEvidence } from "@/server/domains/vendor/service";
import { getDb } from "@/server/db";
import { listRecordTimeline } from "@/server/platform/comments/service";
import { VENDOR_TABS } from "../../tabs";
import { CreateVendorContractButton, StartOffboardingButton } from "@/components/VendorG24Actions";
import { CONTRACT_DISCLAIMER } from "@/lib/vendor-contract";

type Props = { params: Promise<{ vendorNumber: string }>; searchParams: Promise<{ tab?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: (await params).vendorNumber };
}

export default async function VendorDetailPage({ params, searchParams }: Props) {
  const { vendorNumber } = await params;
  const { tab: tabParam } = await searchParams;
  const ctx = await getContext();
  let vendor: VendorDetail;
  try {
    vendor = await getVendorByNumber(ctx, vendorNumber);
  } catch (e) {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
  const tab = currentTab(VENDOR_TABS, tabParam);
  const access = vendorAccessFields(vendor);
  const canManage = canOnVendor(ctx, "vendor.manage", access);
  const canTier = canOnVendor(ctx, "vendor.tier", access);
  const retired = vendor.retiredAt != null;
  const tier = vendor.tierAssessment;
  const effectiveTier = tier?.confirmedTier ?? tier?.recommendedTier ?? null;

  return (
    <>
      <Breadcrumbs items={[{ label: "Vendor Inventory", href: "/vendors/inventory" }, { label: vendor.vendorNumber }]} />
      {retired && (
        <div className="mb-2">
          <Alert tone="warning">
            Retired on {fmtDate(vendor.retiredAt)} by {vendor.retiredBy?.name ?? "an unknown user"}: {vendor.retirementReason}. Existing links are kept; new links are refused.
          </Alert>
        </div>
      )}
      <RecordHeader
        identifier={vendor.vendorNumber}
        testId="vendor-header"
        badges={
          <>
            <StatusBadge value={vendor.lifecycleStatus} />
            {effectiveTier && <StatusBadge value={effectiveTier} />}
            {vendor.classification !== "INTERNAL" && <StatusBadge value={vendor.classification} />}
          </>
        }
        title={vendor.legalName}
        subtitle={vendor.tradingName ?? undefined}
        summary={
          <>
            <Summary name="Category">{vendorCategoryLabel(vendor.category)}</Summary>
            <Summary name="Business owner">{vendor.businessOwner?.name ?? <span className="font-medium text-moderate">Not assigned</span>}</Summary>
            <Summary name="Relationship manager">{vendor.relationshipManager?.name ?? <span className="text-muted">Not assigned</span>}</Summary>
            <Summary name="Confirmed tier">{vendorTierLabel(tier?.confirmedTier)}</Summary>
            <Summary name="Recommended tier">{vendorTierLabel(tier?.recommendedTier)}</Summary>
          </>
        }
        actions={
          canManage || canTier ? (
            <div className="flex flex-wrap items-start gap-2">
              {canManage && !retired && (
                <Link className="btn" href={`/vendors/inventory/${vendor.vendorNumber}/edit`}>
                  Edit vendor
                </Link>
              )}
              {canManage && <VendorRetireForm id={vendor.id} rowVersion={vendor.rowVersion} retired={retired} />}
            </div>
          ) : undefined
        }
      />

      <RecordTabs label="Vendor sections" tabs={VENDOR_TABS} current={tab} basePath={`/vendors/inventory/${vendor.vendorNumber}`} />

      {tab === "overview" && <OverviewTab vendor={vendor} canManage={canManage && !retired} />}
      {tab === "tier" && <TierTab vendor={vendor} canManage={canManage} canTier={canTier} retired={retired} />}
      {tab === "due-diligence" && <DueDiligenceTab ctx={ctx} vendorNumber={vendor.vendorNumber} canManage={canManage && !retired} />}
      {tab === "relationships" && <RelationshipsTab vendor={vendor} ctx={ctx} />}
      {tab === "history" && <ActivityPanel record={{ type: "VENDOR", id: vendor.id }} timeline={await listRecordTimeline(ctx, { type: "VENDOR", id: vendor.id })} title="History" />}
    </>
  );
}

function OverviewTab({ vendor, canManage }: { vendor: VendorDetail; canManage: boolean }) {
  const offboardingEligible = ["ACTIVE", "CONTINUOUS_MONITORING", "REASSESSMENT", "RENEWAL", "SUSPENDED"].includes(vendor.lifecycleStatus);
  return (
    <div className="grid gap-3 xl:grid-cols-2">
      <Panel title="Vendor">
        <dl>
          <Field name="Legal name">{vendor.legalName}</Field>
          <Field name="Trading name">{vendor.tradingName ?? <span className="text-muted">Not recorded</span>}</Field>
          <Field name="Parent vendor">
            {vendor.parentVendor ? (
              <Link className="link" href={`/vendors/inventory/${vendor.parentVendor.vendorNumber}`}>
                {vendor.parentVendor.vendorNumber} · {vendor.parentVendor.legalName}
              </Link>
            ) : (
              <span className="text-muted">None</span>
            )}
          </Field>
          <Field name="Category">{vendorCategoryLabel(vendor.category)}</Field>
          <Field name="Contract summary">
            <Prose>{vendor.contractSummary}</Prose>
          </Field>
          <Field name="Website">{vendor.website ?? <span className="text-muted">Not recorded</span>}</Field>
          <Field name="Headquarters">{vendor.headquarters ?? <span className="text-muted">Not recorded</span>}</Field>
          <Field name="Record confidentiality">{label(vendor.classification)}</Field>
        </dl>
      </Panel>
      <Panel title="Data and access flags">
        <dl>
          <Field name="Processes personal information">{vendor.processesPersonalInfo ? "Yes" : "No"}</Field>
          <Field name="Privileged access">{vendor.privilegedAccess ? "Yes" : "No"}</Field>
          <Field name="Network connectivity">{vendor.networkConnectivity ? "Yes" : "No"}</Field>
          <Field name="Production access">{vendor.productionAccess ? "Yes" : "No"}</Field>
          <Field name="Uses subprocessors">{vendor.usesSubprocessors ? "Yes" : "No"}</Field>
        </dl>
      </Panel>
      <Panel title="Ownership">
        <dl>
          <Field name="Business owner">{vendor.businessOwner?.name ?? <span className="text-moderate">Not assigned</span>}</Field>
          <Field name="Relationship manager">{vendor.relationshipManager?.name ?? <span className="text-muted">Not assigned</span>}</Field>
          <Field name="Procurement owner">{vendor.procurementOwner?.name ?? <span className="text-muted">Not assigned</span>}</Field>
          <Field name="Security owner">{vendor.securityOwner?.name ?? <span className="text-muted">Not assigned</span>}</Field>
          <Field name="Legal owner">{vendor.legalOwner?.name ?? <span className="text-muted">Not assigned</span>}</Field>
          <Field name="Business units">
            {vendor.businessUnits.length > 0 ? vendor.businessUnits.map((b) => b.businessUnit.name).join(", ") : <span className="text-muted">Not set</span>}
          </Field>
        </dl>
      </Panel>
      <Panel title="Record">
        <dl>
          <Field name="Created">{fmtDateTime(vendor.createdAt)} by {vendor.createdBy.name}</Field>
          <Field name="Last updated">{fmtDateTime(vendor.updatedAt)}</Field>
        </dl>
      </Panel>
      {canManage && (
        <Panel title="Contract review">
          <p className="text-sm text-muted">{CONTRACT_DISCLAIMER}</p>
          <CreateVendorContractButton vendorNumber={vendor.vendorNumber} />
          <Link className="link mt-2 inline-block text-sm" href="/vendors/contracts">
            All contract reviews
          </Link>
        </Panel>
      )}
      {canManage && offboardingEligible && (
        <Panel title="Offboarding">
          <p className="text-sm text-muted">Start the offboarding checklist when the relationship ends.</p>
          <StartOffboardingButton vendorNumber={vendor.vendorNumber} rowVersion={vendor.rowVersion} />
        </Panel>
      )}
    </div>
  );
}

function TierTab({ vendor, canManage, canTier, retired }: { vendor: VendorDetail; canManage: boolean; canTier: boolean; retired: boolean }) {
  const tier = vendor.tierAssessment;
  const factorInitial: Record<(typeof TIER_FACTOR_FIELDS)[number]["key"], string> = {
    businessCriticality: tier?.businessCriticality ?? "NOT_RECORDED",
    dataSensitivity: tier?.dataSensitivity ?? "NOT_RECORDED",
    dataVolume: tier?.dataVolume ?? "NOT_RECORDED",
    privilegedAccessFactor: tier?.privilegedAccessFactor ?? "NOT_RECORDED",
    operationalDependency: tier?.operationalDependency ?? "NOT_RECORDED",
    financialExposure: tier?.financialExposure ?? "NOT_RECORDED",
    regulatoryExposure: tier?.regulatoryExposure ?? "NOT_RECORDED",
    geographicRisk: tier?.geographicRisk ?? "NOT_RECORDED",
    supplyChainConcentration: tier?.supplyChainConcentration ?? "NOT_RECORDED",
    alternativeProviders: tier?.alternativeProviders ?? "NOT_RECORDED",
    recoveryCapabilities: tier?.recoveryCapabilities ?? "NOT_RECORDED",
  };

  return (
    <div className="space-y-3">
      <Panel title="Tiering model">
        <dl>
          <Field name="Model version">{tier?.modelVersion ?? <span className="text-muted">No assessment yet</span>}</Field>
          <Field name="Recommended tier">{vendorTierLabel(tier?.recommendedTier)}</Field>
          <Field name="Confirmed tier">{vendorTierLabel(tier?.confirmedTier)}</Field>
          {tier?.overrideTier && (
            <Field name="Override tier">
              {vendorTierLabel(tier.overrideTier)} — {tier.overrideJustification}
            </Field>
          )}
          <Field name="Weighted score">
            {tier ? `${tier.recommendedScore} of ${tier.recommendedMaxScore}` : <span className="text-muted">Not recorded</span>}
          </Field>
          <Field name="All factors recorded">{tier?.recommendationComplete ? "Yes" : "No"}</Field>
        </dl>
      </Panel>
      {tier && (
        <Panel title="How the recommendation was calculated">
          <ul className="list-disc space-y-1 pl-5 text-sm">
            {tier.recommendationExplanation.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </Panel>
      )}
      {tier && (
        <Panel title="Recorded factors">
          <dl>
            {TIER_FACTOR_FIELDS.map(({ key, label: labelText }) => (
              <Field key={key} name={labelText}>
                {factorInitial[key] !== "NOT_RECORDED" ? tierFactorLabel(factorInitial[key] as Parameters<typeof tierFactorLabel>[0]) : <span className="text-muted">Not recorded</span>}
              </Field>
            ))}
          </dl>
        </Panel>
      )}
      {canManage && !retired && (
        <TierFactorsForm vendorId={vendor.id} rowVersion={vendor.rowVersion} initial={factorInitial} cancelHref={`/vendors/inventory/${vendor.vendorNumber}?tab=tier`} />
      )}
      {canTier && !retired && tier && !tier.confirmedTier && (
        <Panel title="Confirm tier">
          <ConfirmTierForm vendorId={vendor.id} rowVersion={vendor.rowVersion} recommendedLabel={tierLabel(tier.recommendedTier)} />
        </Panel>
      )}
      {canTier && !retired && tier && <OverrideTierForm vendorId={vendor.id} rowVersion={vendor.rowVersion} currentRecommended={tierLabel(tier.recommendedTier)} />}
      {!canManage && !canTier && <Alert tone="info">Your role may view tiering but not change it.</Alert>}
    </div>
  );
}

async function DueDiligenceTab({ ctx, vendorNumber, canManage }: { ctx: RequestContext; vendorNumber: string; canManage: boolean }) {
  const vendor = await findVendorForEvidence(getDb(), ctx, { vendorNumber });
  const subject = { type: "VENDOR" as const, id: vendor.id };
  const [workspace, options] = await Promise.all([getVendorDueDiligenceWorkspace(ctx, vendorNumber), canManage ? getEvidenceFormOptions(ctx) : Promise.resolve(null)]);
  const kinds = roleOptions([...VENDOR_DUE_DILIGENCE_ROLES]);
  const frozen = workspace.can.add === false && workspace.documents.length > 0;
  const base = `/api/v1/vendors/${vendorNumber}/evidence`;
  return (
    <div className="space-y-4">
      <Panel title="Due-diligence evidence" actions="Record attestation details on the evidence document after upload. Expiry reminders use the evidence schedule.">
        {workspace.hiddenCount > 0 && (
          <div className="p-3">
            <Alert tone="info">{workspace.hiddenCount} linked document(s) not visible to you.</Alert>
          </div>
        )}
        {frozen && (
          <div className="p-3">
            <Alert tone="info">{VENDOR_EVIDENCE_FROZEN_MESSAGE}</Alert>
          </div>
        )}
        {workspace.documents.length === 0 ? (
          <Alert tone="info">No due-diligence documents are linked yet.</Alert>
        ) : (
          workspace.documents.map((doc) => (
            <EvidenceDocumentCard
              key={doc.id}
              doc={doc}
              subject={subject}
              frozen={!workspace.can.add}
              frozenMessage={VENDOR_EVIDENCE_FROZEN_MESSAGE}
              can={workspace.can}
              downloadUrl={(v) => `/api/v1/evidence/${doc.evidenceNumber}/versions/${v}`}
              versionUploadUrl={`/api/v1/evidence/${doc.id}/versions`}
            />
          ))
        )}
      </Panel>
      {workspace.can.add && options && (
        <Panel title="Add due-diligence evidence">
          <EvidenceAddForm
            subject={subject}
            uploadUrl={base}
            recordNoun="vendor"
            kinds={kinds}
            classifications={classificationsFrom(vendor.classification)}
            defaultClassification={vendor.classification}
            canManage={workspace.can.manage}
            catalog={catalogOptions(options.people)}
          />
        </Panel>
      )}
    </div>
  );
}

async function RelationshipsTab({ vendor, ctx }: { vendor: VendorDetail; ctx: RequestContext }) {
  const risks = await listRisksForVendor(ctx, vendor.id);
  return (
    <RelatedRecordsPanel title="Linked risks" count={risks.rows.length} hidden={risks.hidden} noun="risk" empty="No risks are linked to this vendor" hiddenTestId="hidden-vendor-risks">
      <table className="w-full border-collapse">
        <thead>
          <tr>
            {["Risk", "Title", "Status", "Residual rating", "Appetite"].map((h) => (
              <th key={h} scope="col" className="th">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {risks.rows.map((r) => (
            <tr key={r.id}>
              <td className="td font-mono text-xs">
                <Link className="link" href={`/risks/${r.riskNumber}`}>
                  {r.riskNumber}
                </Link>
              </td>
              <td className="td">{r.title}</td>
              <td className="td">{label(r.lifecycleStatus)}</td>
              <td className="td">{r.residualRating ? <RatingBadge rating={r.residualRating} score={r.residualScore} /> : <span className="text-muted">Unassessed</span>}</td>
              <td className="td">{r.appetiteStatus ? <AppetiteBadge status={r.appetiteStatus} /> : <span className="text-muted">Not evaluated</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </RelatedRecordsPanel>
  );
}