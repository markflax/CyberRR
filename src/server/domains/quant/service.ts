import { Prisma } from "@/generated/prisma/client";
import type { QuantInputKind } from "@/generated/prisma/enums";
import { recordAudit } from "@/server/audit/audit";
import {
  can,
  quantVisibilityWhere,
  QUANT_ACCESS_SELECT,
  RISK_ACCESS_SELECT,
  requireOnQuant,
  requirePermission,
  type RequestContext,
} from "@/server/authz/authorize";
import { getDb, type Tx } from "@/server/db";
import { conflict, forbidden, notFound, validation, workflow } from "@/server/errors";
import { allocateIdentifier } from "@/server/domains/ids";
import { findVisibleRiskByNumber } from "@/server/domains/risk/service";
import { parse } from "@/server/validation";
import {
  computeRosiPercent,
  QUANT_DEFAULT_ITERATIONS,
  QUANT_ENGINE_VERSION,
  QUANT_MAX_ITERATIONS,
  roundSignificant,
  runQuantSimulation,
  type QuantInputSample,
} from "./engine";
import {
  addMitigationScenarioSchema,
  approveQuantAnalysisSchema,
  createQuantAnalysisSchema,
  deleteMitigationScenarioSchema,
  returnQuantAnalysisSchema,
  runSimulationSchema,
  saveScenarioInputsSchema,
  submitQuantAnalysisSchema,
  updateQuantAnalysisSchema,
} from "./schemas";

const stale = () => conflict("This analysis was changed by someone else while you were working on it. Reload the page and reapply your changes.");

const ANALYSIS_DETAIL_SELECT = {
  ...QUANT_ACCESS_SELECT,
  id: true,
  analysisNumber: true,
  title: true,
  description: true,
  riskId: true,
  status: true,
  simulationSeed: true,
  iterationCount: true,
  engineVersion: true,
  rowVersion: true,
  createdAt: true,
  submittedAt: true,
  approvedAt: true,
  returnReason: true,
  risk: { select: { id: true, riskNumber: true, title: true, ...RISK_ACCESS_SELECT } },
  scenarios: {
    orderBy: [{ isBaseline: "desc" as const }, { sortOrder: "asc" as const }],
    include: {
      inputs: { orderBy: { inputKind: "asc" as const } },
      results: true,
    },
  },
} satisfies Prisma.QuantAnalysisSelect;

const INPUT_KINDS: QuantInputKind[] = ["THREAT_EVENT_FREQUENCY", "VULNERABILITY", "PRIMARY_LOSS", "SECONDARY_LOSS"];

const DEFAULT_INPUTS: Record<QuantInputKind, Omit<QuantInputSample, "kind">> = {
  THREAT_EVENT_FREQUENCY: { minimum: 2, mostLikely: 5, maximum: 12, distribution: "PERT" },
  VULNERABILITY: { minimum: 0.1, mostLikely: 0.35, maximum: 0.7, distribution: "PERT" },
  PRIMARY_LOSS: { minimum: 500_000, mostLikely: 2_000_000, maximum: 8_000_000, distribution: "PERT" },
  SECONDARY_LOSS: { minimum: 100_000, mostLikely: 500_000, maximum: 2_000_000, distribution: "PERT" },
};

function decimal(n: number): Prisma.Decimal {
  return new Prisma.Decimal(n);
}

function toSample(input: { inputKind: QuantInputKind; minimum: Prisma.Decimal; mostLikely: Prisma.Decimal; maximum: Prisma.Decimal; distribution: QuantInputSample["distribution"] }): QuantInputSample {
  return {
    kind: input.inputKind,
    minimum: Number(input.minimum),
    mostLikely: Number(input.mostLikely),
    maximum: Number(input.maximum),
    distribution: input.distribution,
  };
}

async function ensureEditable(status: string) {
  if (status === "APPROVED") throw workflow("Approved analyses are read-only.");
  if (status === "SUBMITTED") throw workflow("Withdraw the submission or wait for a decision before editing.");
}

