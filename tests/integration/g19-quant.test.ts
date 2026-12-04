import { beforeAll, describe, expect, it } from "vitest";
import type { RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import {
  addMitigationScenario,
  approveQuantAnalysis,
  createQuantAnalysis,
  runQuantSimulationAction,
  saveScenarioInputs,
  submitQuantAnalysis,
  updateQuantAnalysis,
} from "@/server/domains/quant/service";
import { QUANT_MAX_ITERATIONS } from "@/server/domains/quant/engine";
import { createTestOrg } from "./helpers";

let org: Awaited<ReturnType<typeof createTestOrg>>;
let assessor: RequestContext;
let approver: RequestContext;

beforeAll(async () => {
  org = await createTestOrg("G19 quant org");
  assessor = await org.user("Quant assessor", ["RISK_ASSESSOR"]);
  approver = await org.user("Quant approver", ["RISK_APPROVER"]);
});

const fourInputs = () =>
  (["THREAT_EVENT_FREQUENCY", "VULNERABILITY", "PRIMARY_LOSS", "SECONDARY_LOSS"] as const).map((inputKind) => ({
    inputKind,
    minimum: inputKind === "VULNERABILITY" ? 0.1 : inputKind === "THREAT_EVENT_FREQUENCY" ? 1 : 100_000,
    mostLikely: inputKind === "VULNERABILITY" ? 0.3 : inputKind === "THREAT_EVENT_FREQUENCY" ? 3 : 500_000,
    maximum: inputKind === "VULNERABILITY" ? 0.5 : inputKind === "THREAT_EVENT_FREQUENCY" ? 6 : 2_000_000,
    distribution: "PERT" as const,
    valueBasis: "ESTIMATED" as const,
  }));

describe("G19 quantitative analysis", () => {
  it("refuses iteration counts above the cap at create", async () => {
    await expect(
      createQuantAnalysis(assessor, { title: "Too many iterations", iterationCount: QUANT_MAX_ITERATIONS + 1 }),
    ).rejects.toThrow();
  });

  it("becomes read-only after approval", async () => {
    const created = await createQuantAnalysis(assessor, { title: "Approval lock test" });
    const detail = await getDb().quantAnalysis.findFirstOrThrow({
      where: { organizationId: assessor.organizationId, analysisNumber: created.analysisNumber },
      include: { scenarios: { where: { isBaseline: true }, include: { inputs: true } } },
    });
    const baseline = detail.scenarios[0]!;
    await saveScenarioInputs(assessor, created.analysisNumber, {
      rowVersion: detail.rowVersion,
      scenarioId: baseline.id,
      inputs: fourInputs(),
    });
    let rowVersion = (await getDb().quantAnalysis.findFirstOrThrow({ where: { id: detail.id }, select: { rowVersion: true } })).rowVersion;
    await addMitigationScenario(assessor, created.analysisNumber, {
      rowVersion,
      label: "Add controls",
      mitigationCost: 50_000,
    });
    rowVersion += 1;
    const mit = await getDb().quantMitigationScenario.findFirstOrThrow({
      where: { analysisId: detail.id, isBaseline: false },
      select: { id: true },
    });
    await saveScenarioInputs(assessor, created.analysisNumber, {
      rowVersion,
      scenarioId: mit.id,
      inputs: fourInputs().map((i) => (i.inputKind === "VULNERABILITY" ? { ...i, mostLikely: 0.15, maximum: 0.35 } : i)),
    });
    rowVersion += 1;
    await runQuantSimulationAction(assessor, created.analysisNumber, { rowVersion, seed: 123 });
    rowVersion += 1;
    await submitQuantAnalysis(assessor, created.analysisNumber, { rowVersion });
    rowVersion += 1;
    await approveQuantAnalysis(approver, created.analysisNumber, { rowVersion });
    await expect(updateQuantAnalysis(assessor, created.analysisNumber, { rowVersion: rowVersion + 1, title: "Changed" })).rejects.toThrow(
      /read-only/i,
    );
  });

  it("stores reproducible results for the recorded seed", async () => {
    const created = await createQuantAnalysis(assessor, { title: "Seed check", iterationCount: 1500 });
    const detail = await getDb().quantAnalysis.findFirstOrThrow({
      where: { organizationId: assessor.organizationId, analysisNumber: created.analysisNumber },
      include: { scenarios: { where: { isBaseline: true } } },
    });
    await saveScenarioInputs(assessor, created.analysisNumber, {
      rowVersion: detail.rowVersion,
      scenarioId: detail.scenarios[0]!.id,
      inputs: fourInputs(),
    });
    const afterSave = await getDb().quantAnalysis.findFirstOrThrow({ where: { id: detail.id }, select: { rowVersion: true, id: true } });
    await runQuantSimulationAction(assessor, created.analysisNumber, { rowVersion: afterSave.rowVersion, seed: 999 });
    const result = await getDb().quantSimulationResult.findFirstOrThrow({ where: { analysisId: afterSave.id } });
    expect(result.simulationSeed).toBe(999);
    expect(result.iterationCount).toBe(1500);
    expect(Number(result.ale)).toBeGreaterThan(0);
  });
});