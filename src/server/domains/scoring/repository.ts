import type { Db, Tx } from "@/server/db";
import { notFound, workflow } from "@/server/errors";
import { validateDefinition, type ScoringDefinition } from "./engine";

const INCLUDE = { scoringModel: true, levels: true, bands: true } as const;

type VersionRow = Awaited<ReturnType<typeof fetchVersion>>;

function fetchVersion(db: Db | Tx, where: { id: string } | { organizationId: string; isActive: true }) {
  return db.scoringModelVersion.findFirst({ where, include: INCLUDE, orderBy: { effectiveFrom: "desc" } });
}

function toDefinition(row: NonNullable<VersionRow>): ScoringDefinition {
  const levels = (kind: "LIKELIHOOD" | "IMPACT") =>
    row.levels
      .filter((l) => l.kind === kind)
      .sort((a, b) => a.value - b.value)
      .map((l) => ({ value: l.value, label: l.label, definition: l.definition }));
  return {
    versionId: row.id,
    modelName: row.scoringModel.name,
    version: row.version,
    calculationRule: row.calculationRule,
    impactAggregation: row.impactAggregation,
    likelihoodLevels: levels("LIKELIHOOD"),
    impactLevels: levels("IMPACT"),
    bands: row.bands
      .sort((a, b) => a.minScore - b.minScore)
      .map((b) => ({ rating: b.rating, minScore: b.minScore, maxScore: b.maxScore })),
  };
}

/** The exact methodology version an assessment was, or is being, scored with. */
export async function loadScoringDefinition(
  db: Db | Tx,
  organizationId: string,
  versionId: string,
): Promise<ScoringDefinition> {
  const row = await fetchVersion(db, { id: versionId });
  if (!row || row.organizationId !== organizationId) throw notFound("Scoring methodology version");
  return toDefinition(row);
}

/** The methodology version new assessments must use (M11: the organization's selected scoring model). */
export async function getActiveScoringDefinition(db: Db | Tx, organizationId: string): Promise<ScoringDefinition> {
  const org = await db.organization.findFirst({
    where: { id: organizationId },
    select: { activeRiskScoringModelId: true },
  });
  if (!org?.activeRiskScoringModelId) {
    throw workflow("No active scoring model is configured for this organization.");
  }
  const row = await db.scoringModelVersion.findFirst({
    where: { scoringModelId: org.activeRiskScoringModelId, organizationId, isActive: true },
    include: INCLUDE,
    orderBy: { effectiveFrom: "desc" },
  });
  if (!row) throw workflow("The active scoring model has no approved methodology version.");
  const def = toDefinition(row);
  const problems = validateDefinition(def);
  if (problems.length > 0) {
    throw workflow(`The active scoring methodology is invalid: ${problems.join(" ")}`);
  }
  return def;
}
