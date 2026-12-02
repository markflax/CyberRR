import "dotenv/config";
import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests run a development server on a dedicated port against the dedicated test
 * database (cyber_risk_test), never the development database. Development sign-in is used,
 * which is why the server runs in development mode: it is refused in production mode.
 */
const PORT = 3100;
const baseURL = `http://localhost:${PORT}`;

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
if (!testDatabaseUrl || !/cyber_risk_test/.test(testDatabaseUrl)) {
  throw new Error("TEST_DATABASE_URL must point at the cyber_risk_test database. Run `npm run db:setup`.");
}

export default defineConfig({
  testDir: "tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  use: { baseURL, trace: "retain-on-failure", screenshot: "only-on-failure" },
  // Set PLAYWRIGHT_CHANNEL=chrome (or msedge) to use an installed browser when the bundled
  // Chromium cannot be downloaded, for example behind a proxy that blocks the Playwright CDN.
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], channel: process.env.PLAYWRIGHT_CHANNEL || undefined } }],
  webServer: {
    // Start from an empty Turbopack development cache. A cache left by an earlier server can put
    // the first page into a rebuild and full-reload loop, so sign-in never completes.
    command: `node -e "require('fs').rmSync('.next/dev',{recursive:true,force:true})" && npx next dev --port ${PORT}`,
    url: `${baseURL}/api/v1/health`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      DATABASE_URL: testDatabaseUrl,
      NEXTAUTH_URL: baseURL,
      AUTH_DEV_LOGIN: "true",
      NODE_USE_SYSTEM_CA: "1",
    },
  },
});
