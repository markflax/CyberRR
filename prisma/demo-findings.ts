/**
 * DEMONSTRATION FINDINGS AND REMEDIATION (G11). Fictional, labelled as demo.
 *
 * Recorded through the domain services as the personas: the cyber risk manager records the
 * findings and plans the actions, the control owners do the work and report completion, and the
 * compliance manager, who neither owns nor reported the work, validates it. One finding is closed
 * after its only action is validated, one has an action in progress with a dependent action
 * waiting for it, one is still open without actions, and one active exception has a remediation
 * plan. No risk is proposed: proposing is a person's decision, shown in the browser tests.
 */
import type { Db } from "@/server/db";
import type { RequestContext } from "@/server/authz/authorize";
import { closeFinding, createFinding, linkFinding } from "@/server/domains/finding/service";
import { addRemediationDependency, createRemediationAction, progressRemediation } from "@/server/domains/remediation/service";
import { isoDay } from "@/server/validation";

export async function seedDemoFindings(db: Db, as: (key: string) => RequestContext, refs: { controls: Map<string, string> }) {
  const now = new Date();
  const day = (offset: number) => isoDay(new Date(now.getTime() + offset * 86_400_000));
  const lead = as("marcus");
  const org = lead.organizationId;
  const controlCode = async (key: string) => {
    const id = refs.controls.get(key);
    const c = id ? await db.control.findFirst({ where: { id, organizationId: org }, select: { controlCode: true } }) : null;
    if (!c) throw new Error(`demo control ${key} not found`);
    return c.controlCode;
  };
  const rowVersion = async (actionId: string) => (await db.remediationAction.findUniqueOrThrow({ where: { id: actionId }, select: { rowVersion: true } })).rowVersion;
  const counts = { findings: 0, closed: 0, actions: 0, validated: 0, exceptionPlans: 0 };

  const mfa = await createFinding(lead, {
    title: "Ticketing admin console accepts password-only sign-in (demo)",
    description: "The internal audit sample found that the ticketing platform's administration console is outside the conditional access policy, so administrators can sign in with a password alone (fictional).",
    source: "AUDIT",
    sourceReference: "IA-2026-07, observation 3 (demo)",
    severity: "HIGH",
    rootCause: "The console was onboarded before the conditional access policy was extended to third-party admin portals (demo).",
    businessImpact: "A stolen administrator password could be used to alter or cancel event inventory (demo).",
    recommendation: "Bring the console under conditional access with phishing-resistant MFA (demo).",
    ownerId: as("sam").userId,
    identifiedOn: day(-14),
    targetDate: day(45),
  });
  await linkFinding(lead, mfa.id, { targetType: "CONTROL", reference: await controlCode("C1"), rationale: "The finding is a gap in this control's coverage (demo)." });
  const sso = await createRemediationAction(lead, { findingId: mfa.id }, { title: "Federate the ticketing admin console with the identity provider (demo)", ownerId: as("sam").userId, dueDate: day(21), estimatedCost: 4000, estimatedRiskReduction: "Removes password-only sign-in for console administrators (demo estimate)." });
  const policy = await createRemediationAction(lead, { findingId: mfa.id }, { title: "Extend the conditional access policy to the console (demo)", ownerId: as("sam").userId, dueDate: day(35) });
  await addRemediationDependency(lead, policy.id, { dependsOn: sso.actionNumber });
  await progressRemediation(as("sam"), sso.id, { action: "START", rowVersion: await rowVersion(sso.id) });
  counts.findings += 1;
  counts.actions += 2;

  const review = await createFinding(lead, {
    title: "Quarterly access review for the finance system not evidenced (demo)",
    description: "The control test for the last quarter found no signed access review for the finance system, although the review was scheduled (fictional).",
    source: "CONTROL_TEST",
    kind: "DEFICIENCY",
    severity: "MODERATE",
    rootCause: "The reviewer changed roles and the review was not reassigned (demo).",
    recommendation: "Perform and sign the review, and name a deputy reviewer (demo).",
    ownerId: as("sam").userId,
    identifiedOn: day(-30),
    targetDate: day(10),
  });
  await linkFinding(lead, review.id, { targetType: "CONTROL", reference: await controlCode("C10") });
  const redo = await createRemediationAction(lead, { findingId: review.id }, { title: "Complete and sign the finance system access review (demo)", ownerId: as("sam").userId, dueDate: day(7) });
  await progressRemediation(as("sam"), redo.id, { action: "START", rowVersion: await rowVersion(redo.id) });
  await progressRemediation(as("sam"), redo.id, { action: "COMPLETE", rowVersion: await rowVersion(redo.id), summary: "Review performed with the finance controller; two leavers removed (demo).", evidence: "Signed review record AR-FIN-Q2 (demo)" });
  await progressRemediation(as("andre"), redo.id, { action: "VALIDATE", rowVersion: await rowVersion(redo.id), rationale: "Signed review checked against the access export (demo)." });
  const closing = await db.finding.findUniqueOrThrow({ where: { id: review.id }, select: { rowVersion: true } });
  await closeFinding(lead, review.id, { rowVersion: closing.rowVersion, rationale: "The review was completed and validated (demo)." });
  counts.findings += 1;
  counts.closed += 1;
  counts.actions += 1;
  counts.validated += 1;

  await createFinding(lead, {
    title: "Event photo storage bucket allows public listing (demo)",
    description: "Cloud posture monitoring reported that a storage bucket used for event photography allows anonymous listing of objects (fictional).",
    source: "MONITORING",
    sourceReference: "CSPM alert 4471 (demo)",
    severity: "MODERATE",
    ownerId: as("lucia").userId,
    identifiedOn: day(-2),
  });
  counts.findings += 1;

  const exception = await db.exception.findFirst({ where: { organizationId: org, status: "ACTIVE" }, orderBy: { exceptionNumber: "asc" }, select: { id: true } });
  if (exception) {
    await createRemediationAction(lead, { exceptionId: exception.id }, { title: "Replace the legacy system covered by this exception (demo)", ownerId: as("ben").userId, dueDate: day(60), estimatedCost: 25000, estimatedRiskReduction: "Ends the deviation once the legacy system is retired (demo estimate)." });
    counts.exceptionPlans += 1;
    counts.actions += 1;
  }
  return counts;
}
