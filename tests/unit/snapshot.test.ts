import { describe, expect, it } from "vitest";
import type { RoleKey } from "@/generated/prisma/enums";
import { PERMISSIONS, ROLE_GRANTS, visibleClassifications } from "@/server/authz/permissions";
import { METRICS, METRICS_VERSION } from "@/server/domains/dashboard/metrics";
import {
  captureSchema,
  compareMetrics,
  comparePositions,
  compareRows,
  readMetricValues,
  type Position,
  type SnapshotRiskRow,
} from "@/server/domains/snapshot/rules";

const LABELS = { open: "Open risks", critical: "Critical residual" };

function row(riskNumber: string, overrides: Partial<SnapshotRiskRow> = {}): SnapshotRiskRow {
  return {
    riskNumber,
    title: `Risk ${riskNumber}`,
    categoryName: "Ransomware",
    lifecycleStatus: "MONITORING",
    residualScore: 9,
    residualRating: "MODERATE",
    appetiteStatus: "WITHIN_APPETITE",
    treatmentStrategy: "MITIGATE",
    ...overrides,
  };
}

function position(risks: SnapshotRiskRow[], metrics: Record<string, number> = { open: risks.length, critical: 0 }, metricsVersion = "v1"): Position {
  return { metricsVersion, metrics, risks };
}

describe("capture label", () => {
  it("trims the label and requires at least three characters", () => {
    expect(captureSchema.parse({ label: "  Q4 board pack  " }).label).toBe("Q4 board pack");
    expect(captureSchema.safeParse({ label: "  ab " }).success).toBe(false);
    expect(captureSchema.safeParse({ label: "" }).success).toBe(false);
    expect(captureSchema.safeParse({}).success).toBe(false);
    expect(captureSchema.safeParse({ label: "x".repeat(121) }).success).toBe(false);
  });
});

describe("comparing metrics", () => {
  it("subtracts values computed with the same definitions", () => {
    const result = compareMetrics(position([], { open: 10, critical: 2 }), position([], { open: 12, critical: 1 }), LABELS);
    expect(result.comparable).toBe(true);
    expect(result.changes).toEqual([
      { key: "open", label: "Open risks", from: 10, to: 12, delta: 2 },
      { key: "critical", label: "Critical residual", from: 2, to: 1, delta: -1 },
    ]);
  });

  it("does not subtract values computed with different definitions", () => {
    const result = compareMetrics(position([], { open: 10 }, "v1"), position([], { open: 12 }, "v2"), LABELS);
    expect(result.comparable).toBe(false);
    expect(result.note).toMatch(/different metric definitions/);
    expect(result.changes.find((c) => c.key === "open")).toMatchObject({ from: 10, to: 12, delta: null });
  });

  it("reports a metric missing from one position as not captured, never as zero", () => {
    const result = compareMetrics(position([], { open: 10 }), position([], { open: 12, critical: 3 }), LABELS);
    expect(result.changes.find((c) => c.key === "critical")).toEqual({ key: "critical", label: "Critical residual", from: null, to: 3, delta: null });
  });

  it("keeps a recorded zero distinct from a missing value", () => {
    const result = compareMetrics(position([], { open: 0 }), position([], { open: 2 }), LABELS);
    expect(result.changes.find((c) => c.key === "open")).toMatchObject({ from: 0, to: 2, delta: 2 });
  });

  it("lists metrics unknown to the current definitions under their key", () => {
    const result = compareMetrics(position([], { retired: 4 }), position([], { retired: 5 }), LABELS);
    expect(result.changes.find((c) => c.key === "retired")).toMatchObject({ label: "retired", delta: 1 });
  });
});

describe("comparing a risk", () => {
  it("lists only the fields that differ", () => {
    const changes = compareRows(row("CYB-1"), row("CYB-1", { residualScore: 15, residualRating: "HIGH" }));
    expect(changes).toEqual([
      { field: "residualScore", from: 9, to: 15 },
      { field: "residualRating", from: "MODERATE", to: "HIGH" },
    ]);
  });

  it("finds nothing when the rows are equal", () => {
    expect(compareRows(row("CYB-1"), row("CYB-1"))).toEqual([]);
  });
});

