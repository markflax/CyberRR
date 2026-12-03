import { expect, test, type Page } from "@playwright/test";

/**
 * Assessment records, responses and workflow (G15) through the browser: the cyber risk manager
 * sets up an assessment on the published enterprise template, assigns a section to an analyst and
 * launches it; the analyst and the lead assessor answer their questions (autosaved), the lead
 * writes the summary and submits; the compliance manager asks for more evidence, which returns it;
 * the analyst provides it and the lead resubmits; the compliance manager approves the review and
 * the risk approver approves it from the Approvals page, which binds the score to submission 2.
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

async function choose(page: Page, selectId: string, text: string) {
  const value = await page.locator(`#${selectId} option`, { hasText: text }).first().getAttribute("value");
  await page.locator(`#${selectId}`).selectOption(value!);
}

const question = (page: Page, key: string) => page.locator(`[data-question="${key}"]`);
const saved = (page: Page, key: string) => expect(page.getByTestId(`save-${key}`)).toHaveText("Saved", { timeout: 15_000 });

async function decide(page: Page, decision: "Approve" | "Request more evidence", submission: number) {
  await page.getByRole("radio", { name: decision, exact: true }).check();
  if (decision === "Request more evidence") {
    await page.getByLabel("Question for request 1").selectOption("Q5");
    await page.getByLabel("What is needed for request 1").fill("The monitoring coverage report for last month.");
  }
  await page.getByLabel("Rationale").fill(decision === "Approve" ? "Reviewed the answers, the evidence and the score." : "The monitoring coverage figure needs support.");
  await page.getByRole("checkbox", { name: new RegExp(`I have reviewed submission ${submission} `) }).check();
  await page.getByRole("button", { name: "Record decision" }).click();
}

test.describe.configure({ mode: "serial" });

test.describe("Assessments", () => {
  const title = `E2E annual assessment ${Date.now()}`;
  let path = "";

  test("the cyber risk manager sets one up, assigns a section and launches it", async ({ page }) => {
    test.setTimeout(120_000);
    await signInAs(page, "Marcus Oyelaran");
    const nav = page.getByRole("navigation", { name: "Primary" });
    await nav.getByRole("button", { name: "Automated Risk Assessments" }).click();
    await expect(nav.getByRole("link", { name: "Assessment History", exact: true })).toBeVisible();
    await nav.getByRole("link", { name: "All Assessments", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: "All Assessments" })).toBeVisible();
    await expect(page.getByRole("main")).toContainText("Annual enterprise cybersecurity assessment (demo)");

    await page.getByRole("link", { name: "New assessment" }).click();
    await page.waitForURL("**/assessments/new");
    await page.waitForLoadState("networkidle");
    await choose(page, "asm-template", "Enterprise cybersecurity risk assessment");
    await page.getByLabel("Title", { exact: true }).fill(title);
    await page.getByLabel("Scope", { exact: true }).fill("The whole organization, every business unit (e2e).");
    await choose(page, "asm-owner", "Margaret Sullivan");
    await choose(page, "asm-assessor", "Tomasz Kowalczyk");
    await page.getByRole("checkbox", { name: /Andre Dubois/ }).check();
    await page.getByRole("button", { name: "Set up the assessment" }).click();
    await page.waitForURL(/\/assessments\/ASM-\d{4}-\d{4,}$/);
    path = new URL(page.url()).pathname;
    await expect(page.getByTestId("assessment-header")).toContainText("Draft");
    await expect(page.getByTestId("assessment-header")).toContainText(title);

    await open(page, `${path}?tab=assignments`);
    await choose(page, "assign-key", "S2 Protection and detection");
    await choose(page, "assign-assignee", "Priya Raman");
    await page.getByRole("button", { name: "Assign", exact: true }).click();
    await expect(page.getByTestId("assessment-assignments").locator('tr[data-assignment="S2"]')).toContainText("Priya Raman");

    await open(page, path);
    await page.getByRole("button", { name: "Launch the assessment" }).click();
    await expect(page.getByTestId("assessment-header")).toContainText("Assigned");
  });

  test("the analyst answers her section; the lead assessor answers the rest, summarises and submits", async ({ page }) => {
    test.setTimeout(120_000);
    await switchTo(page, "Priya Raman");
    await open(page, `${path}?tab=questionnaire`);
    await expect(question(page, "Q1").getByRole("radio", { name: "Yes" })).toBeDisabled();
    await page.locator("#ans-Q5").fill("86");
    await saved(page, "Q5");
    await question(page, "Q6").getByRole("radio", { name: "Yes" }).check();
    await saved(page, "Q6");
    await question(page, "Q8").getByRole("radio", { name: "At least yearly" }).check();
    await saved(page, "Q8");
    await expect(page.getByTestId("assessment-header")).toContainText("In progress");

    await switchTo(page, "Tomasz Kowalczyk");
    await open(page, `${path}?tab=questionnaire`);
    await expect(page.locator("#ans-Q5")).toBeDisabled();
    await expect(page.locator("#ans-Q5")).toHaveValue("86");
    await question(page, "Q1").getByRole("radio", { name: "No" }).check();
    await saved(page, "Q1");
    await expect(page.getByTestId("questionnaire-missing")).toContainText("Q2");
    await question(page, "Q1").getByRole("radio", { name: "Yes" }).check();
    await saved(page, "Q1");
    await question(page, "Q3").getByRole("radio", { name: "Partly in place" }).check();
    await saved(page, "Q3");
    await expect(page.getByTestId("questionnaire-missing")).toHaveText("Nothing required is missing.");
    await expect(page.getByTestId("submission-issues")).toContainText("executive summary");

    await open(page, path);
    await page.getByRole("textbox", { name: "Executive summary" }).fill("Governance is in place; monitoring covers most endpoints (e2e).");
    await expect(page.getByText("Not written", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Save summary" }).click();
    await expect(page.getByText("Not written", { exact: true })).toHaveCount(0);

    await open(page, `${path}?tab=questionnaire`);
    await expect(page.getByTestId("submission-issues")).toContainText("Nothing stops submission.");
    await page.getByRole("button", { name: "Submit for review" }).click();
    await expect(page.getByTestId("assessment-header")).toContainText("Submitted");
    await open(page, `${path}?tab=review`);
    await expect(page.getByText("You answered, provided evidence for or submitted this assessment, so you cannot decide its steps.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Record decision" })).toHaveCount(0);
  });

  test("the compliance manager requests more evidence, which returns it to the people answering", async ({ page }) => {
    await switchTo(page, "Andre Dubois");
    await open(page, `${path}?tab=review`);
    await decide(page, "Request more evidence", 1);
    await expect(page.getByTestId("assessment-header")).toContainText("In progress");
    await open(page, `${path}?tab=evidence`);
    const request = page.getByTestId("evidence-requests").locator('[data-request="Q5"]');
    await expect(request).toHaveAttribute("data-request-status", "OPEN");
    await expect(request).toContainText("while reviewing submission 1");
  });

  test("the analyst provides the evidence and the lead assessor resubmits", async ({ page }) => {
    test.setTimeout(120_000);
    await switchTo(page, "Priya Raman");
    await open(page, `${path}?tab=evidence`);
    const request = page.getByTestId("evidence-requests").locator('[data-request="Q5"]');
    await request.getByLabel("Response").fill("The coverage report is in the evidence library (e2e).");
    await request.getByRole("button", { name: "Mark provided" }).click();
    await expect(request).toHaveAttribute("data-request-status", "PROVIDED");

    await switchTo(page, "Tomasz Kowalczyk");
    await open(page, `${path}?tab=questionnaire`);
    await expect(page.getByTestId("submission-issues")).toContainText("Nothing stops submission.");
    await page.getByRole("button", { name: "Submit for review" }).click();
    await expect(page.getByTestId("assessment-header")).toContainText("Submitted");
  });

  test("the review is approved, then the risk approver approves it from the Approvals page", async ({ page }) => {
    test.setTimeout(120_000);
    await switchTo(page, "Andre Dubois");
    await open(page, `${path}?tab=review`);
    await decide(page, "Approve", 2);
    await expect(page.getByTestId("assessment-header")).toContainText("Under review");
    await expect(page.locator('section[data-run="2"] tr[data-step="assessment_approval"]')).toContainText("Pending");

    await switchTo(page, "Helen Ashby");
    await open(page, "/approvals");
    const number = path.split("/").pop() ?? "";
    await page.getByTestId("assessment-approvals").getByRole("link", { name: number }).click();
    await page.waitForURL(/tab=review/);
    await page.waitForLoadState("networkidle");
    await decide(page, "Approve", 2);
    await expect(page.getByTestId("assessment-header")).toContainText("Approved");
    await expect(page.getByTestId("assessment-header")).toContainText("/ 100");

    await open(page, `${path}?tab=submissions`);
    const rows = page.getByTestId("assessment-submissions");
    await expect(rows.locator("tr[data-submission]")).toHaveCount(2);
    await expect(rows.locator('tr[data-submission="2"]')).toContainText("Approved");
    await expect(rows.locator('tr[data-submission="1"]')).not.toContainText("Approved");

    await open(page, `${path}/submissions/1`);
    await expect(page.getByTestId("assessment-submission")).toBeVisible();
    await expect(page.getByTestId("answer-Q5")).toContainText("86");
    await expect(page.getByTestId("answer-Q3")).toContainText("Partly in place");

    await open(page, "/assessments/history");
    await expect(page.getByTestId("assessment-history")).toContainText(number);
  });
});
