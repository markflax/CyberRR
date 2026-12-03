import { requirePermission, type RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";

/**
 * What the scheduler has done for the caller's organization (G6, ADR-027): the installed jobs and
 * their recent runs with outcome and counts. Read-only; runs are started by `npm run jobs:run` from
 * an external scheduler, never from the interface.
 */
export async function listJobRuns(ctx: RequestContext, take = 50) {
  requirePermission(ctx, "job.view");
  const db = getDb();
  const [jobs, runs] = await Promise.all([
    db.job.findMany({ orderBy: { key: "asc" }, select: { key: true, label: true, description: true, enabled: true } }),
    db.jobRun.findMany({
      where: { organizationId: ctx.organizationId },
      orderBy: { startedAt: "desc" },
      take,
      select: { id: true, jobKey: true, status: true, startedAt: true, finishedAt: true, asOf: true, summary: true, errorMessage: true },
    }),
  ]);
  const lastSucceeded = new Map<string, Date>();
  for (const r of runs) if (r.status === "SUCCEEDED" && !lastSucceeded.has(r.jobKey)) lastSucceeded.set(r.jobKey, r.startedAt);
  return {
    jobs: jobs.map((j) => ({ ...j, lastSucceededAt: lastSucceeded.get(j.key) ?? null })),
    runs: runs.map((r) => ({ ...r, created: createdCount(r.summary), people: peopleCount(r.summary) })),
  };
}

function record(v: unknown): Record<string, unknown> | null {
  return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function createdCount(summary: unknown): number | null {
  const created = record(record(summary)?.created);
  if (!created) return null;
  return Object.values(created).reduce<number>((a, b) => a + (typeof b === "number" ? b : 0), 0);
}

function peopleCount(summary: unknown): number | null {
  const people = record(summary)?.people;
  return typeof people === "number" ? people : null;
}
