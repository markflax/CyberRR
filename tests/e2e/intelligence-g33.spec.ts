import { expect, test, type Page } from "@playwright/test";

async function signInAs(page: Page, name: string) {
  await page.goto("/login");
  const persona = page.getByLabel("Sign in as demonstration persona");
  const value = await persona.locator("option", { hasText: name }).getAttribute("value");
  await persona.selectOption(value!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL("**/dashboard");
}

test("intelligence emerging risks and threat intelligence tabs", async ({ page }) => {
  await signInAs(page, "Marcus Oyelaran");
  await page.goto("/intelligence");
  await expect(page.getByRole("heading", { name: "Intelligence Overview" })).toBeVisible();
  await expect(page.getByText("No AI or machine learning is used on this page.")).toBeVisible();
  await page.goto("/intelligence/emerging");
  await expect(page.getByRole("heading", { name: "Emerging Risks" })).toBeVisible();
  await page.goto("/intelligence/threats");
  await expect(page.getByRole("heading", { name: "Threat Intelligence" })).toBeVisible();
  await expect(page.getByText("No outbound threat feed fetch")).toBeVisible();
});