async function loadAnalysis(ctx: RequestContext, analysisNumber: string) {
  const row = await getDb().quantAnalysis.findFirst({
    where: { organizationId: ctx.organizationId, analysisNumber },
    select: ANALYSIS_DETAIL_SELECT,
  });
  requireOnQuant(ctx, "quant.view", row);
  return row!;
}

export async function listQuantAnalyses(ctx: RequestContext) {
  requirePermission(ctx, "quant.view");
  const rows = await getDb().quantAnalysis.findMany({
    where: quantVisibilityWhere(ctx),
    orderBy: [{ updatedAt: "desc" }],
    select: {
      id: true,
      analysisNumber: true,
      title: true,
      status: true,
      rowVersion: true,
      updatedAt: true,
      risk: { select: { riskNumber: true, title: true } },
      _count: { select: { scenarios: true } },
    },
  });
  return {
    rows,
    can: {
      manage: can(ctx, "quant.manage"),
      approve: can(ctx, "quant.approve"),
    },
  };
}

export async function getQuantAnalysis(ctx: RequestContext, analysisNumber: string) {
  const analysis = await loadAnalysis(ctx, analysisNumber);
  const org = await getDb().organization.findUnique({ where: { id: ctx.organizationId }, select: { baseCurrency: true } });
  return { analysis, baseCurrency: org?.baseCurrency ?? "USD" };
}

export async function createQuantAnalysis(ctx: RequestContext, raw: unknown) {
  requirePermission(ctx, "quant.manage");
  const input = parse(createQuantAnalysisSchema, raw);
  if (input.iterationCount > QUANT_MAX_ITERATIONS) {
    throw validation(`At most ${QUANT_MAX_ITERATIONS} iterations.`, [{ path: "iterationCount", message: `At most ${QUANT_MAX_ITERATIONS} iterations.` }]);
  }

  let riskId: string | null = null;
  if (input.riskNumber) {
    const risk = await findVisibleRiskByNumber(getDb(), ctx, input.riskNumber);
    if (!risk) throw notFound("Risk");
    riskId = risk.id;
  }

  return getDb().$transaction(async (tx) => {
    const analysisNumber = await allocateIdentifier(tx, ctx.organizationId, "QUANT_ANALYSIS");
    const analysis = await tx.quantAnalysis.create({
      data: {
        organizationId: ctx.organizationId,
        analysisNumber,
        title: input.title,
        description: input.description ?? null,
        riskId,
        iterationCount: input.iterationCount,
        engineVersion: QUANT_ENGINE_VERSION,
        createdById: ctx.userId,
      },
    });
    const baseline = await tx.quantMitigationScenario.create({
      data: {
        organizationId: ctx.organizationId,
        analysisId: analysis.id,
        label: "Current state",
        isBaseline: true,
        sortOrder: 0,
      },
    });
    await tx.quantAnalysisInput.createMany({
      data: INPUT_KINDS.map((kind) => ({
        organizationId: ctx.organizationId,
        analysisId: analysis.id,
        scenarioId: baseline.id,
        inputKind: kind,
        minimum: decimal(DEFAULT_INPUTS[kind].minimum),
        mostLikely: decimal(DEFAULT_INPUTS[kind].mostLikely),
        maximum: decimal(DEFAULT_INPUTS[kind].maximum),
        distribution: DEFAULT_INPUTS[kind].distribution,
        valueBasis: "ESTIMATED" as const,
      })),
    });
    await recordAudit(tx, ctx, {
      action: "quant.analysis_created",
      recordType: "QuantAnalysis",
      recordId: analysis.id,
      recordLabel: analysisNumber,
      newValues: { title: input.title, riskNumber: input.riskNumber ?? null },
    });
    return { analysisNumber };
  });
}

