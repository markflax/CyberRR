import { expect, test, type Page } from "@playwright/test";

/**
 * Assessment templates (G14): Marcus creates a draft template, adds a section and a yes/no question,
 * and runs the builder preview against the live rule engine.
 */

async function signInAs(page: Page, name: string) {
  await page.goto("/login");
  const persona = page.getByLabel("Sign in as demonstration persona");
  const value = await persona.locator("option", { hasText: name }).getAttribute("value");
  await persona.selectOption(value!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL("**/dashboard");
}

async function open(page: Page, url: string) {
  await page.goto(url);
  await page.waitForLoadState("networkidle");
}

const tabs = (page: Page) => page.getByRole("navigation", { name: "Template sections" });

test.describe.configure({ mode: "serial" });

test.describe("Assessment templates", () => {
  test("builds a conditional template and previews it", async ({ page }) => {
    test.setTimeout(180_000);
    await signInAs(page, "Marcus Oyelaran");
    await open(page, "/assessments/templates");
    const name = `E2E conditional template ${Date.now()}`;
    await page.getByRole("textbox").first().fill(name);
    await page.getByRole("button", { name: "Create template" }).click();
    await page.waitForURL(/\/assessments\/templates\/[^/?]+/);

    await tabs(page).getByRole("link", { name: "Builder" }).click();
    await page.waitForLoadState("networkidle");
    await page.getByLabel("Section title").fill("Scope");
    await page.getByRole("button", { name: "Add section" }).click();
    await page.waitForLoadState("networkidle");

    const addQuestion = page.getByTestId("add-question-form").first();
    await addQuestion.getByRole("textbox").fill("Is MFA enforced for privileged access?");
    await addQuestion.getByRole("button", { name: "Add question" }).click();
    await page.waitForLoadState("networkidle");

    await tabs(page).getByRole("link", { name: "Rules" }).click();
    await page.waitForLoadState("networkidle");
    await expect(page.getByTestId("conditional-rule-form")).toBeVisible();

    await tabs(page).getByRole("link", { name: "Preview" }).click();
    await page.getByTestId("template-preview").getByRole("combobox").first().selectOption("no");
    await page.getByRole("button", { name: "Run preview" }).click();
    await expect(page.getByTestId("preview-result")).toContainText("Score:");
  });
});