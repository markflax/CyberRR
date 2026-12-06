import { expect, test, type Page } from "@playwright/test";

async function signInAs(page: Page, name: string) {
  await page.goto("/login");
  const persona = page.getByLabel("Sign in as demonstration persona");
  const value = await persona.locator("option", { hasText: name }).getAttribute("value");
  await persona.selectOption(value!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
}

test("a risk manager captures a reporting snapshot", async ({ page }) => {
  const stamp = Date.now();
  const label = `E2E reporting ${stamp}`;

  await signInAs(page, "Marcus Oyelaran");
  await page.goto("/reporting/snapshots");
  await expect(page.getByRole("heading", { level: 1, name: "Reporting Snapshots" })).toBeVisible();
  await page.getByLabel("Label").fill(label);
  await page.getByRole("button", { name: "Capture reporting snapshot" }).click();
  await expect(page.getByText(`Captured "${label}"`)).toBeVisible({ timeout: 120_000 });
  await expect(page.getByRole("link", { name: label })).toBeVisible();
});