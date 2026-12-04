import { expect, test, type Page } from "@playwright/test";
import { openNavSection, openSettingsLink, primaryNav } from "./helpers/navigation";

/**
 * Organization context and inventory through the browser: recording an asset, linking it to a
 * risk from the risk's page, seeing the risk from the asset, what a read-only user can do, and
 * organization structure administration.
 */

async function signInAs(page: Page, name: string) {
  await page.goto("/login");
  const persona = page.getByLabel("Sign in as demonstration persona");
  const value = await persona.locator("option", { hasText: name }).getAttribute("value");
  await persona.selectOption(value!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL("**/dashboard");
}

async function switchTo(page: Page, name: string) {
  await page.context().clearCookies();
  await signInAs(page, name);
}

test("a risk manager records an asset, links it to a risk, and the risk appears on the asset", async ({ page }) => {
  const name = `E2E ticket scanner fleet ${Date.now()}`;
  await signInAs(page, "Marcus Oyelaran");

  await openNavSection(page, "Risk");
  await primaryNav(page).getByRole("link", { name: "Assets & Processes", exact: true }).click();
  await page.getByRole("navigation", { name: "Assets & Processes sections" }).getByRole("link", { name: "Assets", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Asset Inventory" })).toBeVisible();
  await page.getByRole("link", { name: "New asset" }).click();

  await page.getByRole("button", { name: "Create asset" }).click();
  await expect(page.getByRole("alert").filter({ hasText: /highlighted/ })).toBeVisible();

  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Kind").selectOption("ENDPOINT_GROUP");
  await page.getByLabel("Crown jewel").check();
  await page.getByLabel("Business owner").selectOption({ label: "Nicole Brandt" });
  await page.getByLabel("Business unit").selectOption({ label: "Venue Operations" });
  await page.getByRole("button", { name: "Create asset" }).click();

  await page.waitForURL(/\/inventory\/assets\/AST-\d{4}-\d{4,}$/);
  const assetNumber = page.url().split("/").pop()!;
  const header = page.getByTestId("asset-header");
  await expect(header.getByRole("heading", { name })).toBeVisible();
  await expect(header.getByText("Crown jewel")).toBeVisible();
  await expect(header.getByText("Not recorded")).toBeVisible();

  await page.goto("/risks?q=Navigator");
  await page.locator("tbody tr").first().locator("a.link").click();
  await page.waitForURL(/\/risks\/CYB-/);
  const riskUrl = page.url().split("?")[0]!;
  const riskNumber = riskUrl.split("/").pop()!;
  await page.goto(`${riskUrl}?tab=inventory`);
  await expect(page.getByRole("navigation", { name: "Risk sections" }).getByRole("link", { name: "Assets and Processes" })).toHaveAttribute("aria-current", "page");
  const linkForm = page.getByRole("form", { name: "Link an asset" });
  await linkForm.getByRole("combobox").selectOption({ label: `${assetNumber} · ${name}` });
  await linkForm.getByRole("button", { name: "Link", exact: true }).click();
  await expect(page.getByRole("link", { name: assetNumber })).toBeVisible();

  await page.goto(`${riskUrl}?tab=activity`);
  await expect(page.getByRole("cell", { name: "risk.asset_linked", exact: true }).first()).toBeVisible();

  await page.goto(`/inventory/assets/${assetNumber}?tab=relationships`);
  await expect(page.getByRole("link", { name: riskNumber })).toBeVisible();

  await switchTo(page, "Jamie Park");
  await page.goto(`/inventory/assets/${assetNumber}?tab=relationships`);
  await expect(page.getByRole("link", { name: riskNumber })).toBeVisible();
  await expect(page.getByRole("button", { name: /Retire asset/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Edit asset" })).toHaveCount(0);
  await page.goto("/inventory/assets");
  await expect(page.getByRole("link", { name: "New asset" })).toHaveCount(0);
  await page.goto(`${riskUrl}?tab=inventory`);
  await expect(page.getByRole("link", { name: assetNumber })).toBeVisible();
  await expect(page.getByRole("form", { name: "Link an asset" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: `Remove link to ${assetNumber}` })).toHaveCount(0);
});

test("the risk manager retires an asset with a reason and the register filters crown jewels", async ({ page }) => {
  await signInAs(page, "Marcus Oyelaran");
  await page.goto("/inventory/assets?crownJewel=1");
  await expect(page.getByRole("link", { name: "Remove filter: Crown jewels only" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Navigator event scheduling platform" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Easyjob resource planning" })).toHaveCount(0);

  const name = `E2E asset to retire ${Date.now()}`;
  await page.goto("/inventory/assets/new");
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Kind").selectOption("SYSTEM");
  await page.getByRole("button", { name: "Create asset" }).click();
  await page.waitForURL(/\/inventory\/assets\/AST-/);
  await page.getByRole("button", { name: "Retire asset" }).click();
  await page.getByLabel(/Why the asset is being retired/).fill("Replaced by the new platform in November.");
  await page.getByRole("button", { name: "Retire", exact: true }).click();
  await expect(page.getByText(/Retired on .* Replaced by the new platform in November\./)).toBeVisible();
  await expect(page.getByRole("link", { name: "Edit asset" })).toHaveCount(0);
  await page.goto(`${page.url().split("?")[0]}?tab=history`);
  await expect(page.getByRole("cell", { name: "asset.retired", exact: true })).toBeVisible();
});

test("an administrator adds a region; other roles do not see organization structure", async ({ page }) => {
  const region = `E2E Region ${Date.now()}`;
  await signInAs(page, "Alex Novak");
  await openSettingsLink(page, "Organization Structure");
  await expect(page.getByRole("heading", { name: "Organization Structure" })).toBeVisible();
  const form = page.getByRole("form", { name: "Add a region" });
  await form.getByLabel("Name").fill(region);
  await form.getByRole("button", { name: "Add region" }).click();
  await expect(page.getByRole("button", { name: `Edit ${region}` })).toBeVisible();
  await form.getByLabel("Name").fill(region.toLowerCase());
  await form.getByRole("button", { name: "Add region" }).click();
  await expect(form.getByRole("alert")).toContainText("already exists");

  await switchTo(page, "Marcus Oyelaran");
  await expect(page.getByRole("link", { name: "Organization Structure" })).toHaveCount(0);
  await page.goto("/admin/organization");
  await expect(page.getByText("You are not authorized to manage the organization structure.")).toBeVisible();
});
