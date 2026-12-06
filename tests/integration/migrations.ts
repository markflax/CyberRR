import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "pg";

/**
 * Rolling back a migration means first rolling back every later one, newest first, and then
 * re-applying them oldest first, as an operator would. Each step runs on the migration role inside
 * the caller's transaction, which the caller rolls back.
 */

const root = process.cwd();
const MIGRATIONS_DIR = join(root, "prisma/migrations");
const ROLLBACK_DIR = join(root, "prisma/rollback");

/** Migrations that are left applied when a later rollback runs, because PostgreSQL cannot drop an enum value. */
const KEPT_ON_ROLLBACK = new Set([
  "20261207000000_inventory_enums",
  "20261208000000_evidence_subject_enums",
  "20261209000000_policy_enums",
  "20261213000000_framework_enums",
  "20261214000000_findings_remediation_enums",
  "20261215000000_control_testing_enums",
  "20261216000000_soa_enums",
  "20261217000000_assessment_template_enums",
  "20261218000000_assessment_engagement_enums",
  "20261219000000_finding_proposed_enums",
  "20261220000000_g17_enums",
  "20261221000000_g18_enums",
  "20261222000000_g19_enums",
  "20261223000000_g20_enums",
  "20261224000000_g21_enums",
  "20261225000000_g22_enums",
  "20261226000000_g23_enums",
  "20261227000000_g24_enums",
  "20261228000000_g25_enums",
  "20261229000000_g26_enums",
  "20261230000000_g27_enums",
  "20261231010000_g30_enums",
  "20270102000000_g31_enums",
]);

const statements = (path: string) =>
  readFileSync(path, "utf8")
    .split("\n")
    .filter((line) => !/^\s*(BEGIN|COMMIT);\s*$/.test(line))
    .join("\n");

/** The migrations rolled back to undo `target`, newest first. Fails if one of them has no rollback script. */
export function rollbackChain(target: string): string[] {
  const migrations = readdirSync(MIGRATIONS_DIR, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort();
  if (!migrations.includes(target)) throw new Error(`Unknown migration ${target}`);
  const rollbacks = new Set(readdirSync(ROLLBACK_DIR).map((f) => f.replace(/\.sql$/, "")));
  const chain = migrations.filter((m) => m >= target && !KEPT_ON_ROLLBACK.has(m));
  const missing = chain.filter((m) => !rollbacks.has(m));
  if (missing.length > 0) throw new Error(`No rollback script for ${missing.join(", ")}`);
  return chain.reverse();
}

export async function rollBackTo(client: Client, target: string): Promise<void> {
  for (const name of rollbackChain(target)) await client.query(statements(join(ROLLBACK_DIR, `${name}.sql`)));
}

export async function reapplyFrom(client: Client, target: string): Promise<void> {
  for (const name of [...rollbackChain(target)].reverse()) await client.query(statements(join(MIGRATIONS_DIR, name, "migration.sql")));
}

export async function asMigrator<T>(run: (client: Client) => Promise<T>): Promise<T> {
  const client = new Client({ connectionString: process.env.TEST_MIGRATION_DATABASE_URL });
  await client.connect();
  try {
    return await run(client);
  } finally {
    await client.end();
  }
}
