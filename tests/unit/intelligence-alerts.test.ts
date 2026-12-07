import { describe, expect, it } from "vitest";
import type { AlertOrgContext } from "@/server/domains/intelligence/alerts/context";
import { ALERT_RULE_SET_VERSION, ALERT_SIGNAL_LABELS } from "@/server/domains/intelligence/alerts/constants";
import { evaluateAlertRules } from "@/server/domains/intelligence/alerts/evaluate";

const emptyContext = (): AlertOrgContext => ({
  today: new Date("2026-06-01T12:00:00.000Z"),
  expiringWindowDays: 30,
  risksWorsening: [],
  deterioratingControls: [],
  repeatedFailureControls: [],
  expiringExceptions: [],
  overdueRemediations: [],
  vendorDeteriorationSignals: [],
  kevExposureSignals: [],
  concentrationFlags: [],
  evidenceGaps: [],
  repeatedFindingGroups: [],
  upcomingObligations: [],
});

describe("G33 alert rules", () => {
  it("exposes eleven signal labels", () => {
    expect(Object.keys(ALERT_SIGNAL_LABELS)).toHaveLength(11);
  });

  it.each([
    ["INCREASING_RESIDUAL", { risksWorsening: [{ id: "r1", riskNumber: "CYB-2026-0001", title: "T", priorResidual: 8, latestResidual: 15, trend: "WORSENING" }] }],
    [
      "DETERIORATING_EFFECTIVENESS",
      { deterioratingControls: [{ controlId: "c1", controlCode: "CTL-1", name: "MFA", priorOverall: "EFFECTIVE", latestOverall: "PARTIALLY_EFFECTIVE" }] },
    ],
    ["REPEATED_FAILURES", { repeatedFailureControls: [{ controlId: "c2", controlCode: "CTL-2", name: "Log", failureCount: 2 }] }],
    [
      "EXPIRING_EXCEPTIONS",
      { expiringExceptions: [{ id: "e1", exceptionNumber: "EXC-2026-000001", title: "Legacy", currentExpirationDate: new Date("2026-06-15") }] },
    ],
    [
      "OVERDUE_REMEDIATION",
      { overdueRemediations: [{ id: "rm1", actionNumber: "RMD-2026-0001", title: "Patch", currentDueDate: new Date("2026-05-01") }] },
    ],
    [
      "VENDOR_DETERIORATION",
      {
        vendorDeteriorationSignals: [
          { id: "s1", signalNumber: "SIG-2026-0001", vendorId: "v1", vendorNumber: "VND-2026-0001", title: "Rating drop", severity: "HIGH" },
        ],
      },
    ],
    [
      "KEV_EXPOSURE",
      { kevExposureSignals: [{ id: "s2", signalNumber: "SIG-2026-0002", vendorId: "v1", vendorNumber: "VND-2026-0001", title: "KEV" }] },
    ],
    [
      "CONCENTRATION",
      {
        concentrationFlags: [
          {
            kind: "SHARED_CRITICAL_PROVIDER",
            message: "Two critical vendors share a provider.",
            providerKey: "p1",
            providerLabel: "CloudCo",
            vendorNumbers: ["VND-2026-0001", "VND-2026-0002"],
          },
        ],
      },
    ],
    [
      "EVIDENCE_GAPS",
      { evidenceGaps: [{ exceptionId: "e2", exceptionNumber: "EXC-2026-000002", title: "Gap", missingRoles: ["SUPPORTING"] }] },
    ],
    [
      "REPEATED_FINDINGS",
      { repeatedFindingGroups: [{ kind: "CONTROL", targetId: "c3", label: "CTL-3", findingIds: ["f1", "f2"] }] },
    ],
    [
      "UPCOMING_OBLIGATIONS",
      { upcomingObligations: [{ obligationId: "o1", title: "SEC disclosure", state: "DUE_SOON", nextDueOn: new Date("2026-06-20") }] },
    ],
  ] as const)("emits a rule-based alert for %s", (signal, patch) => {
    const alerts = evaluateAlertRules({ ...emptyContext(), ...(patch as unknown as Partial<AlertOrgContext>) });
    const match = alerts.find((a) => a.signalKey === signal);
    expect(match).toBeDefined();
    expect(match!.citations.ruleSetVersion).toBe(ALERT_RULE_SET_VERSION);
    expect(match!.citations.methodology).toBe("rule-based");
    expect(match!.sources.length).toBeGreaterThan(0);
  });
});