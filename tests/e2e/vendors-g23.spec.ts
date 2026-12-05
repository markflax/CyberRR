import { expect, test, type Page } from "@playwright/test";
import { openNavSection, openThirdPartyVendors, primaryNav, vendorAssessmentsTabs, vendorsTabs } from "./helpers/navigation";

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
  await openThirdPartyVendors(page);
  await vendorsTabs(page).getByRole("link", { name: "Due diligence", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Due Diligence" })).toBeVisible();
  await openNavSection(page, "Third Parties");
  await primaryNav(page).getByRole("link", { name: "Vendor Assessments", exact: true }).click();
  const assessTabs = vendorAssessmentsTabs(page);
  await assessTabs.getByRole("link", { name: "Questionnaires", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Vendor Questionnaires" })).toBeVisible();
  await assessTabs.getByRole("link", { name: "Assessments", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Vendor Assessments" })).toBeVisible();
});