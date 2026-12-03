import { expect, test, type Page } from "@playwright/test";

/**
 * Business unit, legal entity and region scope, through the browser. An administrator limits a
 * new user to one region; that user then sees fewer risks everywhere the register is read, and a
 * risk outside the region is reported as not found.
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

const metric = async (page: Page, key: string) => Number(await page.locator(`[data-metric="${key}"] [data-metric-value]`).innerText());

async function exportedRiskNumbers(page: Page): Promise<string[]> {
  const response = await page.request.get("/api/v1/risks/export");
  expect(response.status()).toBe(200);
  return [...new Set((await response.text()).match(/CYB-\d{4}-\d{4}/g) ?? [])];
}

test("a regional user sees only their region's risks, and an administrator sets the scope with a reason", async ({ page }) => {
  const stamp = Date.now();
  const name = `E2E Regional ${stamp}`;

  await signInAs(page, "Marcus Oyelaran");
  const wideActive = await metric(page, "activeRisks");
  const wideNumbers = await exportedRiskNumbers(page);
  expect(wideNumbers.length).toBeGreaterThan(5);
  await signOut(page);

  await signInAs(page, "Alex Novak");
  await page.getByRole("link", { name: "Users and Permissions" }).click();
  await page.getByLabel("Full name").fill(name);
  await page.getByLabel("Email address").fill(`e2e.regional.${stamp}@meridian-events.example`);
  await page.getByRole("checkbox", { name: /^Risk Assessor/ }).check();
  await page.getByRole("button", { name: "Add user" }).click();
  await page.waitForURL(/\/admin\/users\/[^/?]+\?created=1$/);
  await expect(page.getByText("Organization-wide", { exact: true })).toBeVisible();

  await page.getByRole("group", { name: "Regions" }).getByLabel("EMEA").check();
  await page.getByLabel("Reason for this change").nth(1).fill("Regional lead for EMEA, covering the December review.");
  await page.getByRole("button", { name: "Save scope" }).click();
  await page.waitForURL(/saved=scope$/);
  await expect(page.getByText("EMEA (region)")).toBeVisible();

  await page.goto("/audit?recordType=User&action=user.scope_changed");
  await expect(page.getByRole("cell", { name: "user.scope_changed", exact: true }).first()).toBeVisible();
  await signOut(page);

  await signInAs(page, name);
  await expect(page.getByText(/excluded from every figure on this page/)).toBeVisible();
  expect(await metric(page, "activeRisks")).toBeLessThan(wideActive);

  const scopedNumbers = await exportedRiskNumbers(page);
  expect(scopedNumbers.length).toBeLessThan(wideNumbers.length);
  expect(scopedNumbers.every((n) => wideNumbers.includes(n))).toBe(true);
  const hidden = wideNumbers.find((n) => !scopedNumbers.includes(n))!;
  const opened = await page.goto(`/risks/${hidden}`);
  expect(opened?.status()).toBe(404);

  await page.goto("/risks");
  await expect(page.getByTestId("result-count")).toContainText(`${scopedNumbers.length} risk`);
  await page.goto("/audit");
  await expect(page.getByText(/whole organization|not authorized/i).first()).toBeVisible();
});
