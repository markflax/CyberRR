import type { Page } from "@playwright/test";

export function primaryNav(page: Page) {
  return page.getByRole("navigation", { name: "Primary" });
}

/** Ensures the sidebar shows link labels (not icon-only rail mode). */
export async function ensurePrimaryNavExpanded(page: Page) {
  const nav = primaryNav(page);
  const expand = nav.getByRole("button", { name: "Expand navigation" });
  if (await expand.isVisible()) await expand.click();
}

export async function openNavSection(page: Page, sectionLabel: string) {
  await ensurePrimaryNavExpanded(page);
  const section = primaryNav(page).getByRole("button", { name: sectionLabel });
  if ((await section.getAttribute("aria-expanded")) !== "true") await section.click();
}

export async function openSettingsLink(page: Page, linkName: string) {
  await openNavSection(page, "Settings");
  await primaryNav(page).getByRole("link", { name: linkName, exact: true }).click();
}

export async function openThirdPartyVendors(page: Page) {
  await openNavSection(page, "Third Parties");
  await primaryNav(page).getByRole("link", { name: "Vendors", exact: true }).click();
}

export function vendorsTabs(page: Page) {
  return page.getByRole("navigation", { name: "Vendors sections" });
}

export function vendorAssessmentsTabs(page: Page) {
  return page.getByRole("navigation", { name: "Vendor Assessments sections" });
}

/** Reads a dashboard metric from the overview or full metrics page. */
export async function dashboardMetric(page: Page, key: string) {
  let tile = page.locator(`[data-metric="${key}"] [data-metric-value]`);
  if ((await tile.count()) === 0) {
    await page.goto("/dashboard/metrics");
    tile = page.locator(`[data-metric="${key}"] [data-metric-value]`);
  }
  return Number(await tile.first().innerText());
}