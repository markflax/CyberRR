/**
 * Builds the FICTIONAL demonstration organization (see `seed.ts`). Exported so that the metric
 * reconciliation test (ADR-029) can check every registered metric against a copy of the demo
 * data under its own slug and e-mail domain.
 */
import { randomUUID } from "node:crypto";
import type { RequestContext } from "@/server/authz/authorize";
import { bootstrapOrganization } from "@/server/bootstrap/organization";
import type { Db } from "@/server/db";
import { decideApproval, saveAssessmentDraft, startAssessment, submitAssessment } from "@/server/domains/assessment/service";
import { addControlApplicability, addControlCompensation, createControl, setControlDesignation } from "@/server/domains/control/service";
import { assignOwner, createRisk, identifyRisk } from "@/server/domains/risk/service";
import { seedDemoEvidence } from "./demo-evidence";
import { seedDemoExceptions } from "./demo-exceptions";
import { seedDemoInventory } from "./demo-inventory";
import { seedDemoControlTests } from "./demo-control-tests";
import { seedDemoFindings } from "./demo-findings";
import { seedDemoFrameworks } from "./demo-frameworks";
import { seedDemoPolicies } from "./demo-policies";
import { seedDemoSoa } from "./demo-soa";
import { seedDemoAssessmentTemplates } from "./demo-assessment-templates";
import { seedDemoEngagementAssessments } from "./demo-engagement-assessments";
import { BUSINESS_UNITS, CONTROLS, DEMO_ORG, LEGAL_ENTITIES, PEOPLE, REGIONS, RISKS, emailOf as personEmail, type DemoPerson, type DemoRisk } from "./demo-data";

const EFFECTIVENESS = { E: "EFFECTIVE", P: "PARTIALLY_EFFECTIVE", I: "INEFFECTIVE", N: "NOT_TESTED", X: "INSUFFICIENT_EVIDENCE" } as const;
const ENTITY_FOR_REGION: Record<string, string> = {
  "United States": "Meridian Event Technologies Inc.",
  Canada: "Meridian Event Technologies Canada Ltd.",
  EMEA: "Meridian Event Technologies EMEA Ltd.",
  APAC: "Meridian Event Technologies APAC Pte. Ltd.",
};

const day = (offsetDays: number) => new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);

function must<T>(value: T | undefined | null, what: string): T {
  if (value === undefined || value === null) throw new Error(`Demo data is inconsistent: ${what}`);
  return value;
}

