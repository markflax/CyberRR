import { expect, test, type Page } from "@playwright/test";

/**
 * Methodology governance, through the browser: a risk manager proposes an appetite change for one
 * category, sees its simulated impact (nothing changes), and a different person, the CISO, approves it.
 * Uses a category no other test touches, and a unique statement, so reruns are independent.
 */

async function signInAs(page: Page, name: string) {
  await page.goto("/login");
  const persona = page.getByLabel("Sign in as demonstration persona");
  const value = await persona.locator("option", { hasText: name }).getAttribute("value");
  await persona.selectOption(value!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL("**/dashboard");
}

async function signOut(page: Page) {
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL("**/login**");
}

test("a risk manager proposes an appetite change, sees its simulated impact, and the CISO approves it", async ({ page }) => {
  const stamp = Date.now();
  const statementName = `E2E physical security appetite ${stamp}`;

  // ── Cyber risk manager proposes; nothing changes yet
  await signInAs(page, "Marcus Oyelaran");
  await page.goto("/admin/methodology");
  await expect(page.getByRole("heading", { level: 1, name: "Risk methodology" })).toBeVisible();

  const form = page.getByRole("form", { name: "Propose a risk appetite change" });
  await form.getByLabel("Applies to").selectOption({ label: "Physical security" });
  await form.getByLabel("Statement name").fill(statementName);
  await form.locator("#appetite-statement").fill(`Physical security exposure is kept within a residual score of five. Proposal ${stamp}.`);
  await form.locator("#appetite-max").fill("5");
  await form.locator("#appetite-tolerance").fill("10");
  await form.locator("#appetite-change-summary").fill("Tighter limit for physical security after site audits.");
  await form.locator("#appetite-rationale").fill("Site audits found repeated access control gaps at two venues.");

  await form.getByRole("button", { name: "Preview impact (simulated)" }).click();
  await expect(form.getByText("Simulated impact for Physical security: nothing has changed")).toBeVisible();

  await form.getByRole("button", { name: "Propose appetite change" }).click();
  await expect(page.getByText(/Proposed as version \d+/)).toBeVisible();

  await page.goto("/admin/methodology");
  const proposal = page.getByRole("listitem").filter({ hasText: statementName });
  await expect(proposal).toBeVisible();
  await expect(proposal.getByText("You proposed this change. A different person must approve or reject it.")).toBeVisible();
  await signOut(page);

  // ── CISO sees the proposal awaiting a decision and approves it
  await signInAs(page, "Dana Whitfield");
  await page.goto("/admin/methodology");
  const decision = page.getByRole("listitem").filter({ hasText: statementName });
  await expect(decision).toBeVisible();
  await decision.getByLabel("Decision rationale (recorded in the audit trail)").fill("Approved after review against the board appetite paper.");
  await decision.getByRole("button", { name: "Approve" }).click();

  await expect(page.getByRole("listitem").filter({ hasText: statementName })).toHaveCount(0);
  const history = page.getByRole("row").filter({ hasText: statementName });
  await expect(history.getByText("Active", { exact: true })).toBeVisible();
});