export async function updateQuantAnalysis(ctx: RequestContext, analysisNumber: string, raw: unknown) {
  const input = parse(updateQuantAnalysisSchema, raw);
  return getDb().$transaction(async (tx) => {
    const row = await tx.quantAnalysis.findFirst({
      where: { organizationId: ctx.organizationId, analysisNumber },
      select: { ...QUANT_ACCESS_SELECT, id: true, status: true, title: true, description: true, iterationCount: true, rowVersion: true },
    });
    requireOnQuant(ctx, "quant.manage", row);
    if (!row || row.rowVersion !== input.rowVersion) throw stale();
    await ensureEditable(row.status);
    const updated = await tx.quantAnalysis.update({
      where: { id: row.id },
      data: {
        title: input.title ?? row.title,
        description: input.description === "" ? null : input.description ?? row.description,
        iterationCount: input.iterationCount ?? row.iterationCount,
        rowVersion: { increment: 1 },
      },
    });
    await recordAudit(tx, ctx, {
      action: "quant.analysis_updated",
      recordType: "QuantAnalysis",
      recordId: row.id,
      recordLabel: analysisNumber,
      newValues: { title: updated.title, iterationCount: updated.iterationCount },
    });
    return { rowVersion: updated.rowVersion };
  });
}

export async function saveScenarioInputs(ctx: RequestContext, analysisNumber: string, raw: unknown) {
  const input = parse(saveScenarioInputsSchema, raw);
  return getDb().$transaction(async (tx) => {
    const analysis = await tx.quantAnalysis.findFirst({
      where: { organizationId: ctx.organizationId, analysisNumber },
      select: { ...QUANT_ACCESS_SELECT, id: true, status: true, rowVersion: true },
    });
    requireOnQuant(ctx, "quant.manage", analysis);
    if (!analysis || analysis.rowVersion !== input.rowVersion) throw stale();
    await ensureEditable(analysis.status);
    const scenario = await tx.quantMitigationScenario.findFirst({
      where: { id: input.scenarioId, analysisId: analysis.id, organizationId: ctx.organizationId },
      select: { id: true, isBaseline: true },
    });
    if (!scenario) throw notFound("Scenario");
    for (const item of input.inputs) {
      if (item.minimum > item.mostLikely || item.mostLikely > item.maximum) {
        throw validation("Each input needs minimum ≤ most likely ≤ maximum.", [{ path: "inputs", message: "Each input needs minimum ≤ most likely ≤ maximum." }]);
      }
      if (item.inputKind === "VULNERABILITY" && (item.minimum < 0 || item.maximum > 1)) {
        throw validation("Vulnerability must stay between 0 and 1.", [{ path: "inputs", message: "Vulnerability must stay between 0 and 1." }]);
      }
      await tx.quantAnalysisInput.upsert({
        where: { scenarioId_inputKind: { scenarioId: scenario.id, inputKind: item.inputKind } },
        create: {
          organizationId: ctx.organizationId,
          analysisId: analysis.id,
          scenarioId: scenario.id,
          inputKind: item.inputKind,
          minimum: decimal(item.minimum),
          mostLikely: decimal(item.mostLikely),
          maximum: decimal(item.maximum),
          distribution: item.distribution,
          valueBasis: item.valueBasis,
          sourceNote: item.sourceNote ?? null,
        },
        update: {
          minimum: decimal(item.minimum),
          mostLikely: decimal(item.mostLikely),
          maximum: decimal(item.maximum),
          distribution: item.distribution,
          valueBasis: item.valueBasis,
          sourceNote: item.sourceNote ?? null,
        },
      });
    }
    const bumped = await tx.quantAnalysis.update({
      where: { id: analysis.id },
      data: { rowVersion: { increment: 1 } },
      select: { rowVersion: true },
    });
    await recordAudit(tx, ctx, {
      action: "quant.inputs_saved",
      recordType: "QuantAnalysis",
      recordId: analysis.id,
      recordLabel: analysisNumber,
      newValues: { scenarioId: scenario.id },
    });
    return { rowVersion: bumped.rowVersion };
  });
}

