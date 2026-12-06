import { expect, test, type Page } from "@playwright/test";

async function signInAs(page: Page, name: string) {
  if (!page.url().includes("/login")) {
    await page.goto("/");
    if (await page.getByRole("button", { name: "Sign out" }).isVisible()) {
      await page.getByRole("button", { name: "Sign out" }).click();
      await page.waitForURL("**/login**");
    }
  }
  await page.goto("/login");
  const persona = page.getByLabel("Sign in as demonstration persona");
  const value = await persona.locator("option", { hasText: name }).getAttribute("value");
  await persona.selectOption(value!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
}

test.describe("G31 board dashboard", () => {
  test("prepare, approve and view a published board record", async ({ page }) => {
    const stamp = Date.now();
    const snapLabel = `E2E board snap ${stamp}`;
    const title = `E2E board pack ${stamp}`;

    await signInAs(page, "Marcus Oyelaran");
    await page.goto("/reporting/snapshots");
    await page.getByLabel("Label").fill(snapLabel);
    await page.getByRole("button", { name: "Capture reporting snapshot" }).click();
    await expect(page.getByText(`Captured "${snapLabel}"`)).toBeVisible({ timeout: 120_000 });

    await page.goto("/reporting/board");
    await expect(page.getByRole("heading", { level: 1, name: "Board Dashboard" })).toBeVisible();
    await page.getByLabel("Title").fill(title);
    await page.getByRole("button", { name: "Start board record" }).click();
    await page.waitForURL("**/reporting/board/BRD-**");
    const boardNumber = page.url().split("/").pop()!;

    await page.getByLabel("Management actions").fill("Continue phishing simulations across all venues.");
    await page.getByLabel("Decisions requiring board attention").fill("Approve the cyber insurance limit increase.");
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByRole("button", { name: "Saving…" })).toBeHidden({ timeout: 15_000 });
    const submitForm = page.locator("form").filter({ has: page.getByRole("button", { name: "Submit for approval" }) });
    await expect(submitForm.locator('input[name="rowVersion"]')).not.toHaveValue("1");
    await page.getByRole("button", { name: "Submit for approval" }).click();
    await expect(page.getByText("In Review", { exact: true })).toBeVisible({ timeout: 30_000 });

    await signInAs(page, "Dana Whitfield");
    await page.goto(`/reporting/board/${boardNumber}`);
    await page.getByLabel("Decision rationale").fill("Reviewed against the captured snapshot.");
    await page.getByRole("button", { name: "Approve", exact: true }).click();

    await signInAs(page, "Margaret Sullivan");
    await page.goto(`/reporting/board/${boardNumber}`);
    await page.getByLabel("Decision rationale").fill("Confirmed for the risk committee.");
    await page.getByRole("button", { name: "Approve", exact: true }).click();

    await signInAs(page, "Richard Hale");
    await page.goto("/reporting/board");
    await expect(page.getByRole("link", { name: boardNumber })).toBeVisible();
    await page.goto(`/reporting/board/${boardNumber}`);
    await expect(page.getByText("Board topics")).toBeVisible();
    await expect(page.getByText("Continue phishing simulations")).toBeVisible();
    await expect(page.getByText("frozen at capture")).toBeVisible();
  });
});