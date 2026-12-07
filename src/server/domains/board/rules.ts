import { createHash } from "node:crypto";
import { z } from "zod";
import type { ReportRiskRow } from "@/server/domains/reporting/rules";
import { text } from "@/server/validation";

export const BOARD_CONTENT_FORMAT = "cyberrr-board-record";
export const BOARD_CONTENT_FORMAT_VERSION = 1;

/** Spec board dashboard topics (G31). Narrative topics are authored; the rest are composed from the snapshot only. */
export const BOARD_TOPIC_KEYS = [
  "enterprisePosture",
  "topRisks",
  "outsideAppetite",
  "materialExposure",
  "financialScenarios",
  "crownJewels",
  "programEffectiveness",
  "thirdPartyDependencies",
  "controlDeficiencies",
  "riskAcceptance",
  "remediationProgress",
  "emergingThreats",
  "managementActions",
  "decisionsForBoard",
] as const;

export type BoardTopicKey = (typeof BOARD_TOPIC_KEYS)[number];

export const BOARD_TOPIC_LABEL: Record<BoardTopicKey, string> = {
  enterprisePosture: "Enterprise cyber risk posture",
  topRisks: "Top enterprise cybersecurity risks",
  outsideAppetite: "Risks exceeding approved appetite",
  materialExposure: "Material business exposure",
  financialScenarios: "Financial loss scenarios",
  crownJewels: "Crown jewel exposure",
  programEffectiveness: "Cybersecurity program effectiveness",
  thirdPartyDependencies: "Significant third-party dependencies",
  controlDeficiencies: "Major control deficiencies",
  riskAcceptance: "Risk acceptance decisions",
  remediationProgress: "Remediation progress",
  emergingThreats: "Emerging threats",
  managementActions: "Management actions",
  decisionsForBoard: "Decisions requiring board attention",
};

export const BOARD_NARRATIVE_TOPICS = new Set<BoardTopicKey>(["managementActions", "decisionsForBoard"]);

export interface BoardTopicSection {
  key: BoardTopicKey;
  label: string;
  kind: "snapshot" | "narrative";
  summary: string | null;
  figures: { label: string; value: string }[];
  unavailableReason: string | null;
  risks?: { riskNumber: string; title: string; residualRating: string | null; residualScore: number | null }[];
}

export interface SnapshotSectionSlice {
  domainKey: string;
  metrics: Record<string, number | null>;
  unavailable: { key: string; label: string; reason: string }[];
}

export interface ComposeBoardInput {
  snapshot: { id: string; label: string; capturedAt: string; metricsVersion: string };
  sections: SnapshotSectionSlice[];
  risks: ReportRiskRow[];
  managementActions: string;
  decisionsRequiringAttention: string;
}

function metric(sections: SnapshotSectionSlice[], domain: string, key: string): number | null {
  const row = sections.find((s) => s.domainKey === domain);
  if (!row) return null;
  const v = row.metrics[key];
  return typeof v === "number" ? v : null;
}

function unavailableReason(sections: SnapshotSectionSlice[], domain: string, key: string): string | null {
  const row = sections.find((s) => s.domainKey === domain);
  const hit = row?.unavailable.find((u) => u.key === key);
  return hit?.reason ?? null;
}

function fmtCount(n: number | null, label: string): { label: string; value: string } | null {
  if (n == null) return null;
  return { label, value: String(n) };
}

