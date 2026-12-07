import type { AlertOrgContext } from "./context";
import { ALERT_RULE_SET_VERSION, ALERT_SIGNAL_LABELS } from "./constants";
import { alertFingerprint } from "./fingerprint";
import type { AlertCandidate } from "./types";

function candidate(
  signalKey: AlertCandidate["signalKey"],
  sources: AlertCandidate["sources"],
  title: string,
  summary: string,
  severity: AlertCandidate["severity"],
  citations: Record<string, unknown>,
): AlertCandidate {
  return {
    signalKey,
    fingerprint: alertFingerprint(signalKey, sources),
    title,
    summary,
    severity,
    sources,
    citations: { ...citations, ruleSetVersion: ALERT_RULE_SET_VERSION, methodology: "rule-based" },
  };
}

/** Pure evaluation of every G33 signal over a loaded organization context. */
export function evaluateAlertRules(ctx: AlertOrgContext): AlertCandidate[] {
  const out: AlertCandidate[] = [];

  for (const risk of ctx.risksWorsening) {
    out.push(
      candidate(
        "INCREASING_RESIDUAL",
        [{ kind: "RISK", id: risk.id, label: risk.riskNumber }],
        `${ALERT_SIGNAL_LABELS.INCREASING_RESIDUAL}: ${risk.riskNumber}`,
        `Residual score increased from ${risk.priorResidual} to ${risk.latestResidual} across approved assessments (${risk.trend}).`,
        risk.latestResidual >= 20 ? "CRITICAL" : risk.latestResidual >= 12 ? "HIGH" : "MODERATE",
        { riskNumber: risk.riskNumber, priorResidual: risk.priorResidual, latestResidual: risk.latestResidual, trend: risk.trend },
      ),
    );
  }

  for (const row of ctx.deterioratingControls) {
    out.push(
      candidate(
        "DETERIORATING_EFFECTIVENESS",
        [{ kind: "CONTROL", id: row.controlId, label: row.controlCode }],
        `${ALERT_SIGNAL_LABELS.DETERIORATING_EFFECTIVENESS}: ${row.controlCode}`,
        `Overall effectiveness moved from ${row.priorOverall} to ${row.latestOverall} on the newest reviewed control test.`,
        row.latestOverall === "INEFFECTIVE" ? "HIGH" : "MODERATE",
        { controlCode: row.controlCode, priorOverall: row.priorOverall, latestOverall: row.latestOverall },
      ),
    );
  }

  for (const row of ctx.repeatedFailureControls) {
    out.push(
      candidate(
        "REPEATED_FAILURES",
        [{ kind: "CONTROL", id: row.controlId, label: row.controlCode }],
        `${ALERT_SIGNAL_LABELS.REPEATED_FAILURES}: ${row.controlCode}`,
        `${row.failureCount} reviewed tests in the last year concluded design or operating effectiveness was not fully effective.`,
        row.failureCount >= 3 ? "HIGH" : "MODERATE",
        { controlCode: row.controlCode, failureCount: row.failureCount, lookbackDays: 365 },
      ),
    );
  }

  for (const exc of ctx.expiringExceptions) {
    out.push(
      candidate(
        "EXPIRING_EXCEPTIONS",
        [{ kind: "EXCEPTION", id: exc.id, label: exc.exceptionNumber }],
        `${ALERT_SIGNAL_LABELS.EXPIRING_EXCEPTIONS}: ${exc.exceptionNumber}`,
        `Exception expires on ${exc.currentExpirationDate.toISOString().slice(0, 10)} (within ${ctx.expiringWindowDays} days).`,
        "MODERATE",
        { exceptionNumber: exc.exceptionNumber, expirationDate: exc.currentExpirationDate.toISOString().slice(0, 10) },
      ),
    );
  }

  for (const action of ctx.overdueRemediations) {
    out.push(
      candidate(
        "OVERDUE_REMEDIATION",
        [{ kind: "REMEDIATION", id: action.id, label: action.actionNumber }],
        `${ALERT_SIGNAL_LABELS.OVERDUE_REMEDIATION}: ${action.actionNumber}`,
        `Remediation is past its current due date (${action.currentDueDate.toISOString().slice(0, 10)}).`,
        "HIGH",
        { actionNumber: action.actionNumber, currentDueDate: action.currentDueDate.toISOString().slice(0, 10) },
      ),
    );
  }

  for (const signal of ctx.vendorDeteriorationSignals) {
    out.push(
      candidate(
        "VENDOR_DETERIORATION",
        [
          { kind: "VENDOR", id: signal.vendorId, label: signal.vendorNumber },
          { kind: "MONITORING_SIGNAL", id: signal.id, label: signal.signalNumber },
        ],
        `${ALERT_SIGNAL_LABELS.VENDOR_DETERIORATION}: ${signal.vendorNumber}`,
        `Monitoring signal ${signal.signalNumber} reports vendor rating deterioration (${signal.severity}).`,
        signal.severity === "CRITICAL" ? "CRITICAL" : "HIGH",
        { signalNumber: signal.signalNumber, vendorNumber: signal.vendorNumber, severity: signal.severity },
      ),
    );
  }

  for (const signal of ctx.kevExposureSignals) {
    const sources = signal.vendorId
      ? [
          { kind: "MONITORING_SIGNAL" as const, id: signal.id, label: signal.signalNumber },
          { kind: "VENDOR" as const, id: signal.vendorId, label: signal.vendorNumber ?? signal.vendorId },
        ]
      : [{ kind: "MONITORING_SIGNAL" as const, id: signal.id, label: signal.signalNumber }];
    out.push(
      candidate(
        "KEV_EXPOSURE",
        sources,
        `${ALERT_SIGNAL_LABELS.KEV_EXPOSURE}: ${signal.signalNumber}`,
        signal.vendorNumber
          ? `Known exploited vulnerability exposure recorded for vendor ${signal.vendorNumber}.`
          : "Known exploited vulnerability exposure recorded.",
        "HIGH",
        { signalNumber: signal.signalNumber, vendorNumber: signal.vendorNumber },
      ),
    );
  }

  for (const flag of ctx.concentrationFlags) {
    const primaryVendor = flag.vendorNumbers[0];
    out.push(
      candidate(
        "CONCENTRATION",
        primaryVendor
          ? [{ kind: "VENDOR", id: primaryVendor, label: primaryVendor }]
          : [{ kind: "VENDOR", id: flag.providerKey, label: flag.providerLabel }],
        `${ALERT_SIGNAL_LABELS.CONCENTRATION}: ${flag.kind.replaceAll("_", " ").toLowerCase()}`,
        flag.message,
        flag.kind === "SINGLE_POINT_OF_FAILURE" || flag.kind === "NO_VIABLE_ALTERNATIVE" ? "HIGH" : "MODERATE",
        { kind: flag.kind, providerLabel: flag.providerLabel, vendorNumbers: flag.vendorNumbers },
      ),
    );
  }

  for (const gap of ctx.evidenceGaps) {
    out.push(
      candidate(
        "EVIDENCE_GAPS",
        [{ kind: "EXCEPTION", id: gap.exceptionId, label: gap.exceptionNumber }],
        `${ALERT_SIGNAL_LABELS.EVIDENCE_GAPS}: ${gap.exceptionNumber}`,
        `Authorized exception has no linked evidence documents (required kinds not satisfied).`,
        "MODERATE",
        { exceptionNumber: gap.exceptionNumber, missingRoles: gap.missingRoles },
      ),
    );
  }

  for (const group of ctx.repeatedFindingGroups) {
    out.push(
      candidate(
        "REPEATED_FINDINGS",
        [{ kind: group.kind, id: group.targetId, label: group.label }],
        `${ALERT_SIGNAL_LABELS.REPEATED_FINDINGS}: ${group.label}`,
        `${group.findingIds.length} open findings are linked to the same ${group.kind === "CONTROL" ? "control" : "vendor"}.`,
        group.findingIds.length >= 3 ? "HIGH" : "MODERATE",
        { targetKind: group.kind, targetLabel: group.label, openFindingCount: group.findingIds.length },
      ),
    );
  }

  for (const ob of ctx.upcomingObligations) {
    out.push(
      candidate(
        "UPCOMING_OBLIGATIONS",
        [{ kind: "OBLIGATION", id: ob.obligationId, label: ob.title }],
        `${ALERT_SIGNAL_LABELS.UPCOMING_OBLIGATIONS}: ${ob.title}`,
        ob.state === "OVERDUE"
          ? "Regulatory obligation deadline is overdue."
          : `Regulatory obligation deadline is due within 30 days${ob.nextDueOn ? ` (${ob.nextDueOn.toISOString().slice(0, 10)})` : ""}.`,
        ob.state === "OVERDUE" ? "HIGH" : "MODERATE",
        { obligationTitle: ob.title, deadlineState: ob.state, nextDueOn: ob.nextDueOn?.toISOString().slice(0, 10) ?? null },
      ),
    );
  }

  return out;
}