export async function seedDemoOrganization(db: Db, org: { name: string; slug: string; emailDomain?: string } = DEMO_ORG) {
  const emailOf = (p: DemoPerson) => personEmail(p, org.emailDomain);
  const boot = await bootstrapOrganization(db, { name: org.name, slug: org.slug, isDemo: true });
  const organizationId = boot.organization.id;

  // Organization hierarchy
  const regions = new Map<string, string>();
  for (const name of REGIONS) regions.set(name, (await db.region.create({ data: { organizationId, name } })).id);
  const entities = new Map<string, string>();
  for (const e of LEGAL_ENTITIES) entities.set(e.name, (await db.legalEntity.create({ data: { organizationId, ...e } })).id);
  const units = new Map<string, string>();
  for (const name of BUSINESS_UNITS) units.set(name, (await db.businessUnit.create({ data: { organizationId, name } })).id);

  // Personas
  const people = new Map<string, RequestContext>();
  for (const p of PEOPLE) {
    const user = await db.user.create({
      data: { organizationId, email: emailOf(p), name: p.name, title: p.title, roles: { create: p.roles.map((role) => ({ organizationId, role })) } },
    });
    people.set(p.key, { userId: user.id, organizationId, roles: p.roles, scope: null, name: user.name, email: user.email, correlationId: `seed-${randomUUID()}` });
  }
  const as = (key: string) => must(people.get(key), `unknown person "${key}"`);
  const marcus = as("marcus");

  // The default methodology and appetite statement are recorded as approved by the demo CISO.
  await db.scoringModelVersion.update({ where: { id: boot.scoringVersion.id }, data: { approvedById: as("dana").userId, approvedAt: new Date() } });
  await db.appetiteStatement.update({ where: { id: boot.appetite.id }, data: { approvedById: as("dana").userId } });

  // Controls library
  const controls = new Map<string, string>();
  for (const c of CONTROLS) {
    const created = await createControl(marcus, {
      name: c.name,
      objective: c.objective,
      nature: c.nature,
      automation: c.automation,
      implementationStatus: c.status ?? "IMPLEMENTED",
      ownerId: c.owner ? as(c.owner).userId : "",
      domain: c.domain ?? "",
      controlType: c.controlType ?? "",
      frequency: c.frequency ?? "",
      operatorId: c.operator ? as(c.operator).userId : "",
    });
    controls.set(c.key, created.id);
  }
  const controlId = (key: string) => must(controls.get(key), `unknown control "${key}"`);
  // Designations are made by the CISO; the rest are left not recorded.
  const designations: [string, "YES" | "NO" | "NOT_RECORDED", "YES" | "NO" | "NOT_RECORDED"][] = [
    ["C1", "YES", "NO"],
    ["C2", "YES", "NOT_RECORDED"],
    ["C3", "YES", "NOT_RECORDED"],
    ["C15", "YES", "YES"],
    ["C17", "YES", "YES"],
  ];
  for (const [key, keyControl, soxRelevant] of designations) {
    await setControlDesignation(as("dana"), controlId(key), { keyControl, soxRelevant, rationale: "Designated in the annual control library review (demo data).", rowVersion: 1 });
  }
  const unit = (name: string) => ({ scopeType: "BUSINESS_UNIT", targetId: must(units.get(name), `unknown business unit "${name}"`) });
  await addControlApplicability(marcus, controlId("C15"), unit("Finance"));
  await addControlApplicability(marcus, controlId("C17"), unit("Finance"));
  await addControlApplicability(marcus, controlId("C7"), unit("Venue Operations"));
  await addControlApplicability(marcus, controlId("C1"), { scopeType: "LEGAL_ENTITY", targetId: must(entities.get("Meridian Event Technologies Inc."), "unknown legal entity") });
  await addControlCompensation(marcus, controlId("C18"), {
    compensatingControlId: controlId("C6"),
    rationale: "Until pipeline checks cover every repository, monthly scanning and patching finds the defects they would miss (demo data).",
  });
  const evidenceOf = (key: string) => must(CONTROLS.find((c) => c.key === key), `unknown control "${key}"`).evidence;

  const controlRows = (spec: string | undefined) =>
    (spec ?? "")
      .split(" ")
      .filter(Boolean)
      .map((item) => {
        const [key, codes] = item.split(":") as [string, string];
        const design = EFFECTIVENESS[codes[0] as keyof typeof EFFECTIVENESS];
        const operating = EFFECTIVENESS[codes[1] as keyof typeof EFFECTIVENESS];
        const asserted = [design, operating].some((s) => s === "EFFECTIVE" || s === "PARTIALLY_EFFECTIVE");
        return {
          controlId: must(controls.get(key), `unknown control "${key}"`),
          designEffectiveness: must(design, `effectiveness code in "${item}"`),
          operatingEffectiveness: must(operating, `effectiveness code in "${item}"`),
          evidenceReference: asserted ? evidenceOf(key) : null,
        };
      });

  const category = (name: string) => must(boot.categories.find((c) => c.name === name), `unknown category "${name}"`).id;
  const counts: Record<string, number> = {};
  const riskIds = new Map<string, string>();

  for (const r of RISKS) {
    counts[r.state] = (counts[r.state] ?? 0) + 1;
    const creator = r.byAnalyst ? as("priya") : marcus;
    const ownerId = r.owner ? as(r.owner).userId : undefined;
    const risk = await createRisk(creator, {
      title: r.title,
      threatOrCondition: r.threat,
      riskEvent: r.event,
      affectedAssetOrProcess: r.asset,
      businessConsequence: r.consequence,
      categoryId: category(r.category),
      dateIdentified: day(-r.identifiedDaysAgo),
      classification: r.classification ?? "INTERNAL",
      regionId: must(regions.get(r.region), `unknown region "${r.region}"`),
      businessUnitId: must(units.get(r.bu), `unknown business unit "${r.bu}"`),
      legalEntityId: entities.get(must(ENTITY_FOR_REGION[r.region], `no legal entity for "${r.region}"`)),
      securityRiskManagerId: marcus.userId,
      // An analyst may not assign another person as owner; the risk manager does so below.
      ownerId: r.byAnalyst ? undefined : ownerId,
    });
    riskIds.set(r.title, risk.id);
    if (r.state === "noowner") continue;
    if (r.byAnalyst && ownerId) await assignOwner(marcus, risk.id, { ownerId, rationale: "Accountable for the affected business area." });
    await identifyRisk(marcus, risk.id);
    if (r.state === "unassessed") continue;

    // Restricted records are above the assessor's clearance, so the risk manager assesses them.
    const assessor = r.classification === "RESTRICTED" ? marcus : r.byAnalyst ? as("priya") : as("tomasz");
    await assess(r, risk.id, assessor, r.state, {});
    if (r.reassess && r.state === "approved") {
      await assess(r, risk.id, assessor, "approved", r.reassess);
      counts.reassessed = (counts.reassessed ?? 0) + 1;
    }
  }

  async function assess(r: DemoRisk, riskId: string, assessor: RequestContext, state: DemoRisk["state"], override: Partial<NonNullable<DemoRisk["reassess"]>>) {
    const draft = await startAssessment(assessor, riskId);
    const inherent = {
      rowVersion: draft.rowVersion,
      scenario: `${r.threat.charAt(0).toUpperCase()}${r.threat.slice(1)} could lead to ${r.event}, affecting ${r.asset}.`,
      affectedContext: `${r.asset.charAt(0).toUpperCase()}${r.asset.slice(1)} (${r.bu}, ${r.region}).`,
      threats: r.threat,
      inherentLikelihood: must(r.il, `inherent likelihood for "${r.title}"`),
      inherentLikelihoodRationale: must(r.likelihoodWhy, `likelihood rationale for "${r.title}"`),
      inherentImpactRatings: must(r.impacts, `impact ratings for "${r.title}"`)
        .split(" ")
        .map((pair) => {
          const [dimension, level] = pair.split(":");
          return { dimension, level: Number(level) };
        }),
      inherentImpactRationale: `Without controls, the expected outcome is ${r.consequence}.`,
    };
    if (state === "draft") {
      await saveAssessmentDraft(assessor, draft.id, { ...inherent, wizardStep: 6 });
      return;
    }

    const rl = override.rl ?? must(r.rl, `residual likelihood for "${r.title}"`);
    const ri = override.ri ?? must(r.ri, `residual impact for "${r.title}"`);
    const residualScore = rl * ri;
    const strategy = must(r.strategy, `strategy for "${r.title}"`);
    const treated = strategy !== "ACCEPT";
    const saved = await saveAssessmentDraft(assessor, draft.id, {
      ...inherent,
      wizardStep: 13,
      controls: controlRows(override.controls ?? r.controls),
      residualLikelihood: rl,
      residualImpact: ri,
      residualRationale: override.residualWhy ?? must(r.residualWhy, `residual rationale for "${r.title}"`),
      treatmentStrategy: strategy,
      treatmentRationale: must(r.strategyWhy, `strategy rationale for "${r.title}"`),
      treatmentAction: treated ? must(r.action, `treatment action for "${r.title}"`) : null,
      treatmentOwnerId: treated ? as(must(r.treatmentOwner, `treatment owner for "${r.title}"`)).userId : null,
      treatmentTargetDate: treated ? day(must(r.treatmentDays, `treatment date for "${r.title}"`)) : null,
      targetLikelihood: treated ? (override.tl ?? must(r.tl, `target likelihood for "${r.title}"`)) : null,
      targetImpact: treated ? (override.ti ?? must(r.ti, `target impact for "${r.title}"`)) : null,
      targetRationale: treated ? `Estimate of exposure once the planned action is complete: ${r.action}` : null,
      confidence: (override.controls ?? r.controls) ? "MEDIUM" : "LOW",
      assumptions: "Demonstration data: the scenario, ratings and evidence references are fictional.",
      evidenceSummary: (override.controls ?? r.controls) ? "Control evidence as referenced against each control (fictional)." : "No control evidence was available.",
      rationale: `${override.residualWhy ?? r.residualWhy} ${r.strategyWhy}`,
      nextAssessmentDate: day(residualScore >= 12 ? 90 : residualScore >= 5 ? 180 : 365),
    });
    await submitAssessment(assessor, saved.id);
    if (state === "pending") return;

    const approval = must(await db.approvalRequest.findFirst({ where: { assessmentId: saved.id, status: "PENDING" } }), `pending approval for "${r.title}"`);
    if (state === "returned") {
      await decideApproval(as("helen"), approval.id, { decision: "REJECT", rationale: "Returned: confirm the number of affected laptops and attach the device inventory before resubmitting." });
      return;
    }
    // Critical or outside-tolerance results (score 15 or more under the default appetite) require the CISO.
    const approver = residualScore >= 15 ? as("dana") : as("helen");
    await decideApproval(approver, approval.id, { decision: "APPROVE", rationale: "Assessment is supported by the evidence referenced." });
  }

  const exceptionCounts = await seedDemoExceptions(db, organizationId, as, { controls, units, regions });
  const inventory = await seedDemoInventory(as, { units, riskIds });
  const evidence = await seedDemoEvidence(db, as, { controls });
  const policies = await seedDemoPolicies(db, as, { controls });
  const frameworks = await seedDemoFrameworks(db, as, { controls });
  const findings = await seedDemoFindings(db, as, { controls });
  const controlTests = await seedDemoControlTests(db, as, { controls });
  const soa = await seedDemoSoa(db, as, { controls, riskIds });
  const assessmentTemplateId = await seedDemoAssessmentTemplates(db, as);
  await db.$transaction((tx) => seedDemoEngagementAssessments(tx, as("marcus"), assessmentTemplateId));

  return { organizationId, people, emailOf, counts, exceptionCounts, inventory, evidence, policies, frameworks, findings, controlTests, soa, assessmentTemplateId };
}