/** Pure composition of board topics from a fixed reporting snapshot. Never reads live registers. */
export function composeBoardTopics(input: ComposeBoardInput): BoardTopicSection[] {
  const { sections, risks } = input;
  const top = [...risks]
    .filter((r) => r.residualScore != null)
    .sort((a, b) => (b.residualScore ?? 0) - (a.residualScore ?? 0))
    .slice(0, 5);

  const outsideAppetite = (metric(sections, "risk", "outsideAppetite") ?? 0) + (metric(sections, "risk", "outsideTolerance") ?? 0);
  const acceptRisks = metric(sections, "risk", "acceptStrategy");
  const activeExceptions = metric(sections, "exception", "activeExceptions");

  const topics: BoardTopicSection[] = [
    {
      key: "enterprisePosture",
      label: BOARD_TOPIC_LABEL.enterprisePosture,
      kind: "snapshot",
      summary: "Headline risk counts from the approved reporting snapshot.",
      figures: [
        fmtCount(metric(sections, "risk", "activeRisks"), "Open risks"),
        fmtCount(metric(sections, "risk", "criticalResidual"), "Critical residual"),
        fmtCount(metric(sections, "risk", "highResidual"), "High residual"),
      ].filter((f): f is { label: string; value: string } => !!f),
      unavailableReason: null,
    },
    {
      key: "topRisks",
      label: BOARD_TOPIC_LABEL.topRisks,
      kind: "snapshot",
      summary: top.length ? "Highest residual scores recorded in the snapshot." : "No residual scores were recorded in the snapshot.",
      figures: [],
      unavailableReason: null,
      risks: top.map((r) => ({
        riskNumber: r.riskNumber,
        title: r.title,
        residualRating: r.residualRating,
        residualScore: r.residualScore,
      })),
    },
    {
      key: "outsideAppetite",
      label: BOARD_TOPIC_LABEL.outsideAppetite,
      kind: "snapshot",
      summary: "Accepted risks remain in breach counts.",
      figures: [
        fmtCount(outsideAppetite, "Outside appetite or tolerance"),
        fmtCount(metric(sections, "risk", "outsideTolerance"), "Outside tolerance"),
      ].filter((f): f is { label: string; value: string } => !!f),
      unavailableReason: null,
    },
    {
      key: "materialExposure",
      label: BOARD_TOPIC_LABEL.materialExposure,
      kind: "snapshot",
      summary: null,
      figures: [fmtCount(metric(sections, "quant", "approvedAnalyses"), "Approved quantitative analyses")].filter(
        (f): f is { label: string; value: string } => !!f,
      ),
      unavailableReason:
        unavailableReason(sections, "quant", "summedFinancialExposure") ??
        (metric(sections, "quant", "approvedAnalyses") == null ? "Quantitative analyses were not included in the snapshot." : null),
    },
    {
      key: "financialScenarios",
      label: BOARD_TOPIC_LABEL.financialScenarios,
      kind: "snapshot",
      summary: "Scenario results are taken from approved quantitative analyses only.",
      figures: [fmtCount(metric(sections, "quant", "approvedAnalyses"), "Approved analyses in the snapshot")].filter(
        (f): f is { label: string; value: string } => !!f,
      ),
      unavailableReason:
        unavailableReason(sections, "quant", "summedFinancialExposure") ??
        (metric(sections, "quant", "approvedAnalyses") === 0 ? "No approved quantitative analyses were captured." : null),
    },
    {
      key: "crownJewels",
      label: BOARD_TOPIC_LABEL.crownJewels,
      kind: "snapshot",
      summary: "Active exceptions touching crown-jewel scope in the snapshot.",
      figures: [fmtCount(metric(sections, "exception", "crownJewel"), "Active exceptions on crown jewel scope")].filter(
        (f): f is { label: string; value: string } => !!f,
      ),
      unavailableReason: null,
    },
    {
      key: "programEffectiveness",
      label: BOARD_TOPIC_LABEL.programEffectiveness,
      kind: "snapshot",
      summary: "Control testing and deficiency position from the snapshot.",
      figures: [
        fmtCount(metric(sections, "controltest", "pendingReview"), "Tests pending review"),
        fmtCount(metric(sections, "deficiency", "openDeficiencies"), "Open control deficiencies"),
      ].filter((f): f is { label: string; value: string } => !!f),
      unavailableReason: null,
    },
    {
      key: "thirdPartyDependencies",
      label: BOARD_TOPIC_LABEL.thirdPartyDependencies,
      kind: "snapshot",
      summary: "Vendor tiering from the snapshot.",
      figures: [
        fmtCount(metric(sections, "vendor", "criticalTier"), "Critical-tier vendors"),
        fmtCount(metric(sections, "vendor", "highTier"), "High-tier vendors"),
      ].filter((f): f is { label: string; value: string } => !!f),
      unavailableReason: null,
    },
    {
      key: "controlDeficiencies",
      label: BOARD_TOPIC_LABEL.controlDeficiencies,
      kind: "snapshot",
      summary: null,
      figures: [fmtCount(metric(sections, "deficiency", "openDeficiencies"), "Open deficiencies")].filter(
        (f): f is { label: string; value: string } => !!f,
      ),
      unavailableReason: null,
    },
    {
      key: "riskAcceptance",
      label: BOARD_TOPIC_LABEL.riskAcceptance,
      kind: "snapshot",
      summary: "Risk treatments on Accept and active policy exceptions recorded in the snapshot.",
      figures: [
        acceptRisks != null ? { label: "Risks on Accept strategy", value: String(acceptRisks) } : null,
        fmtCount(activeExceptions, "Active exceptions"),
      ].filter((f): f is { label: string; value: string } => !!f),
      unavailableReason: acceptRisks == null ? "Accept-strategy risk count was not captured in this snapshot." : null,
    },
    {
      key: "remediationProgress",
      label: BOARD_TOPIC_LABEL.remediationProgress,
      kind: "snapshot",
      summary: null,
      figures: [
        fmtCount(metric(sections, "remediation", "unfinished"), "Open remediation items"),
        fmtCount(metric(sections, "remediation", "overdue"), "Overdue remediation items"),
      ].filter((f): f is { label: string; value: string } => !!f),
      unavailableReason: null,
    },
    {
      key: "emergingThreats",
      label: BOARD_TOPIC_LABEL.emergingThreats,
      kind: "snapshot",
      summary: "Rule-based emerging risk alerts (G33) captured in the reporting snapshot when present.",
      figures: [
        fmtCount(metric(sections, "intelligence", "activeRuleBasedAlerts"), "Open rule-based alerts"),
        fmtCount(metric(sections, "intelligence", "criticalAlerts"), "Critical alerts"),
      ].filter((f): f is { label: string; value: string } => !!f),
      unavailableReason:
        metric(sections, "intelligence", "activeRuleBasedAlerts") == null
          ? "No intelligence metrics were captured in this snapshot. Run analytics alert sync before capture or open Intelligence › Emerging Risks for the live register."
          : null,
    },
    {
      key: "managementActions",
      label: BOARD_TOPIC_LABEL.managementActions,
      kind: "narrative",
      summary: input.managementActions.trim() || null,
      figures: [],
      unavailableReason: input.managementActions.trim() ? null : "Not recorded.",
    },
    {
      key: "decisionsForBoard",
      label: BOARD_TOPIC_LABEL.decisionsForBoard,
      kind: "narrative",
      summary: input.decisionsRequiringAttention.trim() || null,
      figures: [],
      unavailableReason: input.decisionsRequiringAttention.trim() ? null : "Not recorded.",
    },
  ];
  return topics;
}

