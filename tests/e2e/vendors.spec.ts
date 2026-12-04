import { expect, test, type Page } from "@playwright/test";

async function signInAs(page: Page, name: string) {
  await page.goto("/login");
  const persona = page.getByLabel("Sign in as demonstration persona");
  const value = await persona.locator("option", { hasText: name }).getAttribute("value");
  await persona.selectOption(value!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL("**/dashboard");
}

test("a risk manager adds a vendor, sees a recommended tier and confirms it", async ({ page }) => {
  const vendorName = `E2E Cloud Vendor ${Date.now()}`;
  await signInAs(page, "Marcus Oyelaran");

  const nav = page.getByRole("navigation", { name: "Primary" });
  await nav.getByRole("button", { name: "Third-Party Risk Management" }).click();
  await nav.getByRole("link", { name: "Vendor Inventory" }).click();
  await expect(page.getByRole("heading", { name: "Vendor Inventory" })).toBeVisible();
  await page.getByRole("link", { name: "New vendor" }).click();

  await page.getByRole("button", { name: "Create vendor" }).click();
  await expect(page.getByRole("alert").filter({ hasText: /highlighted/ })).toBeVisible();

  await page.getByLabel("Legal name").fill(vendorName);
  await page.getByLabel("Business owner").selectOption({ label: "Nicole Brandt" });
  await page.getByRole("checkbox", { name: "Venue Operations" }).check();
  await page.getByRole("button", { name: "Create vendor" }).click();

  await page.waitForURL(/\/vendors\/inventory\/VND-\d{4}-\d{4}$/);
  const vendorUrl = page.url().split("?")[0];

  await page.goto(`${vendorUrl}?tab=tier`);
  await expect(page.getByRole("navigation", { name: "Vendor sections" }).getByRole("link", { name: "Tiering" })).toHaveAttribute("aria-current", "page");

  const tierFactorLabels = [
    "Business criticality",
    "Data sensitivity",
    "Volume of data processed",
    "Privileged access",
    "Operational dependency",
    "Financial exposure",
    "Regulatory exposure",
    "Geographic risk",
    "Supply chain concentration",
    "Availability of alternative providers",
    "Recovery capabilities",
  ];
  for (const label of tierFactorLabels) {
    await page.getByLabel(label).selectOption("HIGH");
  }
  await page.getByRole("button", { name: "Save factors and recalculate" }).click();

  const tierPanel = page.locator("section.panel").filter({ hasText: "Tiering model" });
  await expect(page.getByRole("button", { name: "Save factors and recalculate" })).toBeEnabled();
  await expect(tierPanel.locator('div:has(> dt:text-is("Recommended tier")) > dd')).toHaveText("Tier 1: Critical");

  await page.getByRole("form", { name: "Confirm recommended tier" }).getByRole("button", { name: "Confirm recommended tier" }).click();
  await expect(tierPanel.locator('div:has(> dt:text-is("Confirmed tier")) > dd')).toHaveText("Tier 1: Critical");
});