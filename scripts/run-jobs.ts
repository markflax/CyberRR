/**
 * Runs the scheduled jobs once (G6, ADR-027). Start it from an external scheduler, for example
 * every 15 minutes from cron or a systemd timer:
 *
 *   npm run jobs:run                       every job, every organization
 *   npm run jobs:run -- --job reminders    one job
 *   npm run jobs:run -- --job assessment_schedules    recurring assessment materialization
 *   npm run jobs:run -- --job integration_sync        inbound connector synchronization
 *   npm run jobs:run -- --org acme         one organization, by slug (repeatable)
 *
 * Safe to run at any time and as often as wanted: runs of a job wait for each other (PostgreSQL
 * advisory lock) and a repeated run creates no duplicate notifications. It acts as the service
 * identity "scheduler" and never as a person. Exit code 0 when every organization's run
 * succeeded, 1 when any failed, 2 when the command could not run.
 *
 * It runs against DATABASE_URL as the runtime role and refuses a database whose protections are
 * missing. It sends nothing off the machine unless email or Teams delivery has been enabled.
 */
import "dotenv/config";
import { getDb } from "@/server/db";
import { assertDatabaseProtections } from "@/server/db-protections";
import { JOB_KEYS, runJob, type JobKey } from "@/server/jobs/runner";

function args(name: string): string[] {
  const out: string[] = [];
  process.argv.forEach((a, i) => {
    const v = process.argv[i + 1];
    if (a === `--${name}` && v && !v.startsWith("--")) out.push(v);
  });
  return out;
}

async function main(): Promise<number> {
  const requested = args("job");
  const unknown = requested.filter((j) => !(JOB_KEYS as readonly string[]).includes(j));
  if (unknown.length > 0) throw new Error(`Unknown job ${unknown.join(", ")}. Jobs: ${JOB_KEYS.join(", ")}.`);
  const jobs = (requested.length > 0 ? requested : [...JOB_KEYS]) as JobKey[];
  const db = getDb();
  await assertDatabaseProtections();
  const slugs = args("org");
  let organizationIds: string[] | undefined;
  if (slugs.length > 0) {
    const orgs = await db.organization.findMany({ where: { slug: { in: slugs } }, select: { id: true, slug: true } });
    const missing = slugs.filter((s) => !orgs.some((o) => o.slug === s));
    if (missing.length > 0) throw new Error(`No organization with slug ${missing.join(", ")}.`);
    organizationIds = orgs.map((o) => o.id);
  }
  let failed = 0;
  for (const job of jobs) {
    const results = await runJob(job, { organizationIds, log: (line) => console.log(line) });
    failed += results.filter((r) => r.status === "FAILED").length;
  }
  return failed > 0 ? 1 : 0;
}

main()
  .then(async (code) => {
    await getDb().$disconnect();
    process.exit(code);
  })
  .catch(async (e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    await getDb()
      .$disconnect()
      .catch(() => undefined);
    process.exit(2);
  });