describe("comparing positions", () => {
  it("separates added, removed, changed and unchanged risks", () => {
    const from = position([row("CYB-1"), row("CYB-2"), row("CYB-3")]);
    const to = position([row("CYB-1"), row("CYB-3", { appetiteStatus: "OUTSIDE_APPETITE" }), row("CYB-4")]);
    const result = comparePositions(from, to, LABELS);
    expect(result.added.map((r) => r.riskNumber)).toEqual(["CYB-4"]);
    expect(result.removed.map((r) => r.riskNumber)).toEqual(["CYB-2"]);
    expect(result.changed.map((r) => r.riskNumber)).toEqual(["CYB-3"]);
    expect(result.changed[0]!.changes).toEqual([{ field: "appetiteStatus", from: "WITHIN_APPETITE", to: "OUTSIDE_APPETITE" }]);
    expect(result.unchangedCount).toBe(1);
  });

  it("counts rating movement only between ratings", () => {
    const from = position([
      row("CYB-1", { residualRating: "LOW", residualScore: 2 }),
      row("CYB-2", { residualRating: "HIGH", residualScore: 15 }),
      row("CYB-3", { residualRating: "MODERATE" }),
      row("CYB-4", { residualRating: null, residualScore: null }),
      row("CYB-5", { residualRating: "CRITICAL", residualScore: 20 }),
      row("CYB-6", { residualRating: null, residualScore: null }),
    ]);
    const to = position([
      row("CYB-1", { residualRating: "CRITICAL", residualScore: 20 }),
      row("CYB-2", { residualRating: "MODERATE", residualScore: 8 }),
      row("CYB-3", { residualRating: "MODERATE" }),
      row("CYB-4", { residualRating: "LOW", residualScore: 2 }),
      row("CYB-5", { residualRating: null, residualScore: null }),
      row("CYB-6", { residualRating: null, residualScore: null }),
    ]);
    expect(comparePositions(from, to, LABELS).ratingMovement).toEqual({
      worsened: 1,
      improved: 1,
      unchanged: 1,
      newlyAssessed: 1,
      noLongerAssessed: 1,
    });
  });

  it("does not treat an assessment appearing as an improvement or a loss of assessment as low", () => {
    const from = position([row("CYB-1", { residualRating: null, residualScore: null }), row("CYB-2", { residualRating: "HIGH", residualScore: 15 })]);
    const to = position([row("CYB-1", { residualRating: "HIGH", residualScore: 15 }), row("CYB-2", { residualRating: null, residualScore: null })]);
    const movement = comparePositions(from, to, LABELS).ratingMovement;
    expect(movement.worsened + movement.improved).toBe(0);
    expect(movement.newlyAssessed).toBe(1);
    expect(movement.noLongerAssessed).toBe(1);
  });

  it("compares empty positions", () => {
    const result = comparePositions(position([]), position([]), LABELS);
    expect(result.added).toEqual([]);
    expect(result.removed).toEqual([]);
    expect(result.changed).toEqual([]);
    expect(result.unchangedCount).toBe(0);
  });
});

describe("reading stored metric values", () => {
  it("keeps numbers and drops anything else instead of coercing it to zero", () => {
    expect(readMetricValues({ a: 3, b: null, c: "4", d: Number.NaN, e: 0 })).toEqual({ a: 3, e: 0 });
    expect(readMetricValues(null)).toEqual({});
    expect(readMetricValues([1, 2])).toEqual({});
  });
});

describe("metric definition version", () => {
  it("is stable text derived from the definitions", () => {
    expect(METRICS_VERSION).toMatch(/^[0-9a-f]{12}$/);
    expect(METRICS.length).toBeGreaterThan(0);
  });
});

describe("snapshot policy", () => {
  const holders = (permission: "snapshot.capture" | "snapshot.view") =>
    (Object.keys(ROLE_GRANTS) as RoleKey[]).filter((role) => ROLE_GRANTS[role][permission] !== undefined);

  it("grants capture to the CISO and the cyber risk manager only", () => {
    expect(holders("snapshot.capture").sort()).toEqual(["CISO", "CYBER_RISK_MANAGER"]);
  });

  it("grants view only to roles cleared for Restricted risks, because snapshot rows carry every title", () => {
    expect(PERMISSIONS).toContain("snapshot.view");
    for (const role of holders("snapshot.view")) {
      expect(visibleClassifications([role])).toContain("RESTRICTED");
    }
  });

  it("lets every capturing role view snapshots", () => {
    for (const role of holders("snapshot.capture")) expect(ROLE_GRANTS[role]["snapshot.view"]).toBeDefined();
  });
});
