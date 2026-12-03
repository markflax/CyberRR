import { expect, test, type Page } from "@playwright/test";

/**
 * Exception lifecycle after authorization, through the browser. Each test creates its own
 * exception so the suite can run repeatedly against the same test database:
 * - renewal as a new approved version, a periodic review, suspension and reinstatement, and
 *   closure validated by someone independent of the request;
 * - an emergency exception approved by the CISO alone and revoked by its retrospective review.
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

async function decide(page: Page, choice: string, rationale: string, version = 1) {
  await page.getByRole("radio", { name: choice, exact: true }).check();
  await page.getByLabel("Rationale", { exact: true }).fill(rationale);
  await page.getByRole("checkbox", { name: new RegExp(`I have reviewed version ${version}`) }).check();
  await page.getByRole("button", { name: "Record decision" }).click();
  await expect(page.getByRole("button", { name: "Record decision" })).toHaveCount(0);
}

/** Opens a lifecycle form on the exception page, fills its fields by label and submits it. */
async function lifecycle(page: Page, button: string, fields: Record<string, string>, submit = button) {
  await page.getByRole("button", { name: button, exact: true }).click();
  const form = page.getByRole("form", { name: button });
  for (const [labelText, value] of Object.entries(fields)) {
    const field = form.getByLabel(labelText, { exact: true });
    if ((await field.evaluate((el) => el.tagName)) === "SELECT") await field.selectOption(value);
    else await field.fill(value);
  }
  await form.getByRole("button", { name: submit, exact: true }).click();
  await expect(form).toHaveCount(0);
}

/** Priya requests a Moderate exception owned by Nicole and submits it; returns its number. */
async function requestException(page: Page, title: string, { emergency = false, expiryDays = 60 } = {}) {
  await signInAs(page, "Priya Raman");
  await page.goto("/exceptions/new");
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByLabel("Category", { exact: true }).selectOption({ label: "Network security" });
  if (emergency) await page.getByRole("checkbox", { name: /Emergency exception/ }).check();
  await page.getByRole("button", { name: "Create draft and continue" }).click();
  await page.waitForURL(/\/exceptions\/EXC-\d{4}-\d{6}\/edit$/);
  const exceptionNumber = page.url().split("/").at(-2)!;
  if (emergency) await expect(page.getByText(/Approved by the CISO alone, for at most 72 hours/)).toBeVisible();

  await page.getByLabel("Description", { exact: true }).fill("Venue switches run firmware that the vendor no longer updates.");
  await page.getByLabel("Business purpose", { exact: true }).fill("The switches carry production traffic for venues until replacement.");
  await page.getByLabel("Alternatives considered", { exact: true }).fill("Immediate replacement; rejected because stock arrives next quarter.");
  await page.getByLabel("Business impact if the exception is denied", { exact: true }).fill("Venues would lose production networking.");
  await saveAndContinue(page, 2);
  await page.getByLabel("Policy or standard", { exact: true }).fill("Network Security Standard NSS-02");
  await page.getByLabel("Requirement not met", { exact: true }).fill("Network devices run vendor-supported firmware.");
  await page.getByLabel("Expected compliant state", { exact: true }).fill("Supported firmware on every switch.");
  await page.getByLabel("Actual noncompliant state", { exact: true }).fill("Some switches run unsupported firmware.");
  await page.getByLabel("Reason for the deviation", { exact: true }).fill("Replacement stock is not available until next quarter.");
  await page.getByLabel("Exception owner", { exact: true }).selectOption({ label: "Nicole Brandt — SVP Venue Operations" });
  await page.getByLabel("Accountable risk owner", { exact: true }).selectOption({ label: "Nicole Brandt — SVP Venue Operations" });
  await page.getByRole("button", { name: "Add scope item" }).click();
  await page.getByLabel("Scope item 1 identifier", { exact: true }).fill("SW-VENUE-01 to SW-VENUE-12");
  await saveAndContinue(page, 3);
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
  await page.getByRole("button", { name: "Add compensating control" }).click();
  const control = page.getByLabel("Control", { exact: true });
  await control.selectOption((await control.locator("option", { hasText: "Network segmentation" }).getAttribute("value"))!);
  await page.getByLabel("Design effectiveness", { exact: true }).selectOption("EFFECTIVE");
  await page.getByLabel("Operating effectiveness", { exact: true }).selectOption("PARTIALLY_EFFECTIVE");
  await page.getByLabel("Evidence reference", { exact: true }).fill("Segmentation test ST-2026-12");
  await page.getByLabel("Monitoring approach", { exact: true }).fill("Monthly review of switch logs by the network team.");
  await saveAndContinue(page, 5);
  if (emergency) await expect(page.getByText(/72 hours for an emergency exception/)).toBeVisible();
  await page.getByLabel("Exit strategy", { exact: true }).fill("Replace every affected switch with a supported model.");
  await page.getByLabel("Requested effective date", { exact: true }).fill(isoDay(0));
  await page.getByLabel("Requested expiration date", { exact: true }).fill(isoDay(expiryDays));
  await page.getByLabel("Remediation target date", { exact: true }).fill(isoDay(Math.min(expiryDays, 50)));
  await saveAndContinue(page, 6);
  await saveAndContinue(page, 7);
  await page.getByRole("button", { name: "Submit for approval" }).click();
  await page.waitForURL(new RegExp(`/exceptions/${exceptionNumber}\\?tab=approvals&submitted=1$`));
  await signOut(page);
  return exceptionNumber;
}

