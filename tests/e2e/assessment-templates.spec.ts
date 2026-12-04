import { expect, test, type Page } from "@playwright/test";

/**
 * Assessment templates and the builder (G14) through the browser: the cyber risk manager finds the
 * Blade 1 tabs, creates a template, builds a question with a follow-up asked on "No", reorders it
 * with the keyboard, previews the branching and the score, and submits it; the CISO approves it
 * from the Approvals page, which publishes it, after which the builder refuses changes; a reader
 * sees the Templates tab but not the Builder.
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

/** Opens a page and waits for it to hydrate, so typed values are not replaced by the first render. */
async function open(page: Page, url: string) {
  await page.goto(url);
  await page.waitForLoadState("networkidle");
}

const questionKeys = (page: Page) => page.getByTestId("template-builder").locator("li[data-question]").evaluateAll((els) => els.map((e) => e.getAttribute("data-question")));

test.describe.configure({ mode: "serial" });

test.describe("Assessment templates", () => {
  const name = `E2E design review ${Date.now()}`;
  let builderPath = "";
  let templateNumber = "";

  test("the cyber risk manager builds a conditional template, previews it and submits it", async ({ page }) => {
    test.setTimeout(180_000);
    await signInAs(page, "Marcus Oyelaran");
    const nav = page.getByRole("navigation", { name: "Primary" });
    await nav.getByRole("button", { name: "Automated Risk Assessments" }).click();
    await expect(nav.getByRole("link", { name: "Assessment Builder", exact: true })).toBeVisible();
    await expect(nav.getByRole("link", { name: "All Assessments", exact: true })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Assessment Findings", exact: true })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Assessment Campaigns" })).toHaveCount(0);
    await nav.getByRole("link", { name: "Assessment Templates", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Assessment Templates" })).toBeVisible();
    await expect(page.getByTestId("template-list")).toContainText("Enterprise cybersecurity risk assessment");
    await expect(page.getByTestId("template-list")).toContainText("Starter template, review before use");
    await expect(page.getByTestId("starter-list").locator("tr[data-starter]")).toHaveCount(18);

    await page.waitForLoadState("networkidle");
    await page.getByLabel("Name", { exact: true }).fill(name);
    await page.getByLabel("Assessment type").selectOption({ label: "Project security assessment" });
    await page.getByRole("button", { name: "Create and open the builder" }).click();
    await page.waitForURL(/\/assessments\/builder\/[^/]+$/);
    builderPath = new URL(page.url()).pathname;
    await page.waitForLoadState("networkidle");
    templateNumber = ((await page.getByTestId("builder-header").textContent()) ?? "").match(/TPL-\d{4}-\d{4,}/)?.[0] ?? "";
    expect(templateNumber).not.toBe("");

    await page.getByLabel("Introduction").fill("Answer for the project as it is designed today.");
    await page.getByLabel("What this version changes").fill("First version for design reviews.");
    await page.getByRole("button", { name: "Save version details" }).click();
    await expect(page.getByRole("button", { name: "Save version details" })).toBeEnabled();

    await page.getByLabel("New section title").fill("Design");
    await page.getByRole("button", { name: "Add section" }).click();
    const section = page.getByRole("region", { name: "Section Design" });
    await expect(section).toBeVisible();
    await section.getByLabel("New question").fill("Has the design had a security review?");
    await section.getByRole("button", { name: "Add question" }).click();
    const q1 = section.locator('li[data-question="Q1"]');
    await expect(q1).toBeVisible();

    await q1.getByText("Edit Q1").click();
    await q1.getByLabel("Follow-up question").fill("Why not, and when will it happen?");
    await q1.getByRole("button", { name: "Add follow-up" }).click();
    const q2 = section.locator('li[data-question="Q2"]');
    await expect(q2).toContainText("Follow-up of Q1");
    await q1.getByRole("button", { name: "Save scoring" }).click();
    await expect(q1).toContainText("Scored ×1");

    // Reordering works from the keyboard: focus a move button and press Enter.
    expect(await questionKeys(page)).toEqual(["Q1", "Q2"]);
    await page.getByRole("button", { name: "Move Q2 up" }).focus();
    await page.keyboard.press("Enter");
    await expect.poll(() => questionKeys(page)).toEqual(["Q2", "Q1"]);
    await page.getByRole("button", { name: "Move Q2 down" }).focus();
    await page.keyboard.press("Enter");
    await expect.poll(() => questionKeys(page)).toEqual(["Q1", "Q2"]);

    await q2.getByText("Edit Q2").click();
    await expect(q2.getByTestId("show-when-Q2")).toContainText('Q1 "Has the design had a security review?"');

    await page.getByRole("link", { name: "Preview", exact: true }).click();
    await page.waitForURL(/\/versions\/1\/preview$/);
    await page.waitForLoadState("networkidle");
    const preview = page.getByTestId("template-preview");
    await expect(preview.locator('[data-preview-question="Q2"]')).toHaveCount(0);
    await expect(page.getByTestId("preview-hidden")).toHaveText("1 question not asked for these answers.");
    await expect(page.getByTestId("preview-score")).toContainText("not scored");
    await preview.getByRole("radio", { name: "No" }).check();
    await expect(preview.locator('[data-preview-question="Q2"]')).toBeVisible();
    await expect(page.getByTestId("preview-missing")).toHaveText("Required and missing: Q2.");
    await expect(page.getByTestId("preview-score")).toContainText("0");
    await preview.getByRole("radio", { name: "Yes" }).check();
    await expect(preview.locator('[data-preview-question="Q2"]')).toHaveCount(0);
    await expect(page.getByTestId("preview-missing")).toHaveText("Nothing required is missing.");
    await expect(page.getByTestId("preview-score")).toContainText("100");

    await open(page, builderPath);
    await expect(page.getByTestId("submission-issues")).toHaveCount(0);
    await page.getByRole("button", { name: "Submit for publication" }).click();
    await expect(page.getByTestId("builder-header")).toContainText("In review");
    await expect(page.getByTestId("builder-refusal")).toContainText("in review");
    await open(page, `/assessments/templates/${templateNumber}?tab=approval`);
    await expect(page.getByText("You submitted or edited this version, so you cannot approve it.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Record decision" })).toHaveCount(0);
  });

  test("the CISO approves it from the Approvals page, which publishes it and closes it to edits", async ({ page }) => {
    await switchTo(page, "Dana Whitfield");
    await open(page, "/approvals");
    const panel = page.getByRole("region", { name: "Assessment template approvals" }).or(page.locator("section", { hasText: "Assessment template approvals" }));
    await panel.getByRole("row", { name: new RegExp(templateNumber) }).getByRole("link").first().click();
    await page.waitForURL(/tab=approval/);
    await page.waitForLoadState("networkidle");
    await page.getByRole("radio", { name: "Approve and publish" }).check();
    await page.getByLabel("Rationale").fill("Reviewed the questions, the follow-up and the scoring.");
    await page.getByRole("checkbox", { name: /I have reviewed record version 1/ }).check();
    await page.getByRole("button", { name: "Record decision" }).click();
    await expect(page.getByTestId("template-header")).toContainText("Version 1");
    await expect(page.getByText(/Approved by Dana Whitfield/)).toBeVisible();

    await open(page, `/assessments/templates/${templateNumber}/versions/1`);
    await expect(page.getByTestId("template-version-header")).toContainText("Published");
    await expect(page.getByTestId("version-integrity")).toContainText("cannot be changed");
    await expect(page.getByTestId("template-content")).toContainText("Asked when");

    await open(page, builderPath);
    await expect(page.getByTestId("builder-refusal")).toHaveText("Version 1 is published and cannot be changed. Start a new version to make changes.");
    await expect(page.getByTestId("template-builder")).toHaveCount(0);
  });

  test("a reader sees the templates but not the builder", async ({ page }) => {
    await switchTo(page, "Jamie Park");
    const nav = page.getByRole("navigation", { name: "Primary" });
    await nav.getByRole("button", { name: "Automated Risk Assessments" }).click();
    await expect(nav.getByRole("link", { name: "Assessment Templates", exact: true })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Assessment Builder" })).toHaveCount(0);
    await open(page, `/assessments/templates/${templateNumber}`);
    await expect(page.getByTestId("template-header")).toContainText(name);
    await expect(page.getByRole("button", { name: "Save template details" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Start a new version" })).toHaveCount(0);
  });
});
