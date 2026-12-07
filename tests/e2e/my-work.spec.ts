import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { ensurePrimaryNavExpanded, openSettingsLink, primaryNav } from "./helpers/navigation";

/**
 * My Work, notifications and the scheduler through the browser (G6). A risk manager submits a
 * standard; the scheduled reminders job runs (as an external scheduler would start it); the
 * compliance manager sees the approval in My Work and a notification behind the bell, opens it and
 * it is marked read. The job's run is visible to an administrator and attributed to the system in
 * the audit history. A policy manager asks read-only users to acknowledge a policy and one does;
 * an approver plans and revokes a delegation of their policy approvals.
 */

async function signInAs(page: Page, name: string) {
  await page.goto("/login");
  const persona = page.getByLabel("Sign in as demonstration persona", { exact: true });
  const value = await persona.locator("option", { hasText: name }).getAttribute("value");
  await persona.selectOption(value!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL("**/dashboard");
}

async function signOut(page: Page) {
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL("**/login**");
}

const isoDay = (offsetDays: number) => new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);

/** Runs the reminders job against the test database, as `npm run jobs:run` would from cron. */
function runReminders() {
  const url = process.env.TEST_DATABASE_URL;
  if (!url || !/cyber_risk_test/.test(url)) throw new Error("TEST_DATABASE_URL must point at cyber_risk_test.");
  return execFileSync("npx", ["tsx", "scripts/run-jobs.ts", "--job", "reminders", "--org", "demo-meridian"], {
    env: {
      ...process.env,
      DATABASE_URL: url,
      NODE_ENV: "test",
      NOTIFY_EMAIL_ENABLED: "false",
      NOTIFY_TEAMS_ENABLED: "false",
      // Match playwright.config webServer; unset defaults to risk+exception only in modules.ts.
      ENABLED_MODULES: process.env.ENABLED_MODULES ?? "all",
    },
    encoding: "utf8",
  });
}