test("an exception is renewed, reviewed, suspended, reinstated and closed with independent validation", async ({ page }) => {
  test.setTimeout(240_000);
  const title = `E2E renewable venue switches ${Date.now()}`;
  const exceptionNumber = await requestException(page, title);
  const summary = page.getByTestId("exception-summary");
  const detail = `/exceptions/${exceptionNumber}`;

  await signInAs(page, "Dana Whitfield");
  await page.goto(`${detail}?tab=approvals`);
  await decide(page, "Concur", "Segmentation is tested and the replacement plan is funded.");
  await signOut(page);
  await signInAs(page, "Nicole Brandt");
  await page.goto(`${detail}?tab=approvals`);
  await decide(page, "Accept the risk", "I accept the residual risk while the switches are replaced.");
  await expect(summary.getByText("Active", { exact: true })).toBeVisible();
  await signOut(page);

  // ── The requester records a periodic review and starts a renewal
  await signInAs(page, "Priya Raman");
  await page.goto(detail);
  await lifecycle(page, "Record review", { Outcome: "CONTINUE", "Review notes": "Segmentation checked; replacement on schedule." });
  await page.getByRole("link", { name: "Renewals and Reviews" }).click();
  await expect(page.getByRole("cell", { name: "Segmentation checked; replacement on schedule." })).toBeVisible();

  await lifecycle(
    page,
    "Request renewal",
    {
      "Why is more time needed?": "Replacement switches slipped a quarter because of supplier delays.",
      "Remediation progress since the last authorization": "Half of the switches are replaced and the rest are scheduled.",
    },
    "Start renewal",
  );
  await page.waitForURL(new RegExp(`${detail}/edit$`));
  await expect(page.getByRole("heading", { name: `Renew ${exceptionNumber}` })).toBeVisible();
  await expect(page.getByText("Renewal 1", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /Remediation and exit strategy/ }).click();
  await expect(page.getByLabel("Requested effective date", { exact: true })).toHaveAttribute("readonly", "");
  await expect(page.getByLabel("Requested effective date", { exact: true })).toHaveValue(isoDay(61));
  await page.getByLabel("Requested expiration date", { exact: true }).fill(isoDay(150));
  await saveAndContinue(page, 6);
  await saveAndContinue(page, 7);
  await page.getByRole("button", { name: "Submit renewal" }).click();
  await page.waitForURL(new RegExp(`${detail}\\?tab=approvals&submitted=1$`));
  await expect(page.getByText("Renewal submitted. The current authorization continues unchanged until the renewal is approved.")).toBeVisible();
  await expect(summary.getByText("Renewal Pending", { exact: true })).toBeVisible();
  await expect(summary.getByText("Valid", { exact: true })).toBeVisible();
  await page.goto("/exceptions/renewals");
  await expect(page.getByRole("link", { name: exceptionNumber })).toBeVisible();
  await signOut(page);

  // ── The renewal is approved like the original request
  await signInAs(page, "Dana Whitfield");
  await page.goto(`${detail}?tab=approvals`);
  await decide(page, "Concur", "Progress is credible and the controls still operate.", 2);
  await signOut(page);
  await signInAs(page, "Nicole Brandt");
  await page.goto(`${detail}?tab=approvals`);
  await decide(page, "Accept the risk", "I accept the residual risk for the renewed period.", 2);
  await expect(summary.getByText("Active", { exact: true })).toBeVisible();
  await expect(summary.getByText("1 renewal")).toBeVisible();
  await page.getByRole("link", { name: "Renewals and Reviews" }).click();
  await expect(page.getByRole("row", { name: /R1/ }).getByText("Approved", { exact: true })).toBeVisible();
  await signOut(page);

  // ── The cyber risk manager suspends and reinstates; only the CISO may revoke
  await signInAs(page, "Marcus Oyelaran");
  await page.goto(detail);
  await expect(page.getByRole("button", { name: "Revoke", exact: true })).toHaveCount(0);
  await lifecycle(page, "Suspend", { "Why is the exception being suspended?": "Switch log monitoring stopped reporting." }, "Suspend exception");
  await expect(summary.getByText("Suspended", { exact: true })).toBeVisible();
  await expect(summary.getByText("Not valid", { exact: true })).toBeVisible();
  await lifecycle(page, "Reinstate", { "Why can the exception be reinstated?": "Monitoring restored and verified." }, "Reinstate exception");
  await expect(summary.getByText("Active", { exact: true })).toBeVisible();
  await signOut(page);

  // ── The owner requests closure and cannot validate it herself
  await signInAs(page, "Nicole Brandt");
  await page.goto(detail);
  await lifecycle(page, "Request closure", { "What was done to remediate the deviation?": "Every switch replaced with a supported model.", "Evidence of remediation": "CHG-2026-0099" });
  await expect(summary.getByText("Pending Closure Validation", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Validate closure" })).toHaveCount(0);
  await signOut(page);

  await signInAs(page, "Marcus Oyelaran");
  await page.goto(detail);
  await lifecycle(page, "Validate closure", { Decision: "CLOSE", "Validation note": "Checked the change record and a configuration scan." }, "Record validation");
  await expect(summary.getByText("Closed", { exact: true })).toBeVisible();
  await expect(summary.getByText("Not valid", { exact: true })).toBeVisible();

  await page.goto(`${detail}?tab=activity`);
  for (const action of ["exception.reviewed", "exception.renewal_started", "exception.renewal_submitted", "exception.renewed", "exception.suspended", "exception.reinstated", "exception.closure_requested", "exception.closed"]) {
    await expect(page.getByText(action, { exact: true }).first()).toBeVisible();
  }
});

test("an emergency exception is approved by the CISO alone and revoked by its retrospective review", async ({ page }) => {
  test.setTimeout(180_000);
  const title = `E2E emergency venue switch change ${Date.now()}`;
  const exceptionNumber = await requestException(page, title, { emergency: true, expiryDays: 2 });
  const summary = page.getByTestId("exception-summary");
  const detail = `/exceptions/${exceptionNumber}`;

  await signInAs(page, "Dana Whitfield");
  await page.goto(`${detail}?tab=approvals`);
  await expect(summary.getByText("Emergency", { exact: true })).toBeVisible();
  await decide(page, "Approve the emergency exception", "Urgent containment; reviewed the change and its rollback plan.");
  await expect(summary.getByText("Active", { exact: true })).toBeVisible();
  await expect(page.getByText(/mandatory retrospective review is pending/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Request renewal" })).toHaveCount(0);
  await signOut(page);

  await signInAs(page, "Marcus Oyelaran");
  await page.goto(`${detail}?tab=approvals`);
  await decide(page, "Reject and revoke", "The change was broader than the incident required.");
  await expect(summary.getByText("Revoked", { exact: true })).toBeVisible();
  await expect(page.getByText(/Revoked on .* by Marcus Oyelaran/)).toBeVisible();
});
