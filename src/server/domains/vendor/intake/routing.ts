/** Vendor intake routing rules, version g22-routing-v1. Pure; unit tested. */

export const VENDOR_INTAKE_ROUTING_VERSION = "g22-routing-v1";

/** Answers keyed by intake template question keys. YES_NO values are boolean in stored JSON. */
export interface VendorIntakeAnswers {
  servicePurchased?: string;
  businessRelationshipOwner?: string;
  systemsAndDataAccess?: string;
  processesPersonalOrSensitiveInfo?: boolean;
  productionEnvironmentAccess?: boolean;
  usesAi?: boolean;
  subcontractorsProcessInfo?: boolean;
  informationStorageLocations?: string;
  supportsCriticalBusinessProcess?: boolean;
  outageImpact?: "LOW" | "MODERATE" | "HIGH" | "CRITICAL";
  regulatoryOrContractualObligations?: boolean;
  materialSpendOrDataVolume?: boolean;
}

export interface VendorIntakeRouting {
  requiresSecurityAssessment: boolean;
  requiresPrivacyImpactAssessment: boolean;
  requiresLegalReview: boolean;
  explanation: string[];
}

function yes(v: boolean | undefined): boolean {
  return v === true;
}

/** Derive required reviews from intake answers. The last three spec routing outcomes are never asked directly. */
export function routeVendorIntake(answers: VendorIntakeAnswers): VendorIntakeRouting {
  const explanation: string[] = [];
  const sensitive = yes(answers.processesPersonalOrSensitiveInfo);
  const production = yes(answers.productionEnvironmentAccess);
  const critical = yes(answers.supportsCriticalBusinessProcess);
  const outageHigh =
    answers.outageImpact === "HIGH" || answers.outageImpact === "CRITICAL";
  const ai = yes(answers.usesAi);
  const subs = yes(answers.subcontractorsProcessInfo);
  const regulatory = yes(answers.regulatoryOrContractualObligations);
  const material = yes(answers.materialSpendOrDataVolume);

  const requiresSecurityAssessment =
    production || sensitive || critical || outageHigh || ai || subs || material;
  if (requiresSecurityAssessment) {
    explanation.push(
      "Security assessment is required because the intake indicates production access, sensitive data, criticality, outage impact, AI use, subprocessors or material exposure.",
    );
  } else {
    explanation.push("Security assessment is not required from the stated intake answers.");
  }

  const requiresPrivacyImpactAssessment = sensitive || subs || ai;
  if (requiresPrivacyImpactAssessment) {
    explanation.push(
      "Privacy impact assessment is required because personal or sensitive information, subprocessors or AI processing was indicated.",
    );
  } else {
    explanation.push("Privacy impact assessment is not required from the stated intake answers.");
  }

  const requiresLegalReview = regulatory || material || sensitive;
  if (requiresLegalReview) {
    explanation.push(
      "Legal review is required because regulatory obligations, material exposure or sensitive data processing was indicated.",
    );
  } else {
    explanation.push("Legal review is not required from the stated intake answers.");
  }

  return {
    requiresSecurityAssessment,
    requiresPrivacyImpactAssessment,
    requiresLegalReview,
    explanation,
  };
}