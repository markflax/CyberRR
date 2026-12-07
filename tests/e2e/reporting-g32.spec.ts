import { expect, test, type Page } from "@playwright/test";

async function signInAs(page: Page, name: string) {
  await page.goto("/login");
  const persona = page.getByLabel("Sign in as demonstration persona");
  const value = await persona.locator("option", { hasText: name }).getAttribute("value");
  await persona.selectOption(value!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
}

test("build a template, schedule it and download CSV", async ({ page }) => {
  const stamp = Date.now();
  const name = `E2E report ${stamp}`;

  await signInAs(page, "Marcus Oyelaran");
  await page.goto("/reporting/builder");
  await expect(page.getByRole("heading", { level: 1, name: "Report Builder" })).toBeVisible();
  await page.getByLabel("Template name").fill(name);
  await page.getByRole("button", { name: "Save template" }).click();
  await expect(page.getByText(name)).toBeVisible({ timeout: 30_000 });

  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "CSV" }).first().click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/\.csv$/);

  await page.goto("/reporting/scheduled");
  await expect(page.getByRole("heading", { level: 1, name: "Scheduled Reports" })).toBeVisible();
  await page.getByLabel("Title").fill(`Schedule ${stamp}`);
  const templateLabel = await page.locator("#schedule-template option").filter({ hasText: name }).first().textContent();
  await page.getByLabel("Template").selectOption({ label: templateLabel!.trim() });
  await page.getByLabel("First run on").fill("2026-12-15");
  await page.getByRole("checkbox", { name: /Marcus Oyelaran/ }).check();
  await page.getByRole("button", { name: "Save schedule" }).click();
  await expect(page.getByText(`Schedule ${stamp}`)).toBeVisible({ timeout: 30_000 });
});