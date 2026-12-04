import { expect, test, type Page } from "@playwright/test";

async function signInAs(page: Page, name: string) {
  await page.goto("/login");
  const persona = page.getByLabel("Sign in as demonstration persona");
  const value = await persona.locator("option", { hasText: name }).getAttribute("value");
  await persona.selectOption(value!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL("**/dashboard");
}

test.describe("G19 quantitative analysis", () => {
  test("build a mitigation scenario and compare results", async ({ page }) => {
    await signInAs(page, "Marcus Oyelaran");
    await page.goto("/assessments/quantitative");
    await expect(page.getByRole("heading", { name: "Quantitative analysis" })).toBeVisible();
    await page.locator('input[name="title"]').fill("E2E ransomware scenario");
    await page.getByRole("button", { name: "Create draft" }).click();
    await expect(page).toHaveURL(/\/assessments\/quantitative\/QNT-/);
    await page.locator('input[name="label"]').fill("Improved MFA and backups");
    await page.getByRole("button", { name: "Add scenario" }).click();
    await page.getByRole("button", { name: "Run Monte Carlo simulation" }).click();
    await expect(page.getByText("Mitigation comparison")).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole("cell", { name: "Improved MFA and backups" })).toBeVisible();
  });
});