import { test, expect, type Page } from "@playwright/test";

const DEMO_CISO = "marcus.oyelaran@meridian-events.example";

async function signInAs(page: Page, email: string = DEMO_CISO) {
  await page.goto("/login");
  await page.getByLabel("Sign in as demonstration persona").selectOption(email);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
}

test.describe("G29 compliance dashboards", () => {
  test.beforeEach(async ({ page }) => {
    await signInAs(page);
  });

  test("framework compliance drill-down and navigation tabs", async ({ page }) => {
    await page.goto("/reporting/frameworks");
    await expect(page.getByRole("heading", { name: "Framework compliance dashboard", level: 1 })).toBeVisible();
    await expect(page.getByText("Mapping is not evidence of compliance. Coverage is not certification.")).toBeVisible();

    const deficiencyTile = page.locator('a[href*="posture=deficiency"]').first();
    if (await deficiencyTile.count()) {
      await deficiencyTile.click();
      await expect(page).toHaveURL(/posture=deficiency/);
    }

    await page.getByRole("navigation", { name: "Reporting sections" }).getByRole("link", { name: "Control Effectiveness", exact: true }).click();
    await expect(page).toHaveURL(/\/reporting\/controls/);
    await expect(page.getByRole("heading", { name: "Control effectiveness dashboard", level: 1 })).toBeVisible();

    await page.getByRole("navigation", { name: "Reporting sections" }).getByRole("link", { name: "Regulatory Obligations", exact: true }).click();
    await expect(page).toHaveURL(/\/reporting\/obligations/);
    await expect(page.getByRole("heading", { name: "Regulatory obligations dashboard", level: 1 })).toBeVisible();

    const deficiencyDrill = page.locator('a[href^="/controls/deficiencies"]');
    if (await deficiencyDrill.count()) {
      await deficiencyDrill.first().click();
      await expect(page).toHaveURL(/\/controls\/deficiencies/);
    }
  });
});