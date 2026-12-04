import { expect, test, type Page } from "@playwright/test";

async function signInAs(page: Page, name: string) {
  await page.goto("/login");
  const persona = page.getByLabel("Sign in as demonstration persona");
  const value = await persona.locator("option", { hasText: name }).getAttribute("value");
  await persona.selectOption(value!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL("**/dashboard");
}

test("vendor due diligence navigation and questionnaire list", async ({ page }) => {
  await signInAs(page, "Marcus Oyelaran");
  const nav = page.getByRole("navigation", { name: "Primary" });
  await nav.getByRole("button", { name: "Third-Party Risk Management" }).click();
  await nav.getByRole("link", { name: "Due Diligence" }).click();
  await expect(page.getByRole("heading", { name: "Due Diligence" })).toBeVisible();
  await nav.getByRole("link", { name: "Questionnaires" }).click();
  await expect(page.getByRole("heading", { name: "Vendor Questionnaires" })).toBeVisible();
  await nav.getByRole("link", { name: "Vendor Assessments" }).click();
  await expect(page.getByRole("heading", { name: "Vendor Assessments" })).toBeVisible();
});