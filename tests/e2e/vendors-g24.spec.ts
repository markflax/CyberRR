import { expect, test, type Page } from "@playwright/test";
import { openThirdPartyVendors, vendorsTabs } from "./helpers/navigation";

async function signInAs(page: Page, name: string) {
  await page.goto("/login");
  const persona = page.getByLabel("Sign in as demonstration persona");
  const value = await persona.locator("option", { hasText: name }).getAttribute("value");
  await persona.selectOption(value!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL("**/dashboard");
}

test("contract reviews and offboarding navigation", async ({ page }) => {
  await signInAs(page, "Marcus Oyelaran");
  await openThirdPartyVendors(page);
  const tabs = vendorsTabs(page);
  await tabs.getByRole("link", { name: "Contracts", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Contract Reviews" })).toBeVisible();
  await expect(page.getByText("not legal approval")).toBeVisible();
  await tabs.getByRole("link", { name: "Offboarding", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Offboarding" })).toBeVisible();
});