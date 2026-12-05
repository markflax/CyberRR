import { expect, test, type Page } from "@playwright/test";

/**
 * Position snapshots, through the browser: a risk manager captures the current position, sees it
 * recorded with the register's figures, compares it with the current register, and cannot reuse
 * the label. A read-only user has no navigation entry and is refused the page.
 */

async function signInAs(page: Page, name: string) {
  await page.goto("/login");
  const persona = page.getByLabel("Sign in as demonstration persona");
  const value = await persona.locator("option", { hasText: name }).getAttribute("value");
  await persona.selectOption(value!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
}

test("a risk manager captures a snapshot, reads it back and compares it with the current register", async ({ page }) => {
  const stamp = Date.now();
  const label = `E2E snapshot ${stamp}`;

  await signInAs(page, "Marcus Oyelaran");
  await expect(page.getByRole("link", { name: "Position Snapshots" })).toBeVisible();
  await page.getByRole("link", { name: "Position Snapshots" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Position Snapshots" })).toBeVisible();

  const dashboardOpen = await (async () => {
    await page.goto("/dashboard");
    const value = await page.locator('[data-metric="activeRisks"] [data-metric-value]').first().innerText();
    return Number(value);
  })();

  await page.goto("/snapshots");
  await page.getByLabel("Label", { exact: true }).fill(label);
  await page.getByRole("button", { name: "Capture snapshot" }).click();
  await expect(page.getByText(`Captured "${label}"`)).toBeVisible();

  // The same label is refused and nothing new is recorded.
  await page.getByLabel("Label", { exact: true }).fill(label);
  await page.getByRole("button", { name: "Capture snapshot" }).click();
  await expect(page.getByText(/already exists/)).toBeVisible();
  await expect(page.locator(`[data-snapshot="${label}"]`)).toHaveCount(1);

  // The recorded figures match the dashboard at the time.
  await page.locator(`[data-snapshot="${label}"]`).getByRole("link", { name: label }).click();
  await expect(page.getByRole("heading", { level: 1, name: label })).toBeVisible();
  await expect(page.locator('[data-metric="activeRisks"] [data-metric-value]')).toHaveText(String(dashboardOpen));
  await expect(page.getByText("Recorded as it was; never recalculated.")).toBeVisible();

  // Nothing has changed since, so comparing with the current register shows no differences.
  await page.getByRole("link", { name: "Compare with current register" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Compare positions" })).toBeVisible();
  await expect(page.getByText("The current register is read now and is not recorded.")).toBeVisible();
  await expect(page.getByText("Added to the register (0)")).toBeVisible();
  await expect(page.getByText("No longer in the register (0)")).toBeVisible();
  await expect(page.getByText("No risk present in both positions changed in any compared field.")).toBeVisible();
  await expect(page.locator('[data-metric="activeRisks"] [data-metric-delta]')).toHaveText("0");

  // The capture is in the audit history.
  await page.goto("/audit?action=snapshot.captured");
  await expect(page.getByRole("cell", { name: "snapshot.captured", exact: true }).first()).toBeVisible();
});

test("a read-only user has no snapshots entry and is refused the page", async ({ page }) => {
  await signInAs(page, "Jamie Park");
  await expect(page.getByRole("link", { name: "Position Snapshots" })).toHaveCount(0);
  await page.goto("/snapshots");
  await expect(page.getByText("You are not authorized to view position snapshots.")).toBeVisible();
  await page.goto("/snapshots/compare?from=a&to=current");
  await expect(page.getByText("You are not authorized to perform this action.")).toBeVisible();
});
