import { expect, test, type Page } from "@playwright/test";

async function signInAs(page: Page, name: string) {
  await page.goto("/login");
  const persona = page.getByLabel("Sign in as demonstration persona");
  const value = await persona.locator("option", { hasText: name }).getAttribute("value");
  await persona.selectOption(value!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL("**/dashboard");
}

test("assign, answer and open submit on a demo assessment", async ({ page }) => {
  await signInAs(page, "Marcus Oyelaran");
  await page.goto("/assessments/all");
  await expect(page.getByTestId("result-count")).toBeVisible({ timeout: 60_000 });
  const link = page.locator("table a.link").first();
  await link.click();
  await page.getByRole("tab", { name: "Respond" }).click();
  const form = page.locator("[data-question]").first();
  if (await form.count()) {
    await form.locator("select").selectOption("yes");
    await form.getByRole("button", { name: "Save answer" }).click();
  }
  await page.getByRole("tab", { name: "Overview" }).click();
  await page.getByLabel("Scope statement").fill("Scope for browser test with enough characters.");
  await page.getByLabel("Executive summary").fill("Summary for browser test with enough characters.");
  await page.getByRole("button", { name: "Save metadata" }).click();
  await page.getByRole("tab", { name: "Respond" }).click();
  const submit = page.getByTestId("engagement-submit");
  await expect(submit).toBeEnabled({ timeout: 15_000 });
});