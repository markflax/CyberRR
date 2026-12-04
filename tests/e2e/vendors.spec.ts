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

  await page.getByLabel("Business criticality").selectOption("HIGH");
  await page.getByLabel("Data sensitivity").selectOption("HIGH");
  await page.getByLabel("Volume of data processed").selectOption("MODERATE");
  await page.getByLabel("Privileged access").selectOption("LOW");
  await page.getByLabel("Operational dependency").selectOption("MODERATE");
  await page.getByLabel("Financial exposure").selectOption("LOW");
  await page.getByLabel("Regulatory exposure").selectOption("HIGH");
  await page.getByLabel("Geographic risk").selectOption("LOW");
  await page.getByLabel("Supply chain concentration").selectOption("MODERATE");
  await page.getByLabel("Availability of alternative providers").selectOption("LOW");
  await page.getByLabel("Recovery capabilities").selectOption("MODERATE");
  await page.getByRole("button", { name: "Save factors and recalculate" }).click();

  const tierPanel = page.locator("section.panel").filter({ hasText: "Tiering model" });
  await expect(tierPanel.getByText("Tier 1: Critical")).toBeVisible();

  await page.getByRole("form", { name: "Confirm recommended tier" }).getByRole("button", { name: "Confirm recommended tier" }).click();
  await expect(tierPanel.locator('div:has(> dt:text-is("Confirmed tier")) > dd')).toHaveText("Tier 1: Critical");
});