test("a submitted policy approval appears in the approver's My Work with a notification", async ({ page }) => {
  test.setTimeout(240_000);
  const title = `E2E Mobile Device Standard ${Date.now()}`;

  await signInAs(page, "Marcus Oyelaran");
  await page.goto("/policies");
  await page.getByRole("link", { name: "New policy document" }).click();
  await page.waitForURL("**/policies/new");
  await page.getByLabel(/^Title/).fill(title);
  await page.getByLabel(/^Document type/).selectOption({ label: "Standard" });
  await page.getByLabel(/^Owner/).selectOption({ label: "Sam Okafor (Identity and Access Lead)" });
  await page.getByRole("button", { name: "Create policy document" }).click();
  await page.waitForURL(/\/policies\/POL-\d{4}-\d{4,}\?tab=versions$/);
  const policyNumber = new URL(page.url()).pathname.split("/").at(-1)!;
  await page.getByLabel("Policy text", { exact: true }).fill("## Scope\n\nCorporate data on mobile devices is held only in the managed work profile.");
  await page.getByLabel("Effective date", { exact: true }).fill(isoDay(2));
  await page.getByLabel("Next review date", { exact: true }).fill(isoDay(367));
  await page.getByLabel("Approval authority", { exact: true }).selectOption({ label: "Risk Approver" });
  await page.getByLabel("Audience", { exact: true }).fill("Everyone with a managed mobile device");
  await page.getByRole("button", { name: "Save draft" }).click();
  await page.waitForURL(new RegExp(`/policies/${policyNumber}\\?tab=versions&saved=draft$`));
  await page.getByRole("button", { name: "Submit for approval" }).click();
  await expect(page.getByRole("region", { name: "Approval run for version 1" })).toBeVisible();
  await signOut(page);

  // ── Before the job runs, My Work already lists the approval: it is read live, not from the job
  await signInAs(page, "Andre Dubois");
  await page.goto("/workspace");
  await expect(page.getByRole("heading", { level: 1, name: "My Work" })).toBeVisible();
  await expect(page.getByTestId("policy-approvals").locator(`tr[data-policy-approval="${policyNumber}"]`)).toHaveCount(1);
  await signOut(page);

  // ── The scheduler runs; running it again creates nothing new
  expect(runReminders()).toMatch(/reminders demo-meridian: SUCCEEDED/);
  expect(runReminders()).toMatch(/reminders demo-meridian: SUCCEEDED created 0 notification/);

  // ── The approver sees the bell badge and the notification, opens it, and it is marked read
  await signInAs(page, "Andre Dubois");
  const bell = page.getByTestId("notification-bell");
  await expect(page.getByTestId("notification-badge")).toBeVisible();
  await expect(bell).toHaveAttribute("aria-label", /Notifications, \d+ unread/);
  await page.goto("/workspace");
  const reminder = `Approval waiting: ${policyNumber} v1`;
  await expect(page.getByTestId("my-notifications").getByRole("link", { name: reminder })).toBeVisible();

  await bell.click();
  await page.waitForURL("**/notifications");
  const before = Number((await page.getByTestId("unread-count").innerText()).split(" ")[0]);
  await page.getByTestId("notification-list").getByRole("link", { name: reminder }).click();
  await page.waitForURL(new RegExp(`/policies/${policyNumber}\\?tab=versions$`));
  await expect(page.getByRole("form", { name: `Compliance review for ${policyNumber}` })).toBeVisible();
  await page.goto("/notifications");
  await expect(page.getByTestId("unread-count")).toHaveText(`${before - 1} unread`);
  await expect(page.getByTestId("notification-list").getByRole("link", { name: reminder })).toHaveCount(0);
  await page.goto("/notifications?show=all");
  await expect(page.getByTestId("notification-list").getByRole("link", { name: reminder })).toBeVisible();
  await signOut(page);

  // ── An administrator sees the run; the audit history attributes it to the system, not a person
  await signInAs(page, "Alex Novak");
  await openSettingsLink(page, "Scheduled Jobs");
  await expect(page.getByRole("heading", { level: 1, name: "Scheduled Jobs" })).toBeVisible();
  await expect(page.getByTestId("job-runs").locator('tr[data-job-run="SUCCEEDED"]').first()).toBeVisible();
  await signOut(page);

  await signInAs(page, "Dana Whitfield");
  await page.goto("/audit?actorType=SYSTEM&action=job.");
  const row = page.getByRole("row").filter({ has: page.getByRole("cell", { name: "job.run_completed", exact: true }) }).first();
  await expect(row).toContainText("System (scheduler)");
  await expect(row.getByText("System", { exact: true })).toBeVisible();
  await signOut(page);

  // ── Someone without job.view is not offered the page
  await signInAs(page, "Jamie Park");
  await ensurePrimaryNavExpanded(page);
  await expect(primaryNav(page).getByRole("link", { name: "Scheduled Jobs", exact: true })).toHaveCount(0);
  await expect(page.getByTestId("notification-bell")).toBeVisible();
});

