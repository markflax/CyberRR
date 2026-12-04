import { expect, test, type Page } from "@playwright/test";

/**
 * Automated findings and proposed risks (G16) through the browser: the cyber risk manager launches
 * an assessment on the enterprise template; the lead assessor answers that tabletop exercises run
 * only when prompted and submits, so the template's finding rule F1 proposes a finding citing the
 * rule, the question and the answer. The cyber risk manager finds it in Assessment Findings and on
 * My Work, cannot propose a risk from it until it is triaged, accepts it with a named owner, and
 * proposes a risk, which is a Draft, unassessed risk linked back to the finding.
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

const RULE_TITLE = "Incident response plan not exercised regularly";

test.describe.configure({ mode: "serial" });

test.describe("Automated findings", () => {
  const title = `E2E findings assessment ${Date.now()}`;
  let path = "";
  let findingNumber = "";

  test("an assessment is launched and submitted with an answer that matches a finding rule", async ({ page }) => {
    test.setTimeout(180_000);
    await signInAs(page, "Marcus Oyelaran");
    await open(page, "/assessments/new");
    await choose(page, "asm-template", "Enterprise cybersecurity risk assessment");
    await page.getByLabel("Title", { exact: true }).fill(title);
    await page.getByLabel("Scope", { exact: true }).fill("The whole organization (automated findings e2e).");
    await choose(page, "asm-owner", "Margaret Sullivan");
    await choose(page, "asm-assessor", "Tomasz Kowalczyk");
    await page.getByRole("checkbox", { name: /Andre Dubois/ }).check();
    await page.getByRole("button", { name: "Set up the assessment" }).click();
    await page.waitForURL(/\/assessments\/ASM-\d{4}-\d{4,}$/);
    path = new URL(page.url()).pathname;
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: "Launch the assessment" }).click();
    await expect(page.getByTestId("assessment-header")).toContainText("Assigned");

    await switchTo(page, "Tomasz Kowalczyk");
    await open(page, `${path}?tab=questionnaire`);
    await question(page, "Q1").getByRole("radio", { name: "Yes" }).check();
    await saved(page, "Q1");
    await question(page, "Q3").getByRole("radio", { name: "Partly in place" }).check();
    await saved(page, "Q3");
    await page.locator("#ans-Q5").fill("86");
    await saved(page, "Q5");
    await question(page, "Q6").getByRole("radio", { name: "Yes" }).check();
    await saved(page, "Q6");
    await question(page, "Q8").getByRole("radio", { name: "Occasionally, when prompted" }).check();
    await saved(page, "Q8");

    await open(page, path);
    await page.getByRole("textbox", { name: "Executive summary" }).fill("Incident response is exercised only when prompted (e2e).");
    await page.getByRole("button", { name: "Save summary" }).click();
    await expect(page.getByText("Not written", { exact: true })).toHaveCount(0);

    await open(page, `${path}?tab=questionnaire`);
    await expect(page.getByTestId("submission-issues")).toContainText("Nothing stops submission.");
    await page.getByRole("button", { name: "Submit for review" }).click();
    await expect(page.getByTestId("assessment-header")).toContainText("Submitted");
  });

  test("the proposed finding cites the rule, the question and the answer, and waits for triage", async ({ page }) => {
    test.setTimeout(120_000);
    await signInAs(page, "Marcus Oyelaran");
    const number = path.split("/").pop() ?? "";

    await open(page, `${path}?tab=findings`);
    const row = page.getByTestId("assessment-findings").locator("tr[data-finding]", { hasText: RULE_TITLE });
    await expect(row).toContainText("F1 on Q8");
    await expect(row).toContainText("Occasionally, when prompted");
    await expect(row).toContainText("Awaiting triage");
    findingNumber = (await row.getAttribute("data-finding")) ?? "";
    expect(findingNumber).toMatch(/^FND-\d{4}-\d{4,}$/);

    // The Automated Risk Assessments group is already open on an assessment page.
    await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Assessment Findings", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Assessment Findings" })).toBeVisible();
    await expect(page.getByRole("main")).toContainText("waiting for you to triage");
    await page.getByRole("link", { name: "Awaiting triage", exact: true }).click();
    await expect(page.getByRole("main").getByRole("link", { name: findingNumber })).toBeVisible();

    await open(page, "/workspace");
    await expect(page.getByTestId("findings-to-triage")).toContainText(findingNumber);

    await open(page, `/findings/${findingNumber}`);
    const header = page.getByTestId("finding-header");
    await expect(header.getByText("Proposed, awaiting triage", { exact: true })).toBeVisible();
    await expect(header.getByRole("link", { name: "Propose a risk" })).toHaveCount(0);
    const citation = page.getByTestId("finding-citation");
    await expect(citation).toContainText(number);
    await expect(citation).toContainText("F1");
    await expect(citation).toContainText("Q8");
    await expect(citation).toContainText("Occasionally, when prompted");
    await expect(citation).toContainText("Awaiting triage");
  });

  test("the finding is accepted in triage and a Draft, unassessed risk is proposed from it", async ({ page }) => {
    test.setTimeout(120_000);
    await signInAs(page, "Marcus Oyelaran");
    await open(page, `/findings/${findingNumber}`);
    await page.getByRole("button", { name: "Accept finding" }).click();
    const accept = page.getByRole("form", { name: "Accept the proposed finding" });
    await accept.getByLabel("Owner").selectOption({ label: "Lucia Ferrari — Infrastructure Security Lead" });
    await accept.getByLabel("Note").fill("Confirmed with the incident response lead (e2e).");
    await accept.getByRole("button", { name: "Confirm: accept" }).click();
    const header = page.getByTestId("finding-header");
    await expect(header.getByText("Open", { exact: true })).toBeVisible();
    await expect(page.getByTestId("finding-citation")).toContainText("Accepted by Marcus Oyelaran");

    await header.getByRole("link", { name: "Propose a risk" }).click();
    await expect(page).toHaveURL(new RegExp(`/risks/new\\?fromFinding=${findingNumber}$`));
    await expect(page.getByText("This form is prefilled from finding")).toBeVisible();
    await expect(page.getByLabel("Risk title")).toHaveValue(RULE_TITLE);
    await page.getByLabel("Risk category").selectOption({ label: "Incident response" });
    await page.locator("#threatOrCondition").fill("an incident response plan that is exercised only when someone asks for it");
    await page.locator("#riskEvent").fill("a major incident is handled slowly because the plan was never rehearsed");
    await page.locator("#affectedAssetOrProcess").fill("incident response");
    await page.locator("#businessConsequence").fill("longer outages and a larger breach before containment");
    await page.getByRole("button", { name: "Create risk" }).click();

    await page.waitForURL(/\/risks\/CYB-\d{4}-\d{4}$/);
    const riskNumber = page.url().split("/").pop()!;
    // The proposed risk is a Draft and unassessed; nothing is approved or scored by triage.
    await expect(page.getByText("Draft").first()).toBeVisible();
    await expect(page.getByLabel("Risk position").getByText("Unassessed")).toHaveCount(3);

    await open(page, `/findings/${findingNumber}?tab=relationships`);
    await expect(page.getByRole("row", { name: new RegExp(riskNumber) }).getByText("Risk proposed from this finding")).toBeVisible();

    await open(page, `${path}?tab=findings`);
    const row = page.getByTestId("assessment-findings").locator(`tr[data-finding="${findingNumber}"]`);
    await expect(row).toContainText("Accepted by Marcus Oyelaran");
    await expect(row).toContainText("Risk proposed");
  });
});
