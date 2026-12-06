import { expect, test, type Page } from "@playwright/test";

async function signInAs(page: Page, name: string) {
  await page.goto("/login");
  const persona = page.getByLabel("Sign in as demonstration persona");
  const value = await persona.locator("option", { hasText: name }).getAttribute("value");
  await persona.selectOption(value!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
}

test("shows auditor portal disabled messaging when the flag is off", async ({ page }) => {
  await page.goto("/auditor-portal/accept?grant=x&token=y");
  await expect(page.getByRole("heading", { name: "Auditor portal" })).toBeVisible();
  await expect(page.getByText(/AUDITOR_ACCESS_ENABLED/i)).toBeVisible();
});

test.describe("G30 audit readiness (internal)", () => {
  test.beforeEach(async ({ page }) => {
    await signInAs(page, "Marcus Oyelaran");
  });

  test("reporting audit readiness dashboard is reachable", async ({ page }) => {
    await page.goto("/reporting/audits");
    await expect(page.getByRole("heading", { name: "Audit readiness dashboard", level: 1 })).toBeVisible();
    await expect(page.locator('a.btn[href="/audits"]', { hasText: "Open the register" })).toBeVisible();
  });
});