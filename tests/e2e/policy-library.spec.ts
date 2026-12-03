import { expect, test, type Page } from "@playwright/test";

/**
 * The policy library through the browser (G5): a risk manager writes a standard owned by someone
 * else and submits it; the submitter cannot decide it; the compliance manager reviews it and the
 * risk approver (its approval authority) approves it; the risk manager publishes it. A read-only
 * user sees it without any controls, and an exception records a deviation from the version in force.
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

async function decide(page: Page, form: string, rationale: string) {
  const step = page.getByRole("form", { name: form });
  await step.getByRole("radio", { name: "Approve", exact: true }).check();
  await step.getByLabel("Rationale", { exact: true }).fill(rationale);
  await step.getByRole("checkbox", { name: /I have reviewed record version 1 of this document/ }).check();
  await step.getByRole("button", { name: "Record decision" }).click();
  await expect(step).toHaveCount(0);
}

test("a standard is written, reviewed and approved by others, published, and referenced by an exception", async ({ page }) => {
  test.setTimeout(240_000);
  const title = `E2E Remote Access Standard ${Date.now()}`;

  // ── The risk manager creates the document, owned by a named business person
  await signInAs(page, "Marcus Oyelaran");
  await page.goto("/policies");
  await page.getByRole("link", { name: "New policy document" }).click();
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByLabel("Document type", { exact: true }).selectOption({ label: "Standard" });
  await page.getByLabel("Owner", { exact: true }).selectOption({ label: "Sam Okafor (Identity and Access Lead)" });
  await page.getByRole("button", { name: "Create policy document" }).click();
  await page.waitForURL(/\/policies\/POL-\d{4}-\d{4,}\?tab=versions$/);
  const policyNumber = new URL(page.url()).pathname.split("/").at(-1)!;
  await expect(page.getByText("Before it can be submitted:")).toBeVisible();
  await expect(page.getByRole("button", { name: "Submit for approval" })).toBeDisabled();

  // ── Writes the first draft and submits it
  await page.getByLabel("Policy text", { exact: true }).fill("## Scope\n\nRemote access to corporate systems uses the managed VPN with phishing-resistant MFA.");
  await page.getByLabel("Effective date", { exact: true }).fill(isoDay(2));
  await page.getByLabel("Next review date", { exact: true }).fill(isoDay(367));
  await page.getByLabel("Approval authority", { exact: true }).selectOption({ label: "Risk Approver" });
  await page.getByLabel("Audience", { exact: true }).fill("All employees and contractors with remote access");
  await page.getByRole("button", { name: "Save draft" }).click();
  await page.waitForURL(new RegExp(`/policies/${policyNumber}\\?tab=versions&saved=draft$`));
  await expect(page.getByText("Draft saved.")).toBeVisible();
  await page.getByRole("button", { name: "Submit for approval" }).click();
  const run = page.getByRole("region", { name: "Approval run for version 1" });
  await expect(run.getByText("You submitted, wrote or own this document, so you cannot approve this run.")).toBeVisible();
  await expect(run.locator('tr[data-step="compliance_review"]')).toContainText("Pending");
  await expect(run.locator('tr[data-step="authority_approval"]')).toContainText("Waiting");
  await expect(page.getByRole("form", { name: `Compliance review for ${policyNumber}` })).toHaveCount(0);
  await signOut(page);

  // ── A read-only user can read it but is offered nothing to change
  await signInAs(page, "Jamie Park");
  await page.goto(`/policies/${policyNumber}?tab=versions`);
  await expect(page.getByTestId("policy-header")).toContainText(title);
  await expect(page.getByRole("button", { name: "Submit for approval" })).toHaveCount(0);
  await expect(page.getByRole("form", { name: `Compliance review for ${policyNumber}` })).toHaveCount(0);
  await page.goto(`/policies/${policyNumber}`);
  await expect(page.getByRole("link", { name: "Edit document" })).toHaveCount(0);
  await page.goto("/policies/new");
  await expect(page.getByText("Your role does not allow creating policy documents.")).toBeVisible();
  await signOut(page);

  // ── The compliance manager finds it in the approvals queue and reviews it
  await signInAs(page, "Andre Dubois");
  await page.goto("/approvals");
  await expect(page.getByText("Policy approvals", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: policyNumber }).click();
  await page.waitForURL(new RegExp(`/policies/${policyNumber}\\?tab=versions$`));
  await decide(page, `Compliance review for ${policyNumber}`, "Consistent with the access control standard and the regulatory register.");
  await expect(run.locator('tr[data-step="compliance_review"]')).toContainText("Approved by Andre Dubois");
  await expect(page.getByRole("form", { name: `Approval by the approval authority for ${policyNumber}` })).toHaveCount(0);
  await signOut(page);

  // ── The risk approver, its approval authority, approves it
  await signInAs(page, "Helen Ashby");
  await page.goto(`/policies/${policyNumber}?tab=versions`);
  await decide(page, `Approval by the approval authority for ${policyNumber}`, "Approved as the approval authority for this standard.");
  await expect(page.getByText(/Approved\. It comes into force when it is published/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Publish this version" })).toHaveCount(0);
  await signOut(page);

  // ── The risk manager publishes it; it is in force and listed in the register
  await signInAs(page, "Marcus Oyelaran");
  await page.goto(`/policies/${policyNumber}?tab=versions`);
  await page.getByRole("button", { name: "Publish this version" }).click();
  await expect(page.getByTestId("policy-header")).toContainText("In force: version 1");
  await expect(page.getByRole("button", { name: "Start a new version" })).toBeVisible();
  await page.goto(`/policies?q=${encodeURIComponent(title)}`);
  await expect(page.getByRole("link", { name: policyNumber })).toBeVisible();

  // ── An exception records a deviation from the version in force
  await page.goto("/exceptions/new");
  const exceptionTitle = `E2E remote access without MFA ${Date.now()}`;
  await page.getByLabel("Title", { exact: true }).fill(exceptionTitle);
  await page.getByLabel("Category", { exact: true }).selectOption({ label: "Network security" });
  await page.getByRole("button", { name: "Create draft and continue" }).click();
  await page.waitForURL(/\/exceptions\/EXC-\d{4}-\d{6}\/edit$/);
  const exceptionNumber = page.url().split("/").at(-2)!;
  await page.getByRole("navigation", { name: "Exception steps" }).getByRole("button", { name: /Policy deviation, scope and ownership/ }).click();
  await page.getByLabel("Policy Library document", { exact: true }).selectOption({ label: `${policyNumber} v1 · ${title}` });
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText(/Draft saved \d/)).toBeVisible();

  await page.goto(`/exceptions/${exceptionNumber}`);
  await expect(page.getByRole("link", { name: `${policyNumber} v1 · ${title}` })).toBeVisible();
  await page.goto(`/policies/${policyNumber}?tab=relationships`);
  await expect(page.getByRole("link", { name: exceptionNumber })).toBeVisible();

  // ── Each step is in the document's history
  await page.goto(`/policies/${policyNumber}?tab=history`);
  for (const action of ["policy.submitted", "policy.step_approved", "policy.approved", "policy.published"]) {
    await expect(page.getByText(action).first()).toBeVisible();
  }
});
