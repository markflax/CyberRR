import { expect, test, type Page } from "@playwright/test";

/**
 * Exception management, through the browser:
 * request from a risk → save and resume the wizard → submit → the submitter is refused as
 * approver → security concurrence → business risk acceptance by the named owner → active and
 * valid in the register → shown on the linked risk, whose approved rating is unchanged.
 */

async function signInAs(page: Page, name: string) {
  await page.goto("/login");
  const persona = page.getByLabel("Sign in as demonstration persona", { exact: true });
  const value = await persona.locator("option", { hasText: name }).getAttribute("value");
  await persona.selectOption(value!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL("**/dashboard");
}

async function signOut(page: Page) {
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL("**/login**");
}

const isoDay = (offsetDays: number) => new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);

async function saveAndContinue(page: Page, nextStep: number) {
  await page.getByRole("button", { name: "Save and continue" }).click();
  await expect(page.getByText(`Step ${nextStep} of 7`)).toBeVisible();
}

async function decide(page: Page, choice: string, rationale: string) {
  await page.getByRole("radio", { name: choice, exact: true }).check();
  await page.getByLabel("Rationale", { exact: true }).fill(rationale);
  await page.getByRole("checkbox", { name: /I have reviewed version 1/ }).check();
  await page.getByRole("button", { name: "Record decision" }).click();
}

