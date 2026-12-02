import { execFileSync } from "node:child_process";
import "dotenv/config";

/**
 * Applies all migrations to the dedicated test database before integration tests run.
 * This doubles as migration validation: a migration that fails to apply fails the suite.
 * Tests create their own organizations, so no data reset is required between runs.
 */
export default function setup() {
  const url = process.env.TEST_MIGRATION_DATABASE_URL;
  if (!url || !process.env.TEST_DATABASE_URL) {
    throw new Error("TEST_DATABASE_URL and TEST_MIGRATION_DATABASE_URL must be set. Run `npm run db:setup`.");
  }
  if (!/cyber_risk_test/.test(url)) {
    throw new Error("Refusing to run integration tests against a database not named cyber_risk_test.");
  }
  execFileSync("npx", ["prisma", "migrate", "deploy"], {
    env: { ...process.env, MIGRATION_DATABASE_URL: url, DATABASE_URL: url },
    stdio: "pipe",
  });
}
