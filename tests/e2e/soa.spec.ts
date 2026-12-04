import { expect, test, type Page } from "@playwright/test";
import { ensurePrimaryNavExpanded, openNavSection, primaryNav } from "./helpers/navigation";

/**
 * Statement of Applicability (G13) through the browser, on the demo statement built from the
 * ISO/IEC 27001:2022 identifiers: the compliance manager prepares a change (an entry's decision and
 * an organization control beyond Annex A) and submits it, and is not offered the approval; the
 * CISO approves it from the Approvals page, which publishes the next version; the published version
 * is exported as CSV and printed, and a reader without export rights is refused the export.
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

test.describe.configure({ mode: "serial" });

test.describe("Statement of Applicability", () => {
  const justification = `Treats the venue network risks in the register, reviewed ${Date.now()} (e2e).`;
  let soaPath = "";
  let published = 0;

  test("the compliance manager prepares a change and submits it, and is not offered the approval", async ({ page }) => {
    await signInAs(page, "Andre Dubois");
    await ensurePrimaryNavExpanded(page);
    await openNavSection(page, "Compliance");
    const nav = primaryNav(page);
    await nav.getByRole("link", { name: "Statement of Applicability" }).click();
    await page.waitForURL("**/soa");
    await nav.getByRole("link", { name: "Controls", exact: true }).click();
    await expect(page.getByRole("navigation", { name: "Controls sections" }).getByRole("link", { name: "Assessments", exact: true })).toBeVisible();
    await page.getByTestId("soa-list").getByRole("link", { name: /Statement of Applicability \(demo\)/ }).click();
    await page.waitForURL(/\/soa\/[^/?]+$/);
    soaPath = new URL(page.url()).pathname;
    await expect(page.getByTestId("soa-header")).toContainText("Draft");
    await expect(page.getByTestId("soa-header")).toContainText("Left out");
    await expect(page.getByTestId("soa-disclaimer")).toBeVisible();

    await page.getByTestId("soa-entries").getByRole("link", { name: "A.6.3", exact: true }).click();
    await page.waitForURL(/\/entries\//);
    await page.waitForLoadState("networkidle");
    await expect(page.getByText("Not held: the platform ships identifiers only")).toBeVisible();
    await page.getByLabel("Justification for inclusion").fill(justification);
    await page.getByLabel("Implementation status").selectOption("PARTIALLY_IMPLEMENTED");
    await Promise.all([page.waitForResponse((r) => r.request().method() === "POST" && r.ok()), page.getByRole("button", { name: "Save entry" }).click()]);
    await expect(page.getByRole("button", { name: "Save entry" })).toBeEnabled();
    await page.reload();
    await expect(page.getByLabel("Justification for inclusion")).toHaveValue(justification);

    await open(page, `${soaPath}/controls/new`);
    await page.getByRole("button", { name: "Add to the statement" }).click();
    await page.waitForURL(/\/entries\//);
    await page.waitForLoadState("networkidle");
    await expect(page.getByTestId("soa-entry-header")).toContainText("Organization control");
    await page.getByLabel("Applicable", { exact: true }).check();
    await page.getByLabel("Justification for inclusion").fill("Organization control beyond Annex A, added for the venue estate (e2e).");
    await page.getByLabel("Implementation status").selectOption("PLANNED");
    await page.getByLabel("Responsible owner").selectOption({ label: "Nicole Brandt" });
    await page.getByRole("button", { name: "Save entry" }).click();
    await expect(page.getByTestId("soa-entry-header")).toContainText("Planned");

    await open(page, soaPath);
    await expect(page.getByTestId("submission-issues")).toHaveCount(0);
    await page.getByRole("button", { name: "Submit for approval" }).click();
    await expect(page.getByTestId("soa-header")).toContainText("In review");
    await open(page, `${soaPath}?tab=approval`);
    await expect(page.getByText("You submitted or edited this statement since it was last published, so you cannot approve this run.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Record decision" })).toHaveCount(0);
  });

  test("the CISO approves it from Approvals, which publishes the next version", async ({ page }) => {
    await signInAs(page, "Dana Whitfield");
    await open(page, "/approvals");
    await expect(page.getByText("Statement of Applicability approvals", { exact: true })).toBeVisible();
    await page.getByRole("link", { name: /Statement of Applicability \(demo\)/ }).click();
    await page.waitForURL(/tab=approval/);
    await page.waitForLoadState("networkidle");
    const form = page.getByRole("form", { name: /Statement of Applicability approval for/ });
    await form.getByLabel("Approve and publish").check();
    await form.getByLabel("Rationale").fill("Decisions and justifications checked against the risk register (e2e).");
    await form.getByRole("checkbox").check();
    await form.getByRole("button", { name: "Record decision" }).click();
    await expect(page.getByTestId("soa-header")).toContainText("Draft");

    await open(page, `${soaPath}?tab=versions`);
    const latest = page.getByTestId("soa-versions").locator("tr[data-version]").first();
    published = Number(await latest.getAttribute("data-version"));
    expect(published).toBeGreaterThanOrEqual(2);
    await latest.getByRole("link", { name: `Version ${published}` }).click();
    await expect(page.getByTestId("soa-version-header")).toContainText("Dana Whitfield");
    await expect(page.getByTestId("soa-diff")).toContainText("A.6.3");
  });

  test("the published version is exported and printed, and a reader without export rights is refused", async ({ page }) => {
    await signInAs(page, "Olivia Grant");
    const exportUrl = `/api/v1${soaPath}/export?version=${published}`;
    const csv = await page.request.get(exportUrl);
    expect(csv.status()).toBe(200);
    expect(csv.headers()["content-type"]).toContain("text/csv");
    expect(csv.headers()["content-disposition"]).toMatch(new RegExp(`statement-of-applicability-iso-iec-27001-v${published}\\.csv`));
    const body = await csv.text();
    expect(body).toContain("Reference,Source,Title,Description,Applicability");
    expect(body).toContain(justification);
    expect(body).toContain("Approved by Dana Whitfield on");
    expect(body).toContain("Organization control");
    expect((await page.request.get(exportUrl)).ok()).toBe(true);
    expect(await (await page.request.get(exportUrl)).text()).toBe(body);

    await open(page, `${soaPath}/print?version=${published}`);
    await expect(page.getByTestId("soa-print-approval")).toContainText(`Version ${published}, approved by Dana Whitfield`);
    await expect(page.getByTestId("soa-print")).toContainText(justification);

    await switchTo(page, "Jamie Park");
    await open(page, soaPath);
    await expect(page.getByTestId("soa-header")).toBeVisible();
    await expect(page.getByRole("link", { name: /Export version/ })).toHaveCount(0);
    expect((await page.request.get(exportUrl)).status()).toBe(403);
  });
});
