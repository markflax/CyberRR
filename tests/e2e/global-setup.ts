import { execFileSync } from "node:child_process";
import "dotenv/config";
import { Client } from "pg";

/** Migrates the test database and seeds the fictional demo organization into it once. */
export default async function globalSetup() {
  const appUrl = process.env.TEST_DATABASE_URL;
  const migrationUrl = process.env.TEST_MIGRATION_DATABASE_URL;
  if (!appUrl || !migrationUrl) throw new Error("TEST_DATABASE_URL and TEST_MIGRATION_DATABASE_URL must be set. Run `npm run db:setup`.");
  if (!/cyber_risk_test/.test(appUrl) || !/cyber_risk_test/.test(migrationUrl)) {
    throw new Error("Refusing to run end-to-end tests against a database not named cyber_risk_test.");
  }
  execFileSync("npx", ["prisma", "migrate", "deploy"], {
    env: { ...process.env, MIGRATION_DATABASE_URL: migrationUrl, DATABASE_URL: migrationUrl },
    stdio: "pipe",
  });

  const client = new Client({ connectionString: appUrl });
  await client.connect();
  const demo = await client.query(`SELECT 1 FROM "Organization" WHERE "slug" = 'demo-meridian'`);
  await client.end();
  if (demo.rowCount === 0) {
    execFileSync("npx", ["tsx", "prisma/seed.ts"], { env: { ...process.env, DATABASE_URL: appUrl, NODE_ENV: "test" }, stdio: "pipe" });
  }
}
