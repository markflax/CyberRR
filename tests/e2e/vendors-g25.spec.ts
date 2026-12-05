import { expect, test, type Page } from "@playwright/test";
import { openThirdPartyVendors } from "./helpers/navigation";

async function signInAs(page: Page, name: string) {
  await page.goto("/login");
  const persona = page.getByLabel("Sign in as demonstration persona");
  const value = await persona.locator("option", { hasText: name }).getAttribute("value");
  await persona.selectOption(value!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL("**/dashboard");
}

test("continuous monitoring and fourth-party navigation", async ({ page }) => {
  await signInAs(page, "Marcus Oyelaran");
  await openThirdPartyVendors(page);
  await page.goto("/vendors");
  await expect(page.getByRole("heading", { name: "Third-Party Risk Overview" })).toBeVisible();
  await page.goto("/vendors/monitoring");
  await expect(page.getByRole("heading", { name: "Continuous Monitoring" })).toBeVisible();
  await expect(page.getByText("unverified until a person confirms")).toBeVisible();
  await page.goto("/vendors/fourth-party");
  await expect(page.getByRole("heading", { name: "Fourth-Party Risk" })).toBeVisible();
});