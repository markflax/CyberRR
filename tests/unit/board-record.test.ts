import { describe, expect, it } from "vitest";
import { contentSha256 } from "@/server/canonical";
import { composeBoardTopics, boardContentSha256 } from "@/server/domains/board/rules";
import { DEFAULT_BOARD_WORKFLOW } from "@/server/domains/board/workflow";
import { WORKFLOW_RECORD_TYPES } from "@/server/platform/workflow/registry";

describe("board record rules", () => {
  it("composes snapshot-only topics and keeps narrative topics separate", () => {
    const topics = composeBoardTopics({
      snapshot: { id: "s1", label: "Q4 pack", capturedAt: "2026-12-01T00:00:00.000Z", metricsVersion: "abc" },
      sections: [
        {
          domainKey: "risk",
          metrics: { activeRisks: 5, criticalResidual: 1, highResidual: 2, outsideAppetite: 0, outsideTolerance: 1, acceptStrategy: 0 },
          unavailable: [],
        },
        { domainKey: "exception", metrics: { activeExceptions: 3, crownJewel: 1 }, unavailable: [] },
        { domainKey: "remediation", metrics: { unfinished: 4, overdue: 1 }, unavailable: [] },
        { domainKey: "deficiency", metrics: { openDeficiencies: 2 }, unavailable: [] },
        { domainKey: "vendor", metrics: { criticalTier: 2, highTier: 1 }, unavailable: [] },
        { domainKey: "controltest", metrics: { pendingReview: 1 }, unavailable: [] },
        { domainKey: "quant", metrics: { approvedAnalyses: 0 }, unavailable: [{ key: "summedFinancialExposure", label: "x", reason: "Not summed." }] },
      ],
      risks: [
        { riskNumber: "CYB-2026-0001", title: "A", classification: "INTERNAL", categoryName: "Ops", lifecycleStatus: "MONITORING", residualScore: 20, residualRating: "CRITICAL", appetiteStatus: "OUTSIDE_TOLERANCE", treatmentStrategy: null },
      ],
      managementActions: "Complete IAM rollout.",
      decisionsRequiringAttention: "Approve additional headcount.",
    });
    expect(topics).toHaveLength(14);
    const narrative = topics.filter((t) => t.kind === "narrative");
    expect(narrative.map((t) => t.summary)).toEqual(["Complete IAM rollout.", "Approve additional headcount."]);
    const posture = topics.find((t) => t.key === "enterprisePosture");
    expect(posture?.figures.some((f) => f.label === "Open risks" && f.value === "5")).toBe(true);
    expect(topics.find((t) => t.key === "emergingThreats")?.unavailableReason).toMatch(/intelligence metrics/);
  });

  it("keeps the default workflow definition in sync with the migration seed", () => {
    expect(WORKFLOW_RECORD_TYPES.BOARD_RECORD.defaultDefinition).toBe(DEFAULT_BOARD_WORKFLOW);
    expect(contentSha256(DEFAULT_BOARD_WORKFLOW)).toBe("dacb2ada712d1f107365fef68421d2b3a321a54bab6cf629578385b401407999");
  });

  it("hashes canonical board content", () => {
    const topics = composeBoardTopics({
      snapshot: { id: "s", label: "L", capturedAt: "2026-01-01T00:00:00.000Z", metricsVersion: "v" },
      sections: [{ domainKey: "risk", metrics: { activeRisks: 1 }, unavailable: [] }],
      risks: [],
      managementActions: "a",
      decisionsRequiringAttention: "b",
    });
    const content = {
      format: "cyberrr-board-record" as const,
      formatVersion: 1 as const,
      title: "T",
      meetingOn: null,
      snapshot: { id: "s", label: "L", capturedAt: "2026-01-01T00:00:00.000Z", metricsVersion: "v" },
      managementActions: "a",
      decisionsRequiringAttention: "b",
      topics,
    };
    expect(boardContentSha256(content)).toHaveLength(64);
  });
});