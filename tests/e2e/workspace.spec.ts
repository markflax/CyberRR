import { expect, test, type Page } from "@playwright/test";
import { ensurePrimaryNavExpanded } from "./helpers/navigation";

/**
 * Saved views and My Work (called My Workspace before G6), through the browser. A person saves the register's filters under
 * a name, applies the view later, and is the only one who can see or delete it. My Work
 * lists the person's own work and shows honest empty states for someone with none.
 */

async function signInAs(page: Page, name: string) {
  await page.goto("/login");
  const persona = page.getByLabel("Sign in as demonstration persona");
  const value = await persona.locator("option", { hasText: name }).getAttribute("value");
  await persona.selectOption(value!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL("**/dashboard");
}

const resultCount = async (page: Page) => Number((await page.getByTestId("result-count").innerText()).split(" ")[0]);

test("a person saves the register's filters as a view, applies it later, and is the only one who sees it", async ({ page }) => {
  const name = `E2E high risks by title ${Date.now()}`;

  await signInAs(page, "Marcus Oyelaran");
  await page.goto("/risks?residualRating=HIGH&sort=title&dir=asc&page=1");
  const filtered = await resultCount(page);

  await page.getByLabel("Save the current filters and sort order as").fill(name);
  await page.getByRole("button", { name: "Save view" }).click();
  await expect(page.getByText(`Saved "${name}".`)).toBeVisible();
  const view = page.locator(`[data-saved-view="${name}"]`);
  await expect(view).toHaveCount(1);
  await expect(view.getByRole("link", { name })).toHaveAttribute("aria-current", "page");

  // The same name is refused and nothing new is saved.
  await page.getByLabel("Save the current filters and sort order as").fill(name.toUpperCase());
  await page.getByRole("button", { name: "Save view" }).click();
  await expect(page.getByText(/already have a saved view/)).toBeVisible();
  await expect(page.locator(`[data-saved-view]`).filter({ hasText: name })).toHaveCount(1);

  // From the unfiltered register, the view restores the filters, the sort order and the same result.
  await page.goto("/risks");
  expect(await resultCount(page)).toBeGreaterThan(filtered);
  await page.locator(`[data-saved-view="${name}"]`).getByRole("link", { name }).click();
  await expect(page).toHaveURL(/residualRating=HIGH/);
  await expect(page).toHaveURL(/sort=title/);
  await expect(page).toHaveURL(/dir=asc/);
  expect(await resultCount(page)).toBe(filtered);

  // Someone else does not see it.
  await page.context().clearCookies();
  await signInAs(page, "Dana Whitfield");
  await page.goto("/risks");
  await expect(page.locator(`[data-saved-view="${name}"]`)).toHaveCount(0);

  // Deleting needs a confirmation, and the creation and deletion are both in the audit history.
  await page.context().clearCookies();
  await signInAs(page, "Marcus Oyelaran");
  await page.goto("/risks");
  await page.getByRole("button", { name: `Delete saved view ${name}` }).click();
  await page.getByRole("button", { name: "Confirm delete" }).click();
  await expect(page.getByText(`Deleted "${name}".`)).toBeVisible();
  await expect(page.locator(`[data-saved-view="${name}"]`)).toHaveCount(0);

  await page.goto("/audit?action=saved_view.created");
  await expect(page.getByRole("cell", { name: "saved_view.created", exact: true }).first()).toBeVisible();
  await page.goto("/audit?action=saved_view.deleted");
  await expect(page.getByRole("cell", { name: "saved_view.deleted", exact: true }).first()).toBeVisible();
});

test("a risk owner's workspace lists their own risks and leads to them", async ({ page }) => {
  await signInAs(page, "Carla Mendes");
  await page.goto("/workspace");
  await ensurePrimaryNavExpanded(page);
  await expect(page.getByRole("heading", { level: 1, name: "My Work" })).toBeVisible();

  for (const heading of ["My risks", "My assessments", "My approvals", "My treatments"]) {
    await expect(page.getByText(heading, { exact: true }).first()).toBeVisible();
  }

  const rows = page.getByTestId("my-risks").locator("tr[data-risk]");
  expect(await rows.count()).toBeGreaterThan(0);
  const first = rows.first();
  const riskNumber = await first.getAttribute("data-risk");
  await expect(first).toContainText("Accountable owner");
  await page.getByTestId("my-risks").getByRole("link", { name: new RegExp(riskNumber!) }).click();
  await expect(page).toHaveURL(new RegExp(`/risks/${riskNumber}(\\?|$)`));
  await expect(page.getByText(riskNumber!, { exact: true }).first()).toBeVisible();
});

test("a person with nothing assigned sees honest empty states, not zeros or errors", async ({ page }) => {
  await signInAs(page, "Jamie Park");
  await page.goto("/workspace");
  await expect(page.getByRole("heading", { level: 1, name: "My Work" })).toBeVisible();
  await expect(page.getByText("You are not named on any open risk")).toBeVisible();
  await expect(page.getByText("You have no assessments in progress")).toBeVisible();
  await expect(page.getByText(/Nothing is waiting for your decision/)).toBeVisible();
  await expect(page.getByText("You own no unfinished treatments on risks you can see.")).toBeVisible();
});

test("an approver's workspace offers approvals they may decide, and links to the approvals page", async ({ page }) => {
  await signInAs(page, "Helen Ashby");
  await page.goto("/workspace");
  const toDecide = page.getByTestId("approvals-to-decide");
  await expect(toDecide).toBeVisible();
  const rows = toDecide.locator("tr[data-approval]");
  if ((await rows.count()) > 0) {
    await expect(toDecide.getByRole("link", { name: "Decide on the Approvals page" })).toBeVisible();
  } else {
    await expect(toDecide.getByText(/Nothing is waiting for your decision/)).toBeVisible();
  }
});
