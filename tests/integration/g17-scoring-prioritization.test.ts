import { beforeAll, describe, expect, it } from "vitest";
import type { RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import {
  decidePrioritizationChange,
  proposePrioritizationChange,
} from "@/server/domains/assessment-config/service";
import { startAssessment } from "@/server/domains/assessment/service";
import { createControl } from "@/server/domains/control/service";
import { createRisk, identifyRisk } from "@/server/domains/risk/service";
import { asMigrator, reapplyFrom, rollBackTo } from "./migrations";
import { createTestOrg, riskInput } from "./helpers";

let org: Awaited<ReturnType<typeof createTestOrg>>;
let manager: RequestContext;
let ciso: RequestContext;
let assessor: RequestContext;
let owner: RequestContext;

beforeAll(async () => {
  org = await createTestOrg("G17 Org");
  manager = await org.user("g17-manager", ["CYBER_RISK_MANAGER"]);
  ciso = await org.user("g17-ciso", ["CISO"]);
  assessor = await org.user("g17-assessor", ["RISK_ASSESSOR"]);
  owner = await org.user("g17-owner", ["BUSINESS_RISK_OWNER"]);
});

const RATIONALE = "Reviewed against the register and treatment backlog for this test.";

describe("prioritization governance", () => {
  it("refuses the proposer as approver", async () => {
    const proposed = await proposePrioritizationChange(manager, {
      weights: { riskVelocity: 20 },
      changeSummary: "Emphasize velocity for the quarterly planning cycle.",
      rationale: "Velocity drove more incidents than residual score alone last quarter.",
    });
    await expect(
      decidePrioritizationChange(manager, proposed.id, { decision: "APPROVE", rationale: RATIONALE }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await decidePrioritizationChange(ciso, proposed.id, { decision: "REJECT", rationale: "Rejected to clear the queue in this test." });
  });
});

describe("assessments keep their scoring version", () => {
  it("records the methodology version at start and does not recalculate when weights change", async () => {
    const risk = await createRisk(manager, riskInput(org.category("Ransomware").id, { ownerId: owner.userId }));
    await identifyRisk(manager, risk.id);
    await createControl(manager, { name: "Backup monitoring", nature: "DETECTIVE" });
    const assessment = await startAssessment(assessor, risk.id);
    const versionAtStart = assessment.scoringModelVersionId;
    const beforeWeights = await getDb().prioritizationRuleVersion.findFirst({ where: { organizationId: org.organizationId, isActive: true } });
    const proposal = await proposePrioritizationChange(manager, {
      weights: { riskVelocity: 35 },
      changeSummary: "Raise velocity weight after tabletop exercise.",
      rationale: "Tabletop showed fast-moving ransomware scenarios need earlier treatment.",
    });
    await decidePrioritizationChange(ciso, proposal.id, { decision: "APPROVE", rationale: RATIONALE });
    const row = await getDb().riskAssessment.findUniqueOrThrow({ where: { id: assessment.id } });
    expect(row.scoringModelVersionId).toBe(versionAtStart);
    expect(beforeWeights?.id).not.toBe((await getDb().prioritizationRuleVersion.findFirst({ where: { organizationId: org.organizationId, isActive: true } }))?.id);
  });
});

describe("record preservation for g17 migration", () => {
  it("rolls back and reapplies without losing risk rows", async () => {
    await asMigrator(async (client) => {
      await client.query("BEGIN");
      const before = await client.query(`SELECT COUNT(*)::int AS c FROM "Risk"`);
      await rollBackTo(client, "20261220000100_g17_scoring_factors_prioritization");
      await reapplyFrom(client, "20261220000100_g17_scoring_factors_prioritization");
      const after = await client.query(`SELECT COUNT(*)::int AS c FROM "Risk"`);
      expect(after.rows[0].c).toBe(before.rows[0].c);
      await client.query("ROLLBACK");
    });
  });
});