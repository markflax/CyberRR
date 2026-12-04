import { expect, test, type Page } from "@playwright/test";

async function signInAs(page: Page, name: string) {
  await page.goto("/login");
  const persona = page.getByLabel("Sign in as demonstration persona");
  const value = await persona.locator("option", { hasText: name }).getAttribute("value");
  await persona.selectOption(value!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL("**/dashboard");
}

const assessmentTabs = (page: Page) => page.getByRole("navigation", { name: "Assessment sections" });

test("assign, answer and open submit on a demo assessment", async ({ page }) => {
  test.setTimeout(180_000);
  await signInAs(page, "Marcus Oyelaran");
  await page.goto("/assessments/all");
  await page.waitForLoadState("networkidle");
  const title = `E2E engagement ${Date.now()}`;
  await page.getByTestId("engagement-create-title").fill(title);
  const templateSelect = page.getByTestId("engagement-create-template");
  const venueOption = templateSelect.locator("option", { hasText: "Venue operations" });
  await expect(venueOption).toHaveCount(1);
  await templateSelect.selectOption(await venueOption.getAttribute("value")!);
  await page.getByRole("button", { name: "Create assessment" }).click();
  await page.waitForURL(/\/assessments\/ASM-/);
  await page.waitForLoadState("networkidle");

  await assessmentTabs(page).getByRole("link", { name: "Respond" }).click();
  await page.waitForLoadState("networkidle");

  const answer = "Answer for browser test with enough characters.";
  const submit = page.getByTestId("engagement-submit");
  const issues = page.getByTestId("engagement-submission-issues");
  for (let pass = 0; pass < 8; pass++) {
    for (const form of await page.locator("[data-question]").all()) {
      const select = form.locator("select");
      const textarea = form.locator("textarea");
      if ((await select.count()) > 0) await select.selectOption("yes");
      else if ((await textarea.count()) > 0) await textarea.fill(answer);
      else continue;
      await form.getByRole("button", { name: "Save answer" }).click();
      await expect(form.getByText("Saved.")).toBeVisible({ timeout: 15_000 });
      await expect(issues).toHaveCount(0, { timeout: 30_000 });
    }
    if (await submit.isEnabled()) break;
    await assessmentTabs(page).getByRole("link", { name: "Respond" }).click();
    await page.waitForLoadState("networkidle");
  }

  await expect(page).toHaveURL(/\?tab=respond/);
  await expect(submit).toBeEnabled({ timeout: 30_000 });
});