export const boardRecordCreateSchema = z.object({
  title: text(3, 160),
  reportSnapshotId: z.string().min(1),
  meetingOn: z.coerce.date().optional(),
});

export const boardRecordDraftSchema = z.object({
  rowVersion: z.number().int().nonnegative(),
  title: text(3, 160).optional(),
  managementActions: text(1, 8000),
  decisionsRequiringAttention: text(1, 8000),
});

export const boardRecordSubmitSchema = z.object({
  rowVersion: z.number().int().nonnegative(),
  contentSha256: z.string().length(64),
});

export const boardContentSchema = z.object({
  format: z.literal(BOARD_CONTENT_FORMAT),
  formatVersion: z.literal(BOARD_CONTENT_FORMAT_VERSION),
  title: z.string(),
  meetingOn: z.string().nullable(),
  snapshot: z.object({
    id: z.string(),
    label: z.string(),
    capturedAt: z.string(),
    metricsVersion: z.string(),
  }),
  managementActions: z.string(),
  decisionsRequiringAttention: z.string(),
  topics: z.array(
    z.object({
      key: z.enum(BOARD_TOPIC_KEYS),
      label: z.string(),
      kind: z.enum(["snapshot", "narrative"]),
      summary: z.string().nullable(),
      figures: z.array(z.object({ label: z.string(), value: z.string() })),
      unavailableReason: z.string().nullable(),
      risks: z
        .array(
          z.object({
            riskNumber: z.string(),
            title: z.string(),
            residualRating: z.string().nullable(),
            residualScore: z.number().nullable(),
          }),
        )
        .optional(),
    }),
  ),
});

export type BoardContent = z.infer<typeof boardContentSchema>;

export function boardContentSha256(content: BoardContent): string {
  return createHash("sha256").update(JSON.stringify(content)).digest("hex");
}

export function parseBoardContent(raw: unknown): BoardContent {
  const parsed = boardContentSchema.safeParse(raw);
  if (!parsed.success) throw new Error("Board record content is not valid.");
  return parsed.data;
}