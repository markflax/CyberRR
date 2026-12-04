import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { VendorIntakePanel } from "@/components/VendorIntakePanel";
import { Alert, PageHeader } from "@/components/ui";
import { vendorLifecycleLabel } from "@/lib/vendors";
import { getContext } from "@/server/auth/session";
import { can, canViewVendor } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { routeVendorIntake } from "@/server/domains/vendor/intake/routing";
import type { VendorIntakeAnswers } from "@/server/domains/vendor/intake/routing";

export const metadata: Metadata = { title: "Vendor intake" };

type PageProps = { params: Promise<{ vendorNumber: string }> };

export default async function VendorIntakeDetailPage({ params }: PageProps) {
  const { vendorNumber } = await params;
  const ctx = await getContext();
  if (!can(ctx, "vendor.view")) return <Alert tone="error">Your role does not allow viewing vendor intake.</Alert>;

  const vendor = await getDb().vendor.findFirst({
    where: { organizationId: ctx.organizationId, vendorNumber },
    select: {
      id: true,
      vendorNumber: true,
      legalName: true,
      lifecycleStatus: true,
      organizationId: true,
      classification: true,
      businessOwnerId: true,
      relationshipManagerId: true,
      procurementOwnerId: true,
      securityOwnerId: true,
      legalOwnerId: true,
      createdById: true,
      businessUnits: { select: { businessUnitId: true, businessUnit: { select: { id: true, legalEntityId: true, regionId: true } } } },
      intake: {
        select: {
          rowVersion: true,
          requiresSecurityAssessment: true,
          requiresPrivacyImpactAssessment: true,
          requiresLegalReview: true,
          requestedById: true,
          intakeAssessmentId: true,
          intakeCompletedAt: true,
        },
      },
    },
  });
  if (!vendor?.intake || !canViewVendor(ctx, vendor)) notFound();

  const responses = await getDb().engagementAssessmentResponse.findMany({
    where: { assessmentId: vendor.intake.intakeAssessmentId },
    select: { questionKey: true, value: true },
  });
  const responseMap = Object.fromEntries(responses.map((r) => [r.questionKey, r.value]));
  const answers: VendorIntakeAnswers = {
    servicePurchased: String(responseMap.service_purchased ?? ""),
    businessRelationshipOwner: String(responseMap.business_relationship_owner ?? ""),
    systemsAndDataAccess: String(responseMap.systems_data_access ?? ""),
    processesPersonalOrSensitiveInfo: responseMap.personal_sensitive_info === true,
    productionEnvironmentAccess: responseMap.production_access === true,
    usesAi: responseMap.uses_ai === true,
    subcontractorsProcessInfo: responseMap.subcontractors === true,
    informationStorageLocations: String(responseMap.storage_locations ?? ""),
    supportsCriticalBusinessProcess: responseMap.critical_process === true,
    outageImpact:
      responseMap.outage_impact === "LOW" ||
      responseMap.outage_impact === "MODERATE" ||
      responseMap.outage_impact === "HIGH" ||
      responseMap.outage_impact === "CRITICAL"
        ? responseMap.outage_impact
        : undefined,
    regulatoryOrContractualObligations: responseMap.regulatory_obligations === true,
    materialSpendOrDataVolume: responseMap.material_exposure === true,
  };
  const routed = routeVendorIntake(answers);
  const routing =
    vendor.intake.intakeCompletedAt != null
      ? {
          security: vendor.intake.requiresSecurityAssessment,
          privacy: vendor.intake.requiresPrivacyImpactAssessment,
          legal: vendor.intake.requiresLegalReview,
          explanation: routed.explanation,
        }
      : {
          security: routed.requiresSecurityAssessment,
          privacy: routed.requiresPrivacyImpactAssessment,
          legal: routed.requiresLegalReview,
          explanation: routed.explanation,
        };

  const roles = new Set(ctx.roles);

  return (
    <>
      <Breadcrumbs items={[{ label: "Vendor Intake", href: "/vendors/intake" }, { label: vendor.legalName }]} />
      <PageHeader
        title={vendor.legalName}
        description={`${vendor.vendorNumber} · ${vendorLifecycleLabel(vendor.lifecycleStatus)}`}
      />
      <VendorIntakePanel
        vendorNumber={vendor.vendorNumber}
        lifecycleStatus={vendor.lifecycleStatus}
        intakeRowVersion={vendor.intake.rowVersion}
        canManage={can(ctx, "vendor.manage")}
        canApprove={roles.has("CISO") || roles.has("CYBER_RISK_MANAGER")}
        isRequester={vendor.intake.requestedById === ctx.userId}
        responses={responseMap}
        routing={{ security: routing.security, privacy: routing.privacy, legal: routing.legal }}
        routingExplanation={routing.explanation}
      />
    </>
  );
}