export async function addMitigationScenario(ctx: RequestContext, analysisNumber: string, raw: unknown) {
  const input = parse(addMitigationScenarioSchema, raw);
  return getDb().$transaction(async (tx) => {
    const analysis = await tx.quantAnalysis.findFirst({
      where: { organizationId: ctx.organizationId, analysisNumber },
      select: { ...QUANT_ACCESS_SELECT, id: true, status: true, rowVersion: true },
    });
    requireOnQuant(ctx, "quant.manage", analysis);
    if (!analysis || analysis.rowVersion !== input.rowVersion) throw stale();
    await ensureEditable(analysis.status);
    const count = await tx.quantMitigationScenario.count({ where: { analysisId: analysis.id } });
    const sourceId = input.copyFromScenarioId;
    let templateInputs = await tx.quantAnalysisInput.findMany({ where: { analysisId: analysis.id, scenario: { isBaseline: true } } });
    if (sourceId) {
      templateInputs = await tx.quantAnalysisInput.findMany({ where: { analysisId: analysis.id, scenarioId: sourceId } });
      if (templateInputs.length === 0) throw notFound("Scenario");
    }
    const scenario = await tx.quantMitigationScenario.create({
      data: {
        organizationId: ctx.organizationId,
        analysisId: analysis.id,
        label: input.label,
        description: input.description ?? null,
        mitigationCost: input.mitigationCost != null ? decimal(input.mitigationCost) : null,
        sortOrder: count,
        isBaseline: false,
      },
    });
    await tx.quantAnalysisInput.createMany({
      data: templateInputs.map((i) => ({
        organizationId: ctx.organizationId,
        analysisId: analysis.id,
        scenarioId: scenario.id,
        inputKind: i.inputKind,
        minimum: i.minimum,
        mostLikely: i.mostLikely,
        maximum: i.maximum,
        distribution: i.distribution,
        valueBasis: i.valueBasis,
        sourceNote: i.sourceNote,
      })),
    });
    const bumped = await tx.quantAnalysis.update({
      where: { id: analysis.id },
      data: { rowVersion: { increment: 1 } },
      select: { rowVersion: true },
    });
    await recordAudit(tx, ctx, {
      action: "quant.scenario_added",
      recordType: "QuantAnalysis",
      recordId: analysis.id,
      recordLabel: analysisNumber,
      newValues: { scenarioId: scenario.id, label: input.label },
    });
    return { scenarioId: scenario.id, rowVersion: bumped.rowVersion };
  });
}

export async function deleteMitigationScenario(ctx: RequestContext, analysisNumber: string, raw: unknown) {
  const input = parse(deleteMitigationScenarioSchema, raw);
  return getDb().$transaction(async (tx) => {
    const analysis = await tx.quantAnalysis.findFirst({
      where: { organizationId: ctx.organizationId, analysisNumber },
      select: { ...QUANT_ACCESS_SELECT, id: true, status: true, rowVersion: true },
    });
    requireOnQuant(ctx, "quant.manage", analysis);
    if (!analysis || analysis.rowVersion !== input.rowVersion) throw stale();
    await ensureEditable(analysis.status);
    const scenario = await tx.quantMitigationScenario.findFirst({
      where: { id: input.scenarioId, analysisId: analysis.id },
      select: { id: true, isBaseline: true, label: true },
    });
    if (!scenario) throw notFound("Scenario");
    if (scenario.isBaseline) throw workflow("The current-state scenario cannot be removed.");
    await tx.quantMitigationScenario.delete({ where: { id: scenario.id } });
    const bumped = await tx.quantAnalysis.update({
      where: { id: analysis.id },
      data: { rowVersion: { increment: 1 } },
      select: { rowVersion: true },
    });
    await recordAudit(tx, ctx, {
      action: "quant.scenario_removed",
      recordType: "QuantAnalysis",
      recordId: analysis.id,
      recordLabel: analysisNumber,
      previousValues: { scenarioId: scenario.id, label: scenario.label },
    });
    return { rowVersion: bumped.rowVersion };
  });
}

