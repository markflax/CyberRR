import { test, expect, type Page } from "@playwright/test";

async function signInAs(page: Page, name: string) {
  await page.goto("/login");
  const persona = page.getByLabel("Sign in as demonstration persona");
  const value = await persona.locator("option", { hasText: name }).getAttribute("value");
  await persona.selectOption(value!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
}

test.describe("G28 compliance dashboards", () => {
  test.beforeEach(async ({ page }) => {
    await signInAs(page, "Marcus Oyelaran");
  });

  test("executive overview and reporting navigation tabs", async ({ page }) => {
    await page.goto("/reporting");
    await expect(page.getByRole("heading", { name: "Executive Overview", level: 1 })).toBeVisible();
    await expect(page.locator('section[aria-label="Headline metrics"]')).toBeVisible();
    await expect(page.getByText("Needs attention", { exact: true })).toBeVisible();
    await expect(page.locator('a.btn[href="/dashboard"]', { hasText: "Risk posture" })).toBeVisible();
    await page.getByRole("navigation", { name: "Reporting sections" }).getByRole("link", { name: "Remediation", exact: true }).click();
    await expect(page).toHaveURL(/\/reporting\/remediation/);
    await expect(page.getByRole("heading", { name: "Remediation dashboard", level: 1 })).toBeVisible();
    await page.goto("/reporting/vendors");
    await expect(page.getByRole("heading", { name: "Third-party risk dashboard", level: 1 })).toBeVisible();
    await page.goto("/vendors/reporting");
    await expect(page).toHaveURL(/\/reporting\/vendors/);
    await page.goto("/dashboard");
    await expect(page.getByRole("heading", { name: "Risk Posture", level: 1 })).toBeVisible();
  });
});