import { expect, test, type Page } from "@playwright/test";

async function signInAs(page: Page, name: string) {
  await page.goto("/login");
  const persona = page.getByLabel("Sign in as demonstration persona");
  const value = await persona.locator("option", { hasText: name }).getAttribute("value");
  await persona.selectOption(value!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL("**/dashboard");
}

test("assessment findings navigation preset is available", async ({ page }) => {
  await signInAs(page, "Marcus Oyelaran");
  await page.goto("/assessments/findings");
  await expect(page).toHaveURL(/\/findings\?status=PROPOSED&source=ASSESSMENT/);
  await expect(page.getByRole("heading", { name: "Findings" })).toBeVisible();
});