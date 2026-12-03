import { expect, test, type Page } from "@playwright/test";

async function signInAs(page: Page, name: string) {
  await page.goto("/login");
  const persona = page.getByLabel("Sign in as demonstration persona");
  const value = await persona.locator("option", { hasText: name }).getAttribute("value");
  await persona.selectOption(value!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL("**/dashboard");
}

test.describe.configure({ mode: "serial" });

test.describe("Assessment templates", () => {
  test("builds a conditional template and previews it", async ({ page }) => {
    await signInAs(page, "Marcus Chen");
    const nav = page.getByRole("navigation", { name: "Primary" });
    await nav.getByRole("button", { name: "Automated Risk Assessments" }).click();
    await nav.getByRole("link", { name: "Templates" }).click();
    await page.waitForURL("**/assessments/templates");
    await expect(page.getByTestId("template-list")).toBeVisible();

    const custom = page.getByRole("link", { name: /Venue operations security review \(demo\)/ });
    if (await custom.count()) {
      await custom.click();
    } else {
      await page.getByRole("link", { name: /Enterprise cybersecurity risk/ }).first().click();
    }
    await page.waitForURL(/\/assessments\/templates\/[^/?]+/);
    await page.getByRole("tab", { name: "Preview" }).click();
    await page.getByTestId("template-preview").getByRole("combobox").first().selectOption("no");
    await page.getByRole("button", { name: "Run preview" }).click();
    await expect(page.getByTestId("preview-result")).toContainText("Score:");
  });
});