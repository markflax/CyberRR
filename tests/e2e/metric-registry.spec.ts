import { expect, test, type Page } from "@playwright/test";

/**
 * Metric registry, through the browser (plan G8): clicking a figure on the exception overview or
 * the executive dashboard opens the register showing the same number of rows, with and without
 * global filters; a filter that does not apply to a figure says so; unavailable metrics are listed
 * as unavailable. Reads only, so the test can run again on the same database.
 */

async function signInAs(page: Page, name: string) {
  await page.goto("/login");
  const persona = page.getByLabel("Sign in as demonstration persona");
  const value = await persona.locator("option", { hasText: name }).getAttribute("value");
  await persona.selectOption(value!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
}

const rows = (n: number, noun: [string, string]) => `${n} ${n === 1 ? noun[0] : noun[1]}`;
const EXCEPTIONS: [string, string] = ["exception", "exceptions"];
const RISKS: [string, string] = ["risk", "risks"];

async function tileValue(page: Page, key: string): Promise<number> {
  return Number(await page.locator(`[data-metric="${key}"] [data-metric-value]`).innerText());
}

/** Opens a count tile and checks the register shows the same number of rows. */
async function drillDown(page: Page, path: string, key: string, noun: [string, string]) {
  const value = await tileValue(page, key);
  await page.locator(`[data-metric="${key}"]`).click();
  await page.waitForURL(`**${path}**`);
  await expect(page.getByTestId("result-count")).toHaveText(rows(value, noun));
  return value;
}

test("each exception overview figure opens the register with the same number of rows", async ({ page }) => {
  await signInAs(page, "Marcus Oyelaran");
  await page.goto("/exceptions/register");
  await page.getByRole("navigation", { name: "Exceptions sections" }).getByRole("link", { name: "Overview", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Exception Overview" })).toBeVisible();
  await expect(page.getByText(/metric definitions [0-9a-f]{12}/)).toBeVisible();

  for (const key of ["activeExceptions", "pendingRequests", "expiredUnresolved", "criticalResidual"]) {
    await drillDown(page, "/exceptions/register", key, EXCEPTIONS);
    await page.goBack();
  }

  // A ratio shows its numerator and denominator, and each opens its own rows.
  const tile = page.locator('[data-metric-tile="renewalRate"]');
  for (const part of ["numerator", "denominator"]) {
    const link = tile.locator(`[data-metric-part="${part}"]`);
    const count = Number(await link.getAttribute("data-count"));
    await link.click();
    await page.waitForURL("**/exceptions/register?**");
    await expect(page.getByTestId("result-count")).toHaveText(rows(count, EXCEPTIONS));
    await page.goBack();
  }

  // A chart bar opens the register filtered to the records it counts.
  const bar = page.locator('[data-chart="by-status"] a[data-chart-point]').first();
  const barValue = Number(await bar.getAttribute("data-chart-value"));
  expect(barValue).toBeGreaterThan(0);
  await bar.click();
  await page.waitForURL("**/exceptions/register?**");
  await expect(page.getByTestId("result-count")).toHaveText(rows(barValue, EXCEPTIONS));
  await page.goBack();

  // The same figures are available as a table.
  await page.locator('[data-chart="by-status"]').getByText("Show as a table").click();
  await expect(page.locator('[data-chart="by-status"] table')).toBeVisible();

  // Unavailable metrics are listed as unavailable, never as zero.
  await expect(page.locator("[data-unavailable-metrics]").getByText("Compensating control failures")).toBeVisible();
  await expect(page.locator("[data-unavailable-metrics]").getByText(/Unavailable, not zero/).first()).toBeVisible();
});

test("global filters narrow the overview and the drill-down alike, and say where they do not apply", async ({ page }) => {
  await signInAs(page, "Marcus Oyelaran");
  await page.goto("/exceptions/overview");
  const form = page.locator("[data-global-filters]");
  await form.getByLabel("Severity (residual)").selectOption("HIGH");
  await form.getByLabel("Period").selectOption("last365");
  await form.getByRole("button", { name: "Apply filters" }).click();
  await page.waitForURL("**/exceptions/overview?**severity=HIGH**");
  await expect(form.getByText(/Filtered by/)).toBeVisible();

  // A figure defined by its own severity does not take the filter, and says so.
  await expect(page.locator('[data-metric-tile="criticalResidual"] [data-metric-not-applied]')).toContainText("Severity not applied");
  await expect(page.locator('[data-metric-tile="activeExceptions"] [data-metric-not-applied]')).toContainText("Date range not applied");

  await drillDown(page, "/exceptions/register", "activeExceptions", EXCEPTIONS);
  expect(page.url()).toContain("residualRating=HIGH");
  expect(page.url()).toContain("validity=valid");
});

test("the executive dashboard applies global filters to its figures and drill-downs", async ({ page }) => {
  await signInAs(page, "Marcus Oyelaran");
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { level: 1, name: "Risk Posture" })).toBeVisible();
  await page.getByRole("button", { name: "Filters" }).click();
  const form = page.locator("[data-global-filters]");
  // Every dashboard figure is a position today, so no date controls are offered.
  await expect(form.getByLabel("Period")).toHaveCount(0);

  const unit = form.getByLabel("Business unit");
  const first = await unit.locator("option").nth(1).getAttribute("value");
  await unit.selectOption(first!);
  await form.getByRole("button", { name: "Apply filters" }).click();
  await page.waitForURL("**/dashboard?**businessUnitId=**");
  await drillDown(page, "/risks", "activeRisks", RISKS);
  expect(page.url()).toContain(`businessUnitId=${first}`);

  // A date range in the address is reported as not applied rather than ignored.
  await page.goto("/dashboard?period=last30");
  await expect(form.locator("[data-filters-not-applied]")).toContainText("Date range not applied");
  await drillDown(page, "/risks", "highResidual", RISKS);
});
