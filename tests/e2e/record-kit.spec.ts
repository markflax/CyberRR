import { expect, test, type Page } from "@playwright/test";

/**
 * The shared record kit through the browser: comments on a risk's history tab, the register
 * column chooser, and saved views of the exception register kept apart from risk views.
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

test("a risk manager comments on a risk, the comment is audited, and a read-only user sees it but cannot comment", async ({ page }) => {
  const body = `E2E comment ${Date.now()}: the patch window moved to Saturday.`;
  await signInAs(page, "Marcus Oyelaran");
  await page.goto("/risks?sort=riskNumber&dir=asc");
  const riskNumber = (await page.locator("tbody tr").first().locator("a.link").innerText()).trim();

  await page.goto(`/risks/${riskNumber}?tab=activity`);
  await expect(page.getByRole("navigation", { name: "Risk sections" }).getByRole("link", { name: "Activity History" })).toHaveAttribute("aria-current", "page");
  await page.getByRole("button", { name: "Post comment" }).click();
  await expect(page.getByRole("alert").filter({ hasText: /need attention|required|at least/i }).first()).toBeVisible();

  await page.getByLabel("Comment", { exact: true }).fill(body);
  await page.getByRole("button", { name: "Post comment" }).click();
  await expect(page.getByRole("cell", { name: body })).toBeVisible();
  await expect(page.getByLabel("Comment", { exact: true })).toHaveValue("");
  await expect(page.getByRole("cell", { name: "risk.comment_added", exact: true }).first()).toBeVisible();

  await switchTo(page, "Jamie Park");
  await page.goto(`/risks/${riskNumber}?tab=activity`);
  await expect(page.getByRole("cell", { name: body })).toBeVisible();
  await expect(page.getByRole("button", { name: "Post comment" })).toHaveCount(0);
  await expect(page.getByLabel("Comment", { exact: true })).toHaveCount(0);
});

test("the column chooser hides a column, and a saved exception view restores its filters and columns on the exception register only", async ({ page }) => {
  const name = `E2E exceptions by title ${Date.now()}`;
  await signInAs(page, "Marcus Oyelaran");

  await page.goto("/risks");
  await page.getByTestId("column-chooser").locator("summary").click();
  await page.getByRole("checkbox", { name: "Owner", exact: true }).uncheck();
  await page.getByRole("button", { name: "Show columns" }).click();
  await expect(page).toHaveURL(/columns=/);
  await expect(page.getByRole("columnheader", { name: "Owner", exact: true })).toHaveCount(0);
  await expect(page.getByRole("columnheader", { name: /Risk ID/ })).toBeVisible();
  // A sort keeps the column choice.
  await page.getByRole("columnheader", { name: /Title/ }).getByRole("link").click();
  await expect(page).toHaveURL(/sort=title/);
  await expect(page.getByRole("columnheader", { name: "Owner", exact: true })).toHaveCount(0);

  await page.goto("/exceptions/register?sort=title&dir=asc");
  await page.getByTestId("column-chooser").locator("summary").click();
  await page.getByRole("checkbox", { name: "Exception owner", exact: true }).uncheck();
  await page.getByRole("checkbox", { name: "Risks", exact: true }).uncheck();
  await page.getByRole("button", { name: "Show columns" }).click();
  await expect(page).toHaveURL(/sort=title/);
  await expect(page.getByRole("columnheader", { name: "Exception owner" })).toHaveCount(0);
  await expect(page.getByRole("columnheader", { name: "Risks", exact: true })).toHaveCount(0);

  await page.waitForLoadState("networkidle");
  await page.getByLabel("Save the current filters and sort order as").fill(name);
  await page.getByRole("button", { name: "Save view" }).click();
  const savedViewLink = page.locator(`[data-saved-view="${name}"]`).getByRole("link", { name });
  await expect(savedViewLink).toBeVisible({ timeout: 60_000 });
  await expect(savedViewLink).toHaveAttribute("aria-current", "page");

  await page.goto("/exceptions/register");
  await expect(page.getByRole("columnheader", { name: "Exception owner" })).toBeVisible();
  await page.locator(`[data-saved-view="${name}"]`).getByRole("link", { name }).click();
  await expect(page).toHaveURL(/sort=title/);
  await expect(page.getByRole("columnheader", { name: "Exception owner" })).toHaveCount(0);
  await expect(page.getByRole("columnheader", { name: "Status" })).toBeVisible();

  // Exception views belong to the exception register: not on the risk register, not on presets.
  await page.goto("/risks");
  await expect(page.locator(`[data-saved-view="${name}"]`)).toHaveCount(0);
  await page.goto("/exceptions/mine");
  await expect(page.getByRole("region", { name: "Saved views" })).toHaveCount(0);

  await page.goto("/exceptions/register");
  await page.getByRole("button", { name: `Delete saved view ${name}` }).click();
  await page.getByRole("button", { name: "Confirm delete" }).click();
  await expect(page.getByText(`Deleted "${name}".`)).toBeVisible();
  await expect(page.locator(`[data-saved-view="${name}"]`)).toHaveCount(0);
});
