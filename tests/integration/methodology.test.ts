import { beforeAll, describe, expect, it } from "vitest";
import type { RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { evaluateAppetiteForRisk } from "@/server/domains/assessment/service";
import {
  decideAppetiteChange,
  decideScoringChange,
  previewAppetiteChange,
  proposeAppetiteChange,
  proposeScoringChange,
} from "@/server/domains/methodology/service";
import { createRisk } from "@/server/domains/risk/service";
import { getActiveScoringDefinition } from "@/server/domains/scoring/repository";
import { DEFAULT_BANDS, DEFAULT_IMPACT_LEVELS, DEFAULT_LIKELIHOOD_LEVELS } from "@/server/domains/scoring/engine";
import { createTestOrg, riskInput } from "./helpers";

type Org = Awaited<ReturnType<typeof createTestOrg>>;

let org: Org;
let manager: RequestContext;
let ciso: RequestContext;
let secondCiso: RequestContext;
let approver: RequestContext;
let analyst: RequestContext;
let sysadmin: RequestContext;
let reader: RequestContext;

beforeAll(async () => {
  org = await createTestOrg("Methodology Org");
  manager = await org.user("manager", ["CYBER_RISK_MANAGER"]);
  ciso = await org.user("ciso", ["CISO"]);
  secondCiso = await org.user("second-ciso", ["CISO"]);
  approver = await org.user("approver", ["RISK_APPROVER"]);
  analyst = await org.user("analyst", ["SECURITY_ANALYST"]);
  sysadmin = await org.user("sysadmin", ["SYSTEM_ADMINISTRATOR"]);
  reader = await org.user("reader", ["READ_ONLY_USER"]);
});

async function expectError(promise: Promise<unknown>, code: string, pattern?: RegExp) {
  await expect(promise).rejects.toMatchObject({ code, ...(pattern ? { message: expect.stringMatching(pattern) } : {}) });
}

const DECISION_RATIONALE = "Reviewed against the residual positions and the board appetite paper.";
const PROPOSAL_RATIONALE = "Proposed after the quarterly review of residual positions.";

function scoringProposal(thresholds = { lowMax: 3, moderateMax: 7, highMax: 11 }) {
  return {
    likelihoodLevels: DEFAULT_LIKELIHOOD_LEVELS,
    impactLevels: DEFAULT_IMPACT_LEVELS,
    thresholds,
    changeSummary: "Tighter thresholds after the quarterly review.",
    rationale: PROPOSAL_RATIONALE,
  };
}

function appetiteProposal(overrides: Record<string, unknown> = {}) {
  return {
    scope: "ENTERPRISE",
    name: "Enterprise cyber risk appetite",
    statement: "The organization retains residual risk up to a score of six without further treatment.",
    appetiteMaxScore: 6,
    toleranceMaxScore: 12,
    changeSummary: "Tighter enterprise appetite agreed by the board.",
    rationale: PROPOSAL_RATIONALE,
    ...overrides,
  };
}

describe("who may propose, preview and decide", () => {
  it("lets the risk manager propose a change, and refuses everyone without the edit permission", async () => {
    await expect(proposeScoringChange(manager, scoringProposal())).resolves.toMatchObject({ version: 2 });
    // Withdraw the pending proposal by rejecting it, so the rest of the suite starts clean.
    const pending = await getDb().scoringModelVersion.findFirstOrThrow({ where: { organizationId: org.organizationId, status: "PENDING_APPROVAL" } });
    await decideScoringChange(ciso, pending.id, { decision: "REJECT", rationale: "Rejected in this test to clear the queue." });

    for (const who of [approver, analyst, sysadmin, reader]) {
      await expectError(proposeScoringChange(who, scoringProposal()), "FORBIDDEN");
      await expectError(proposeAppetiteChange(who, appetiteProposal()), "FORBIDDEN");
      await expectError(previewAppetiteChange(who, appetiteProposal()), "FORBIDDEN");
    }
  });

  it("lets only the CISO approve; a risk manager who proposed cannot approve", async () => {
    const proposed = await proposeScoringChange(manager, scoringProposal());
    await expectError(decideScoringChange(manager, proposed.id, { decision: "APPROVE", rationale: DECISION_RATIONALE }), "FORBIDDEN");
    await expectError(decideScoringChange(approver, proposed.id, { decision: "APPROVE", rationale: DECISION_RATIONALE }), "FORBIDDEN");
    // Still pending: nothing was activated by the refused attempts.
    expect(await getDb().scoringModelVersion.findUniqueOrThrow({ where: { id: proposed.id } })).toMatchObject({ status: "PENDING_APPROVAL", isActive: false });
    await decideScoringChange(ciso, proposed.id, { decision: "REJECT", rationale: "Rejected in this test to clear the queue." });
  });
});

describe("scoring methodology changes", () => {
  it("stores a proposal for review and changes nothing that is in force", async () => {
    const before = await getActiveScoringDefinition(getDb(), org.organizationId);
    const proposed = await proposeScoringChange(manager, scoringProposal());
    const row = await getDb().scoringModelVersion.findUniqueOrThrow({ where: { id: proposed.id }, include: { bands: true } });
    expect(row).toMatchObject({ status: "PENDING_APPROVAL", isActive: false, version: proposed.version, createdById: manager.userId, approvedById: null });
    expect(row.bands).toHaveLength(4);
    expect(await getActiveScoringDefinition(getDb(), org.organizationId)).toEqual(before);
  });

  it("refuses a second proposal while one is awaiting a decision", async () => {
    await expectError(proposeScoringChange(manager, scoringProposal({ lowMax: 2, moderateMax: 8, highMax: 14 })), "WORKFLOW", /already awaiting/);
  });

  it("lets the CISO reject a proposal; a rejected version can never be approved", async () => {
    const pending = await getDb().scoringModelVersion.findFirstOrThrow({ where: { organizationId: org.organizationId, status: "PENDING_APPROVAL" } });
    await expectError(decideScoringChange(ciso, pending.id, { decision: "REJECT", rationale: "short" }), "VALIDATION");
    await expect(decideScoringChange(ciso, pending.id, { decision: "REJECT", rationale: DECISION_RATIONALE })).resolves.toMatchObject({ decision: "REJECTED" });
    const rejected = await getDb().scoringModelVersion.findUniqueOrThrow({ where: { id: pending.id } });
    expect(rejected).toMatchObject({ status: "REJECTED", isActive: false, rejectedById: ciso.userId, decisionRationale: DECISION_RATIONALE });
    await expectError(decideScoringChange(ciso, pending.id, { decision: "APPROVE", rationale: DECISION_RATIONALE }), "WORKFLOW", /no longer awaiting/);
    expect((await getActiveScoringDefinition(getDb(), org.organizationId)).version).toBe(1);
  });

  it("refuses a CISO approving a change the CISO proposed", async () => {
    const proposed = await proposeScoringChange(ciso, scoringProposal({ lowMax: 3, moderateMax: 8, highMax: 13 }));
    await expectError(decideScoringChange(ciso, proposed.id, { decision: "APPROVE", rationale: DECISION_RATIONALE }), "FORBIDDEN", /Segregation of duties/);
    // A different CISO clears the queue; the proposer may not decide their own change.
    await decideScoringChange(secondCiso, proposed.id, { decision: "REJECT", rationale: "Rejected in this test to clear the queue." });
  });

  it("refuses an invalid proposal and writes nothing", async () => {
    const db = getDb();
    const countBefore = await db.scoringModelVersion.count({ where: { organizationId: org.organizationId } });
    await expectError(proposeScoringChange(manager, scoringProposal({ lowMax: 0, moderateMax: 7, highMax: 11 })), "VALIDATION", /not valid/);
    await expectError(proposeScoringChange(manager, scoringProposal({ lowMax: 3, moderateMax: 7, highMax: 25 })), "VALIDATION");
    expect(await db.scoringModelVersion.count({ where: { organizationId: org.organizationId } })).toBe(countBefore);
  });

  it("refuses a proposal that changes nothing", async () => {
    await expectError(proposeScoringChange(manager, scoringProposal({ lowMax: 4, moderateMax: 11, highMax: 19 })), "VALIDATION", /does not change/);
  });

  it("activates an approved version, supersedes the previous one, and keeps exactly one in force", async () => {
    const db = getDb();
    const proposed = await proposeScoringChange(manager, scoringProposal());
    await decideScoringChange(ciso, proposed.id, { decision: "APPROVE", rationale: DECISION_RATIONALE });

    // Rejected proposals keep their version numbers, so the approved one is not necessarily version 2.
    const active = await getActiveScoringDefinition(db, org.organizationId);
    expect(active.version).toBe(proposed.version);
    expect(proposed.version).toBeGreaterThan(1);
    expect(active.bands).toEqual([
      { rating: "LOW", minScore: 1, maxScore: 3 },
      { rating: "MODERATE", minScore: 4, maxScore: 7 },
      { rating: "HIGH", minScore: 8, maxScore: 11 },
      { rating: "CRITICAL", minScore: 12, maxScore: 25 },
    ]);
    const orgRow = await db.organization.findFirstOrThrow({ where: { id: org.organizationId }, select: { activeRiskScoringModelId: true } });
    const versions = await db.scoringModelVersion.findMany({
      where: { organizationId: org.organizationId, scoringModelId: orgRow.activeRiskScoringModelId! },
      orderBy: { version: "asc" },
    });
    expect(versions.filter((v) => v.isActive).map((v) => v.version)).toEqual([proposed.version]);
    expect(versions.find((v) => v.version === 1)).toMatchObject({ status: "SUPERSEDED", isActive: false });
    expect(versions.find((v) => v.version === proposed.version)).toMatchObject({ status: "ACTIVE", approvedById: ciso.userId, createdById: manager.userId });
    expect(DEFAULT_BANDS).toHaveLength(4); // the defaults themselves are untouched

    const audit = await db.auditEvent.findMany({
      where: { organizationId: org.organizationId, recordId: proposed.id },
      orderBy: { occurredAt: "asc" },
      select: { action: true, actorId: true },
    });
    expect(audit.map((a) => a.action)).toEqual(["methodology.version_proposed", "methodology.version_approved"]);
    expect(audit[0]!.actorId).toBe(manager.userId);
    expect(audit[1]!.actorId).toBe(ciso.userId);
  });
});

describe("appetite changes", () => {
  let ransomwareId: string;
  let malwareId: string;
  let enterpriseProposalId: string;
  const riskIds: string[] = [];

  beforeAll(async () => {
    ransomwareId = org.category("Ransomware").id;
    malwareId = org.category("Malware").id;
    // Scored, open risks in Ransomware: the preview reads these. Residual scores are set directly;
    // this test is about the simulation, not about how a residual is reached.
    for (const score of [8, 5, 13]) {
      const risk = await createRisk(manager, riskInput(ransomwareId, { title: `Preview risk scored ${score} for appetite` }));
      await getDb().risk.update({ where: { id: risk.id }, data: { residualScore: score } });
      riskIds.push(risk.id);
    }
  });

  it("proposes an enterprise statement without changing the one in force", async () => {
    const db = getDb();
    const statementsBefore = await db.appetiteStatement.count({ where: { organizationId: org.organizationId } });
    const proposed = await proposeAppetiteChange(manager, appetiteProposal());
    enterpriseProposalId = proposed.id;
    const row = await db.appetiteStatement.findUniqueOrThrow({ where: { id: proposed.id } });
    expect(row).toMatchObject({ status: "PENDING_APPROVAL", isActive: false, categoryId: null, appetiteMaxScore: 6, toleranceMaxScore: 12, createdById: manager.userId });
    expect(await db.appetiteStatement.count({ where: { organizationId: org.organizationId } })).toBe(statementsBefore + 1);
    // Still the bootstrap statement: 8 is within appetite under 9.
    expect(await evaluateAppetiteForRisk(db, org.organizationId, ransomwareId, 8)).toMatchObject({ status: "WITHIN_APPETITE" });
  });

  it("refuses a second enterprise proposal while one awaits a decision, but allows one for a category", async () => {
    await expectError(proposeAppetiteChange(manager, appetiteProposal({ appetiteMaxScore: 5, toleranceMaxScore: 10 })), "WORKFLOW", /already awaiting/);
    const categoryProposal = await proposeAppetiteChange(
      manager,
      appetiteProposal({ scope: ransomwareId, name: "Ransomware appetite", statement: "Ransomware exposure is kept within a score of four.", appetiteMaxScore: 4, toleranceMaxScore: 8 }),
    );
    expect(categoryProposal.version).toBe(1);
    await decideAppetiteChange(ciso, categoryProposal.id, { decision: "REJECT", rationale: "Rejected in this test to keep the scope clean." });
  });

  it("previews the impact as a simulation: it counts visible scored risks and writes nothing", async () => {
    const db = getDb();
    const statementsBefore = await db.appetiteStatement.count({ where: { organizationId: org.organizationId } });
    const preview = await previewAppetiteChange(manager, appetiteProposal());
    expect(preview).toMatchObject({ simulated: true, scope: "All categories (enterprise)", consideredCount: 3, wouldChangeCount: 2 });
    const byScore = (score: number) => preview.changes.find((c) => c.residualScore === score);
    expect(byScore(8)).toMatchObject({ from: "WITHIN_APPETITE", to: "OUTSIDE_APPETITE" });
    expect(byScore(13)).toMatchObject({ from: "OUTSIDE_APPETITE", to: "OUTSIDE_TOLERANCE" });
    expect(byScore(5)).toBeUndefined();
    expect(await db.appetiteStatement.count({ where: { organizationId: org.organizationId } })).toBe(statementsBefore);
    const risks = await db.risk.findMany({ where: { id: { in: riskIds } }, select: { appetiteStatus: true } });
    expect(risks.every((r) => r.appetiteStatus === "NOT_EVALUATED")).toBe(true);
  });

  it("refuses a statement whose tolerance is below its appetite", async () => {
    await expectError(previewAppetiteChange(manager, appetiteProposal({ appetiteMaxScore: 9, toleranceMaxScore: 6 })), "VALIDATION", /Tolerance cannot be below/);
    await expectError(proposeAppetiteChange(manager, appetiteProposal({ appetiteMaxScore: 9, toleranceMaxScore: 6 })), "VALIDATION");
  });

  it("refuses a category that is not in this organization", async () => {
    await expectError(previewAppetiteChange(manager, appetiteProposal({ scope: "not-a-category" })), "VALIDATION", /category/);
  });

  it("refuses a CISO approving their own statement, and makes no change", async () => {
    const proposed = await proposeAppetiteChange(
      ciso,
      appetiteProposal({ scope: malwareId, name: "Malware appetite", statement: "Malware exposure is kept within a score of five.", appetiteMaxScore: 5, toleranceMaxScore: 10 }),
    );
    await expectError(decideAppetiteChange(ciso, proposed.id, { decision: "APPROVE", rationale: DECISION_RATIONALE }), "FORBIDDEN", /Segregation of duties/);
    expect(await getDb().appetiteStatement.findUniqueOrThrow({ where: { id: proposed.id } })).toMatchObject({ status: "PENDING_APPROVAL", isActive: false });
    await decideAppetiteChange(secondCiso, proposed.id, { decision: "REJECT", rationale: "Rejected in this test to keep the scope clean." });
  });

  it("when approved, applies to new evaluations and supersedes the old statement, but leaves recorded positions alone", async () => {
    const db = getDb();
    await decideAppetiteChange(ciso, enterpriseProposalId, { decision: "APPROVE", rationale: DECISION_RATIONALE });

    expect(await evaluateAppetiteForRisk(db, org.organizationId, ransomwareId, 8)).toMatchObject({ status: "OUTSIDE_APPETITE" });
    const statements = await db.appetiteStatement.findMany({
      where: { organizationId: org.organizationId, categoryId: null },
      orderBy: { version: "asc" },
      select: { version: true, status: true, isActive: true, appetiteMaxScore: true },
    });
    expect(statements).toEqual([
      { version: 1, status: "SUPERSEDED", isActive: false, appetiteMaxScore: 9 },
      { version: 2, status: "ACTIVE", isActive: true, appetiteMaxScore: 6 },
    ]);
    const risks = await db.risk.findMany({ where: { id: { in: riskIds } }, select: { appetiteStatus: true } });
    expect(risks.every((r) => r.appetiteStatus === "NOT_EVALUATED")).toBe(true);
  });

  it("a category statement takes precedence for its risks only, and the enterprise statement still governs the rest", async () => {
    const db = getDb();
    const proposed = await proposeAppetiteChange(
      manager,
      appetiteProposal({ scope: ransomwareId, name: "Ransomware appetite", statement: "Ransomware exposure is kept within a score of four.", appetiteMaxScore: 4, toleranceMaxScore: 8 }),
    );
    await decideAppetiteChange(ciso, proposed.id, { decision: "APPROVE", rationale: DECISION_RATIONALE });

    expect(await evaluateAppetiteForRisk(db, org.organizationId, ransomwareId, 9)).toMatchObject({ status: "OUTSIDE_TOLERANCE" });
    expect(await evaluateAppetiteForRisk(db, org.organizationId, malwareId, 9)).toMatchObject({ status: "OUTSIDE_APPETITE" });
  });

  it("cannot be reached by a second active statement or a second pending one in the same scope, even directly in the database", async () => {
    const db = getDb();
    await expect(
      db.appetiteStatement.create({
        data: {
          organizationId: org.organizationId,
          name: "Duplicate enterprise statement",
          statement: "A second statement in force for the same scope must be refused.",
          appetiteMaxScore: 3,
          toleranceMaxScore: 5,
          effectiveFrom: new Date(),
          isActive: true,
          status: "ACTIVE",
        },
      }),
    ).rejects.toThrow(/AppetiteStatement_one_active_per_scope|unique/i);

    const pending = await proposeAppetiteChange(manager, appetiteProposal({ appetiteMaxScore: 4, toleranceMaxScore: 9 }));
    await expect(
      db.appetiteStatement.create({
        data: {
          organizationId: org.organizationId,
          name: "Second pending enterprise statement",
          statement: "A second proposal for the same scope must be refused by the database.",
          appetiteMaxScore: 4,
          toleranceMaxScore: 9,
          effectiveFrom: new Date(),
          isActive: false,
          status: "PENDING_APPROVAL",
        },
      }),
    ).rejects.toThrow(/AppetiteStatement_one_pending_per_scope|unique/i);
    await decideAppetiteChange(ciso, pending.id, { decision: "REJECT", rationale: "Rejected in this test to keep the scope clean." });
  });

  it("a status and its active flag cannot disagree, and the approver of a change cannot be its proposer", async () => {
    const db = getDb();
    await expect(
      db.appetiteStatement.create({
        data: {
          organizationId: org.organizationId,
          categoryId: malwareId,
          name: "Inconsistent statement",
          statement: "This row claims to be in force while marked inactive.",
          appetiteMaxScore: 5,
          toleranceMaxScore: 10,
          effectiveFrom: new Date(),
          isActive: false,
          status: "ACTIVE",
        },
      }),
    ).rejects.toThrow(/AppetiteStatement_active_matches_status|check constraint/i);

    const proposed = await proposeAppetiteChange(
      manager,
      appetiteProposal({ scope: malwareId, name: "Malware appetite", statement: "Malware exposure is kept within a score of five.", appetiteMaxScore: 5, toleranceMaxScore: 10 }),
    );
    await expect(
      db.appetiteStatement.update({
        where: { id: proposed.id },
        data: { status: "ACTIVE", isActive: true, approvedById: manager.userId, approvedAt: new Date(), effectiveFrom: new Date() },
      }),
    ).rejects.toThrow(/AppetiteStatement_approval_segregation_of_duties|check constraint/i);
    await decideAppetiteChange(ciso, proposed.id, { decision: "REJECT", rationale: "Rejected in this test to keep the scope clean." });
  });
});