test("a policy manager asks read-only users to acknowledge a policy, and one acknowledges it once", async ({ page }) => {
  await signInAs(page, "Marcus Oyelaran");
  await page.goto(`/policies?q=${encodeURIComponent("Information Security Policy (demo)")}`);
  await page.getByRole("link", { name: /^POL-\d{4}-\d{4}$/ }).first().click();
  await page.waitForURL(/\/policies\/POL-\d{4}-\d{4}/);
  const policyNumber = new URL(page.url()).pathname.split("/").pop()!;
  const acknowledgement = page.getByTestId("policy-acknowledgement");

  // The test database persists between runs: the seed's campaign, or the one an earlier run
  // launched, is open and must be closed before another can be requested.
  const stillOpen = acknowledgement.locator('li[data-campaign="open"]');
  if ((await stillOpen.count()) > 0) {
    await stillOpen.getByRole("button", { name: "Close campaign" }).click();
    const close = page.getByRole("form", { name: "Close the acknowledgement campaign" });
    await close.getByLabel("Reason for closing").fill("Replaced by a campaign for read-only users (e2e).");
    await close.getByRole("button", { name: "Close campaign" }).click();
    await expect(stillOpen).toHaveCount(0);
  }

  const launch = page.getByRole("form", { name: "Request acknowledgement" });
  await launch.getByLabel(/^Read.only user$/i).check();
  await launch.getByLabel("Due date *").fill(isoDay(14));
  await launch.getByRole("button", { name: "Request acknowledgement" }).click();
  await page.waitForURL(/saved=campaign/);
  await expect(acknowledgement.locator('li[data-campaign="open"]')).toContainText(/0 of [1-9]\d* acknowledged/);
  await expect(acknowledgement.locator('li[data-campaign="open"]')).toContainText("Jamie Park");
  await signOut(page);

  await signInAs(page, "Jamie Park");
  await page.goto("/workspace#acknowledgements");
  const panel = page.getByTestId("my-acknowledgements");
  const row = panel.locator(`tr[data-acknowledgement="${policyNumber}"]`);
  await expect(row).toHaveCount(1);
  await row.getByRole("button", { name: new RegExp(`^Acknowledge ${policyNumber} v\\d+$`) }).click();
  await expect(panel.locator(`tr[data-acknowledgement="${policyNumber}"]`)).toHaveCount(0);

  await page.goto(`/policies/${policyNumber}`);
  await expect(page.getByTestId("policy-acknowledgement")).toContainText("You acknowledged it on");
  await expect(page.getByRole("button", { name: /^Acknowledge / })).toHaveCount(0);
  await expect(page.getByRole("form", { name: "Request acknowledgement" })).toHaveCount(0);
  await expect(page.getByText("Not yet acknowledged:")).toHaveCount(0);
  await signOut(page);

  // The manager sees progress and who is outstanding
  await signInAs(page, "Marcus Oyelaran");
  await page.goto(`/policies/${policyNumber}`);
  const campaign = page.getByTestId("policy-acknowledgement").locator('li[data-campaign="open"]');
  await expect(campaign).toContainText(/[1-9]\d* of [1-9]\d* acknowledged/);
  await expect(campaign).not.toContainText("Jamie Park");
});

test("an approver plans a delegation of their policy approvals and revokes it", async ({ page }) => {
  await signInAs(page, "Helen Ashby");
  await page.goto("/workspace#delegations");
  const panel = page.getByTestId("my-delegations");
  await expect(panel.locator('tr[data-delegation="Dana Whitfield"]').filter({ hasText: "Planned leave" })).toContainText("Upcoming");
  // Earlier runs leave revoked delegations behind; a per-run reason tells this run's apart.
  const reason = `Conference travel (e2e ${Date.now()}).`;

  const form = page.getByRole("form", { name: "Delegate my policy approvals" });
  await form.getByLabel("Delegate to *").selectOption({ label: "Dana Whitfield, Chief Information Security Officer" });
  await form.getByLabel("First day *").fill(isoDay(70));
  await form.getByLabel("Last day *").fill(isoDay(60));
  await form.getByLabel("Reason *").fill(reason);
  await form.getByRole("button", { name: "Delegate policy approvals" }).click();
  await expect(form.getByText("The last day must be on or after the first day.").first()).toBeVisible();

  await form.getByLabel("First day *").fill(isoDay(70));
  await form.getByLabel("Last day *").fill(isoDay(72));
  await form.getByRole("button", { name: "Delegate policy approvals" }).click();
  await page.waitForURL(/delegation=created/);
  const created = page.getByTestId("my-delegations").locator("tr").filter({ hasText: reason });
  await expect(created).toContainText("Upcoming");

  await created.getByRole("button", { name: "Revoke" }).click();
  const revoke = page.getByRole("form", { name: "Revoke the delegation with Dana Whitfield" });
  await revoke.getByLabel("Reason for revoking").fill("Travel cancelled (e2e).");
  await revoke.getByRole("button", { name: "Revoke delegation" }).click();
  await expect(created).toContainText("Revoked");
  await expect(created).toContainText("Travel cancelled (e2e).");
});