async function runScenarioSimulations(tx: Tx, ctx: RequestContext, analysisId: string, seed: number, iterations: number) {
  const scenarios = await tx.quantMitigationScenario.findMany({
    where: { analysisId, organizationId: ctx.organizationId },
    include: { inputs: true },
    orderBy: [{ isBaseline: "desc" }, { sortOrder: "asc" }],
  });
  let baselineAle: number | null = null;
  const now = new Date();
  for (const scenario of scenarios) {
    if (scenario.inputs.length !== 4) throw workflow("Every scenario needs all four FAIR inputs before running the simulation.");
    const samples = scenario.inputs.map(toSample);
    const out = runQuantSimulation(samples, { seed, iterations });
    let rosi: number | null = null;
    if (!scenario.isBaseline) {
      if (baselineAle == null) throw new Error("Baseline must be simulated first.");
      const cost = scenario.mitigationCost != null ? Number(scenario.mitigationCost) : 0;
      rosi = computeRosiPercent(baselineAle, out.ale, cost);
    } else {
      baselineAle = out.ale;
    }
    const rounded = {
      meanAnnualLoss: roundSignificant(out.meanAnnualLoss),
      medianAnnualLoss: roundSignificant(out.medianAnnualLoss),
      sle: roundSignificant(out.sle),
      aro: roundSignificant(out.aro, 4),
      ale: roundSignificant(out.ale),
      p90AnnualLoss: roundSignificant(out.p90AnnualLoss),
      p95AnnualLoss: roundSignificant(out.p95AnnualLoss),
      ciLower: roundSignificant(out.ciLower),
      ciUpper: roundSignificant(out.ciUpper),
    };
    const lec = out.lossExceedanceCurve.map((p) => ({
      threshold: roundSignificant(p.threshold),
      exceedanceProbability: roundSignificant(p.exceedanceProbability, 4),
    }));
    const tornado = out.sensitivityTornado.map((t) => ({
      kind: t.kind,
      label: t.label,
      lowAle: roundSignificant(t.lowAle),
      highAle: roundSignificant(t.highAle),
      swing: roundSignificant(t.swing),
    }));
    const resultData = {
      simulationSeed: seed,
      iterationCount: iterations,
      engineVersion: QUANT_ENGINE_VERSION,
      meanAnnualLoss: decimal(rounded.meanAnnualLoss),
      medianAnnualLoss: decimal(rounded.medianAnnualLoss),
      sle: decimal(rounded.sle),
      aro: decimal(rounded.aro),
      ale: decimal(rounded.ale),
      p90AnnualLoss: decimal(rounded.p90AnnualLoss),
      p95AnnualLoss: decimal(rounded.p95AnnualLoss),
      ciLower: decimal(rounded.ciLower),
      ciUpper: decimal(rounded.ciUpper),
      rosiPercent: rosi != null ? decimal(roundSignificant(rosi)) : null,
      lossExceedanceCurve: lec,
      sensitivityTornado: tornado,
      computedAt: now,
    };
    await tx.quantSimulationResult.upsert({
      where: { scenarioId: scenario.id },
      create: {
        organizationId: ctx.organizationId,
        analysisId,
        scenarioId: scenario.id,
        ...resultData,
      },
      update: resultData,
    });
  }
}

export async function runQuantSimulationAction(ctx: RequestContext, analysisNumber: string, raw: unknown) {
  const input = parse(runSimulationSchema, raw);
  return getDb().$transaction(async (tx) => {
    const analysis = await tx.quantAnalysis.findFirst({
      where: { organizationId: ctx.organizationId, analysisNumber },
      select: { ...QUANT_ACCESS_SELECT, id: true, status: true, iterationCount: true, simulationSeed: true, rowVersion: true },
    });
    requireOnQuant(ctx, "quant.manage", analysis);
    if (!analysis || analysis.rowVersion !== input.rowVersion) throw stale();
    await ensureEditable(analysis.status);
    const seed = input.seed ?? analysis.simulationSeed ?? Math.floor(Math.random() * 2_147_483_647);
    const iterations = analysis.iterationCount ?? QUANT_DEFAULT_ITERATIONS;
    if (iterations > QUANT_MAX_ITERATIONS) throw forbidden();
    await runScenarioSimulations(tx, ctx, analysis.id, seed, iterations);
    const updated = await tx.quantAnalysis.update({
      where: { id: analysis.id },
      data: { simulationSeed: seed, rowVersion: { increment: 1 } },
      select: { rowVersion: true },
    });
    await recordAudit(tx, ctx, {
      action: "quant.simulation_run",
      recordType: "QuantAnalysis",
      recordId: analysis.id,
      recordLabel: analysisNumber,
      newValues: { seed, iterations, engineVersion: QUANT_ENGINE_VERSION },
    });
    return { rowVersion: updated.rowVersion, seed };
  });
}

