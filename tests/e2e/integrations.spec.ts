import { expect, test, type Page } from "@playwright/test";

async function signInAs(page: Page, name: string) {
  await page.goto("/login");
  const persona = page.getByLabel("Sign in as demonstration persona");
  const value = await persona.locator("option", { hasText: name }).getAttribute("value");
  await persona.selectOption(value!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL("**/dashboard");
}

test.describe("G20 integrations catalog", () => {
  test("shows catalog status from the registry", async ({ page }) => {
    await signInAs(page, "Marcus Oyelaran");
    await page.goto("/admin/integrations");
    await expect(page.getByRole("heading", { name: "Integrations" })).toBeVisible();
    const catalog = page.getByTestId("integration-catalog");
    await expect(catalog.locator('[data-integration-key="cisa_kev"]')).toContainText("Built, not verified");
    await expect(catalog.locator('[data-integration-key="entra_directory"]')).toContainText("Built, not verified");
    await expect(catalog.locator('[data-integration-key="microsoft_sentinel"]')).toContainText("Not built");
  });
});