import { expect, test, type Page } from "@playwright/test";

/**
 * Control testing and deficiencies (G12) through the browser: the IT controls tester records a
 * failing test of a control and submits it and is not offered the review, internal audit concludes
 * the review, which records the control deficiency finding and its remediation action, and
 * finalizes the deficiency's classification. The deficiency then shows in the Control Deficiencies
 * register and the control's Testing tab shows the result.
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

const isoDay = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

test.describe.configure({ mode: "serial" });

test.describe("control testing and deficiencies", () => {
  const name = `Leaver access removal ${Date.now()}`;
  let controlCode = "";
  let testNumber = "";
  let findingNumber = "";

  test("the tester records a failing test and submits it, and is not offered the review", async ({ page }) => {
    await signInAs(page, "Marcus Oyelaran");
    await page.goto("/controls/new");
    await page.getByLabel("Control name").fill(name);
    await page.getByRole("button", { name: "Create control" }).click();
    await page.waitForURL(/\/controls\/CTL-\d{4}-\d{4,}$/);
    controlCode = page.url().split("/").pop()!;

    await switchTo(page, "Noor Haddad");
    const nav = page.getByRole("navigation", { name: "Primary" });
    await nav.getByRole("button", { name: "Compliance" }).click();
    await nav.getByRole("link", { name: "Controls", exact: true }).click();
    const tabs = page.getByRole("navigation", { name: "Controls sections" });
    await expect(tabs.getByRole("link", { name: "Testing", exact: true })).toBeVisible();
    await expect(tabs.getByRole("link", { name: "Deficiencies", exact: true })).toBeVisible();

    await open(page, `/controls/tests/new?control=${controlCode}`);
    await page.getByLabel("Period tested from").fill(isoDay(-90));
    await page.getByLabel("Period tested to").fill(isoDay(-1));
    await page.getByLabel("Procedure performed").fill("Compared the leaver report with active accounts for a sample of leavers.");
    await page.getByLabel("Expected result").fill("Every leaver's access is removed within one day.");
    await page.getByLabel("Sample size").fill("20");
    await page.getByLabel("Exceptions found").fill("4");
    await page.getByLabel("Actual result").fill("Four of twenty leavers still had active accounts after a week.");
    await page.getByLabel("Design conclusion").selectOption("EFFECTIVE");
    await page.getByLabel("Operating conclusion").selectOption("INEFFECTIVE");
    await page.getByLabel("Working papers").fill("WP-LVR-Q4");
    await page.getByLabel("Severity").selectOption("HIGH");
    await page.getByLabel("Proposed classification").selectOption("SIGNIFICANT_DEFICIENCY");
    await page.getByLabel("Root cause").fill("Leaver tickets are closed before access is removed.");
    await page.getByLabel("Impact", { exact: true }).fill("Former staff could still sign in to finance systems.");
    await page.getByRole("button", { name: "Record test" }).click();
    await page.waitForURL(/\/controls\/tests\/TST-\d{4}-\d{4,}$/);
    testNumber = page.url().split("/").pop()!;
    await expect(page.getByTestId("control-test-header")).toContainText("Draft");

    await open(page, `/controls/tests/${testNumber}?tab=review`);
    await page.getByRole("button", { name: "Submit for review" }).click();
    await expect(page.getByTestId("control-test-header")).toContainText("Awaiting review");
    await expect(page.getByText("Your role does not include reviewing control tests.")).toBeVisible();
    await expect(page.getByRole("form", { name: "Conclude the review" })).toHaveCount(0);
  });

  test("internal audit concludes the review, recording the deficiency and its remediation action", async ({ page }) => {
    await signInAs(page, "Olivia Grant");
    await page.goto("/workspace");
    await expect(page.getByTestId("my-control-tests").locator(`[data-test="${testNumber}"]`)).toBeVisible();

    await open(page, `/controls/tests/${testNumber}?tab=review`);
    const review = page.getByRole("form", { name: "Conclude the review" });
    await review.getByLabel("Review notes").fill("Reperformed five leavers from the sample; agree the control did not operate.");
    await review.getByLabel("Remediation owner").selectOption({ label: "Lucia Ferrari — Infrastructure Security Lead" });
    await review.getByLabel("Remediation due").fill(isoDay(30));
    await review.getByLabel("Remediation action").fill("Remove access before closing leaver tickets");
    await review.getByRole("button", { name: "Conclude: record the deficiency" }).click();

    await expect(page.getByTestId("control-test-header")).toContainText("Reviewed");
    await expect(page.getByTestId("control-test-header")).toContainText("Deficiency found");
    const link = page.getByRole("link", { name: /^FND-\d{4}-\d{4,}$/ });
    await expect(link).toBeVisible();
    findingNumber = (await link.textContent())!.trim();
    await expect(page.getByRole("link", { name: /^RMD-\d{4}-\d{4,}$/ })).toBeVisible();

    await link.click();
    await page.waitForURL(`**/findings/${findingNumber}`);
    await page.waitForLoadState("networkidle");
    await expect(page.getByTestId("finding-header")).toContainText("Control deficiency");
    await expect(page.getByText(`Found by ${testNumber}`)).toBeVisible();
    await expect(page.getByText("Significant deficiency (by Noor Haddad)")).toBeVisible();
    await expect(page.getByText("Required: the deficiency stays open until a later reviewed test passes")).toBeVisible();

    const finalize = page.getByRole("form", { name: "Finalize the classification" });
    await finalize.getByLabel("Final classification").selectOption("SIGNIFICANT_DEFICIENCY");
    await finalize.getByLabel("Rationale").fill("Four of twenty leavers kept access; no compensating control covers finance.");
    await finalize.getByRole("button", { name: "Finalize classification" }).click();
    await expect(page.getByText(/Significant deficiency — by Olivia Grant/)).toBeVisible();
    await expect(page.getByRole("form", { name: "Finalize the classification" })).toHaveCount(0);
  });

  test("the deficiency is in the register and the control's Testing tab shows the result", async ({ page }) => {
    await signInAs(page, "Andre Dubois");
    await page.goto(`/controls/deficiencies?controlCode=${controlCode}`);
    await expect(page.getByRole("heading", { name: "Control deficiencies" })).toBeVisible();
    await expect(page.getByRole("link", { name: findingNumber })).toBeVisible();
    await expect(page.getByRole("link", { name: testNumber })).toBeVisible();

    await page.goto(`/controls/${controlCode}?tab=testing`);
    await expect(page.getByRole("link", { name: testNumber }).first()).toBeVisible();
    await page.goto("/controls/overview");
    await expect(page.getByRole("heading", { name: "Controls overview" })).toBeVisible();
    await expect(page.getByText("Never tested").first()).toBeVisible();
  });
});