export async function submitQuantAnalysis(ctx: RequestContext, analysisNumber: string, raw: unknown) {
  const input = parse(submitQuantAnalysisSchema, raw);
  return getDb().$transaction(async (tx) => {
    const analysis = await tx.quantAnalysis.findFirst({
      where: { organizationId: ctx.organizationId, analysisNumber },
      select: { ...QUANT_ACCESS_SELECT, id: true, status: true, rowVersion: true },
    });
    requireOnQuant(ctx, "quant.manage", analysis);
    if (!analysis || analysis.rowVersion !== input.rowVersion) throw stale();
    if (analysis.status !== "DRAFT" && analysis.status !== "RETURNED") throw workflow("Only a draft or returned analysis can be submitted.");
    const resultCount = await tx.quantSimulationResult.count({ where: { analysisId: analysis.id } });
    if (resultCount === 0) throw workflow("Run the Monte Carlo simulation before submitting.");
    const now = new Date();
    const updated = await tx.quantAnalysis.update({
      where: { id: analysis.id },
      data: {
        status: "SUBMITTED",
        submittedById: ctx.userId,
        submittedAt: now,
        returnedById: null,
        returnedAt: null,
        returnReason: null,
        rowVersion: { increment: 1 },
      },
    });
    await recordAudit(tx, ctx, {
      action: "quant.analysis_submitted",
      recordType: "QuantAnalysis",
      recordId: analysis.id,
      recordLabel: analysisNumber,
    });
    return { rowVersion: updated.rowVersion };
  });
}

export async function approveQuantAnalysis(ctx: RequestContext, analysisNumber: string, raw: unknown) {
  const input = parse(approveQuantAnalysisSchema, raw);
  return getDb().$transaction(async (tx) => {
    const analysis = await tx.quantAnalysis.findFirst({
      where: { organizationId: ctx.organizationId, analysisNumber },
      select: { ...QUANT_ACCESS_SELECT, id: true, status: true, rowVersion: true, submittedById: true },
    });
    requireOnQuant(ctx, "quant.approve", analysis);
    if (!analysis || analysis.rowVersion !== input.rowVersion) throw stale();
    if (analysis.status !== "SUBMITTED") throw workflow("Only a submitted analysis can be approved.");
    if (analysis.submittedById === ctx.userId || analysis.createdById === ctx.userId) {
      throw workflow("The approver must be someone other than the creator and submitter.");
    }
    const now = new Date();
    const updated = await tx.quantAnalysis.update({
      where: { id: analysis.id },
      data: {
        status: "APPROVED",
        approvedById: ctx.userId,
        approvedAt: now,
        rowVersion: { increment: 1 },
      },
    });
    await recordAudit(tx, ctx, {
      action: "quant.analysis_approved",
      recordType: "QuantAnalysis",
      recordId: analysis.id,
      recordLabel: analysisNumber,
    });
    return { rowVersion: updated.rowVersion };
  });
}

export async function returnQuantAnalysis(ctx: RequestContext, analysisNumber: string, raw: unknown) {
  const input = parse(returnQuantAnalysisSchema, raw);
  return getDb().$transaction(async (tx) => {
    const analysis = await tx.quantAnalysis.findFirst({
      where: { organizationId: ctx.organizationId, analysisNumber },
      select: { ...QUANT_ACCESS_SELECT, id: true, status: true, rowVersion: true },
    });
    requireOnQuant(ctx, "quant.approve", analysis);
    if (!analysis || analysis.rowVersion !== input.rowVersion) throw stale();
    if (analysis.status !== "SUBMITTED") throw workflow("Only a submitted analysis can be returned.");
    const now = new Date();
    const updated = await tx.quantAnalysis.update({
      where: { id: analysis.id },
      data: {
        status: "RETURNED",
        returnedById: ctx.userId,
        returnedAt: now,
        returnReason: input.reason,
        rowVersion: { increment: 1 },
      },
    });
    await recordAudit(tx, ctx, {
      action: "quant.analysis_returned",
      recordType: "QuantAnalysis",
      recordId: analysis.id,
      recordLabel: analysisNumber,
      newValues: { reason: input.reason },
    });
    return { rowVersion: updated.rowVersion };
  });
}