test("an exception is requested from a risk, approved by others and shown as active on the risk", async ({ page }) => {
  const title = `E2E legacy venue switches without firmware updates ${Date.now()}`;

  // ── Risk manager starts the request from a risk
  await signInAs(page, "Marcus Oyelaran");
  await page.goto("/risks?q=Flat+venue+networks");
  await page.getByRole("link", { name: /Flat venue networks/ }).first().click();
  await page.waitForURL(/\/risks\/CYB-\d{4}-\d{4}$/);
  const riskUrl = page.url();
  const riskPosition = (await page.getByLabel("Risk position", { exact: true }).textContent()) ?? "";
  await page.getByRole("navigation", { name: "Risk sections" }).getByRole("link", { name: "Exceptions", exact: true }).click();
  await page.getByRole("link", { name: "Request exception" }).click();

  await expect(page.getByText(/Requested from risk/)).toBeVisible();
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByLabel("Category", { exact: true }).selectOption({ label: "Network security" });
  await page.getByRole("button", { name: "Create draft and continue" }).click();
  await page.waitForURL(/\/exceptions\/EXC-\d{4}-\d{6}\/edit$/);
  const exceptionNumber = page.url().split("/").at(-2)!;

  // ── Step 1, then leave and resume
  await page.getByLabel("Description", { exact: true }).fill("Twelve venue switches run firmware that the vendor no longer updates.");
  await page.getByLabel("Business purpose", { exact: true }).fill("The switches carry production traffic for EMEA venues until replacement.");
  await page.getByLabel("Alternatives considered", { exact: true }).fill("Immediate replacement; rejected because stock arrives next quarter.");
  await page.getByLabel("Business impact if the exception is denied", { exact: true }).fill("Twelve venues would lose production networking.");
  await saveAndContinue(page, 2);
  await page.goto("/exceptions/register");
  await page.goto(`/exceptions/${exceptionNumber}`);
  await page.getByRole("link", { name: "Continue editing" }).click();
  await expect(page.getByText("Step 2 of 7")).toBeVisible();
  await page.getByRole("button", { name: /Identification and justification/ }).click();
  await expect(page.getByLabel("Business purpose", { exact: true })).toHaveValue("The switches carry production traffic for EMEA venues until replacement.");
  await page.getByRole("button", { name: /Policy deviation, scope and ownership/ }).click();

  // ── Step 2: deviation, ownership and scope
  await page.getByLabel("Policy or standard", { exact: true }).fill("Network Security Standard NSS-02");
  await page.getByLabel("Requirement not met", { exact: true }).fill("Network devices run vendor-supported firmware.");
  await page.getByLabel("Expected compliant state", { exact: true }).fill("Supported firmware on every switch.");
  await page.getByLabel("Actual noncompliant state", { exact: true }).fill("Twelve switches run unsupported firmware.");
  await page.getByLabel("Reason for the deviation", { exact: true }).fill("Replacement stock is not available until next quarter.");
  await page.getByLabel("Exception owner", { exact: true }).selectOption({ label: "Nicole Brandt — SVP Venue Operations" });
  await page.getByLabel("Accountable risk owner", { exact: true }).selectOption({ label: "Nicole Brandt — SVP Venue Operations" });
  await page.getByRole("button", { name: "Add scope item" }).click();
  await page.getByLabel("Scope item 1 identifier", { exact: true }).fill("SW-EMEA-01 to SW-EMEA-12");
  await saveAndContinue(page, 3);

  // ── Step 3: four independently assessed positions
  await page.getByLabel("Threat scenario", { exact: true }).fill("An attacker exploits a firmware flaw on a venue switch to intercept production traffic.");
  await page.locator('input[name="inherentLikelihood"][value="4"]').check();
  await page.locator("#dim-OPERATIONAL").selectOption("4");
  await page.getByLabel("Rationale for the inherent assessment", { exact: true }).fill("Known flaws and no vendor fixes.");
  await page.locator('input[name="residualLikelihood"][value="2"]').check();
  await page.locator('input[name="residualImpact"][value="4"]').check();
  await page.getByLabel("Rationale for the current residual assessment", { exact: true }).fill("Switch management is isolated and segmented.");
  await page.locator('input[name="projectedLikelihood"][value="2"]').check();
  await page.locator('input[name="projectedImpact"][value="3"]').check();
  await page.getByLabel("Basis for the projected estimate", { exact: true }).fill("Port security limits what can connect.");
  await page.locator('input[name="targetLikelihood"][value="1"]').check();
  await page.locator('input[name="targetImpact"][value="2"]').check();
  await page.getByLabel("Basis for the target estimate", { exact: true }).fill("Supported switches after replacement.");
  await page.getByLabel("Confidence in this assessment", { exact: true }).selectOption("MEDIUM");
  await saveAndContinue(page, 4);

  // ── Step 4: a compensating control in place, with evidence
  await page.getByRole("button", { name: "Add compensating control" }).click();
  const control = page.getByLabel("Control", { exact: true });
  const segmentation = await control.locator("option", { hasText: "Network segmentation" }).getAttribute("value");
  await control.selectOption(segmentation!);
  await page.getByLabel("Design effectiveness", { exact: true }).selectOption("EFFECTIVE");
  await page.getByLabel("Operating effectiveness", { exact: true }).selectOption("PARTIALLY_EFFECTIVE");
  await page.getByLabel("Evidence reference", { exact: true }).fill("Segmentation test ST-2026-12");
  await page.getByLabel("Monitoring approach", { exact: true }).fill("Monthly review of switch logs by the network team.");
  await saveAndContinue(page, 5);

  // ── Step 5: exit plan and period within the Moderate maximum
  await expect(page.getByText(/180 days for a Moderate current residual rating/)).toBeVisible();
  await page.getByLabel("Exit strategy", { exact: true }).fill("Replace all twelve switches with supported models.");
  await page.getByLabel("Requested effective date", { exact: true }).fill(isoDay(0));
  await page.getByLabel("Requested expiration date", { exact: true }).fill(isoDay(60));
  await page.getByLabel("Remediation target date", { exact: true }).fill(isoDay(50));
  await saveAndContinue(page, 6);
  await saveAndContinue(page, 7);

  await expect(page.getByText("The request is complete and ready to submit.")).toBeVisible();
  await page.getByRole("button", { name: "Submit for approval" }).click();
  await page.waitForURL(new RegExp(`/exceptions/${exceptionNumber}\\?tab=approvals&submitted=1$`));
  await expect(page.getByTestId("exception-summary").getByText("Under Review", { exact: true })).toBeVisible();

  // ── The requester cannot decide any step of their own exception
  await expect(page.getByRole("button", { name: "Record decision" })).toHaveCount(0);
  await expect(page.getByText("Segregation of duties: you requested this exception.").first()).toBeVisible();
  await signOut(page);

  // ── The CISO gives security concurrence from her approvals queue
  await signInAs(page, "Dana Whitfield");
  await page.goto("/exceptions/approvals");
  await page.getByRole("link", { name: title }).click();
  await decide(page, "Concur", "Segmentation is tested and the replacement plan is funded.");
  await expect(page.getByRole("button", { name: "Record decision" })).toHaveCount(0);
  await signOut(page);

  // ── The named accountable risk owner accepts the risk
  await signInAs(page, "Nicole Brandt");
  const nav = page.getByRole("navigation", { name: "Primary" });
  await nav.getByRole("button", { name: "Risk" }).click();
  await nav.getByRole("link", { name: "Exceptions", exact: true }).click();
  await expect(page.getByRole("navigation", { name: "Exceptions sections" }).getByRole("link", { name: /My Approvals/ }).getByTestId("nav-count")).toBeVisible();
  await page.goto(`/exceptions/${exceptionNumber}?tab=approvals`);
  await decide(page, "Accept the risk", "I accept the residual risk for sixty days while the switches are replaced.");
  const summary = page.getByTestId("exception-summary");
  await expect(summary.getByText("Active", { exact: true })).toBeVisible();
  await expect(summary.getByText("Valid", { exact: true })).toBeVisible();
  await expect(page.getByText(/accepted .* residual risk/).first()).toBeVisible();

  // ── Active and valid in the register
  await page.goto(`/exceptions/register?q=${encodeURIComponent(title)}`);
  const row = page.getByRole("row", { name: new RegExp(exceptionNumber) });
  await expect(row.getByText("Active")).toBeVisible();
  await expect(row.getByText("Valid", { exact: true })).toBeVisible();

  // ── Shown on the linked risk, whose approved position has not changed
  await page.goto(`${riskUrl}?tab=exceptions`);
  await expect(page.getByRole("link", { name: exceptionNumber })).toBeVisible();
  await expect(page.getByLabel("Risk position", { exact: true })).toHaveText(riskPosition);

  // ── The audit history records the whole flow
  await page.goto(`/exceptions/${exceptionNumber}?tab=activity`);
  for (const action of ["exception.created", "exception.submitted", "exception.concurrence_given", "exception.risk_accepted", "exception.approved"]) {
    await expect(page.getByText(action, { exact: true }).first()).toBeVisible();
  }
});

test("a read-only user sees the exception register but no request, approval or audit entries", async ({ page }) => {
  await signInAs(page, "Jamie Park");
  const nav = page.getByRole("navigation", { name: "Primary" });
  await nav.getByRole("button", { name: "Risk" }).click();
  await nav.getByRole("link", { name: "Exceptions", exact: true }).click();
  const tabs = page.getByRole("navigation", { name: "Exceptions sections" });
  await expect(tabs.getByRole("link", { name: "Register", exact: true })).toBeVisible();
  for (const hidden of ["My Approvals", "History"]) {
    await expect(tabs.getByRole("link", { name: hidden, exact: true })).toHaveCount(0);
  }
  await page.goto("/exceptions/new");
  await expect(page.getByText("Your role does not allow requesting exceptions.")).toBeVisible();
});
