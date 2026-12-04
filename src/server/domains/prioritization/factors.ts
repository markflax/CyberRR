import type { AssessmentFactorKind } from "@/generated/prisma/enums";

export const ASSESSMENT_FACTOR_KINDS: AssessmentFactorKind[] = [
  "RISK_VELOCITY",
  "RISK_PERSISTENCE",
  "RISK_PROXIMITY",
  "THREAT_CAPABILITY",
  "THREAT_INTENT",
  "VULNERABILITY_EXPOSURE",
];

export const FACTOR_KIND_LABEL: Record<AssessmentFactorKind, string> = {
  RISK_VELOCITY: "Risk velocity",
  RISK_PERSISTENCE: "Risk persistence",
  RISK_PROXIMITY: "Risk proximity",
  THREAT_CAPABILITY: "Threat capability",
  THREAT_INTENT: "Threat intent",
  VULNERABILITY_EXPOSURE: "Vulnerability exposure",
};

export const FACTOR_KIND_HINT: Record<AssessmentFactorKind, string> = {
  RISK_VELOCITY: "How quickly the risk could materialize or escalate.",
  RISK_PERSISTENCE: "How long the exposure would last once realized.",
  RISK_PROXIMITY: "How close the threat is in time or organizational distance.",
  THREAT_CAPABILITY: "The capability of the relevant threat actors.",
  THREAT_INTENT: "Motivation or intent to target this scenario.",
  VULNERABILITY_EXPOSURE: "Breadth of exposure or weakness that enables the event.",
};