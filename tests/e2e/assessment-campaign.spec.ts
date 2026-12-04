import { expect, test, type Page } from "@playwright/test";

async function signInAs(page: Page, name: string) {
  await page.goto("/login");
  const persona = page.getByLabel("Sign in as demonstration persona");
  const value = await persona.locator("option", { hasText: name }).getAttribute("value");
  await persona.selectOption(value!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL("**/dashboard");
}

test.describe("G18 assessment campaigns", () => {
  test("drill from overview into overdue assessments", async ({ page }) => {
    await signInAs(page, "Marcus Oyelaran");
    await page.goto("/assessments/campaigns");
    await expect(page.getByRole("heading", { name: "Assessment campaigns" })).toBeVisible();
    await page.goto("/assessments");
    await expect(page.getByRole("heading", { name: "Assessment overview" })).toBeVisible();
    const overdue = page.getByRole("link", { name: /Overdue assessments/i });
    await expect(overdue).toBeVisible();
    await overdue.click();
    await expect(page).toHaveURL(/\/assessments\/all\?.*overdue=1/);
  });
});