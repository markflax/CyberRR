import { expect, test, type Page } from "@playwright/test";

/**
 * Global search through the command palette (G7). A risk manager finds a Restricted demo risk by
 * its number with the keyboard and opens it; a read-only user searching the same number is told
 * nothing matches, and the palette offers only the pages their menu offers.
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

const RESTRICTED_TITLE = "Compromise of privileged Entra ID administrator accounts";

async function restrictedRiskNumber(page: Page) {
  await page.goto(`/risks?q=${encodeURIComponent(RESTRICTED_TITLE)}`);
  const link = page.getByRole("link", { name: /^CYB-\d{4}-\d{4}$/ }).first();
  await expect(link).toBeVisible();
  return (await link.innerText()).trim();
}

test("a risk manager finds a risk by its number from the command palette and opens it", async ({ page }) => {
  await signInAs(page, "Marcus Oyelaran");
  const riskNumber = await restrictedRiskNumber(page);

  await page.keyboard.press("Control+K");
  const dialog = page.getByRole("dialog", { name: "Search" });
  await expect(dialog).toBeVisible();
  const box = dialog.getByRole("combobox", { name: "Search records and pages" });
  await expect(box).toBeFocused();
  await box.fill(riskNumber);

  const risks = dialog.getByRole("group", { name: "Risks" });
  const option = risks.getByRole("option").first();
  await expect(option).toContainText(riskNumber);
  await expect(option).toContainText(RESTRICTED_TITLE);
  await expect(option).toContainText("Restricted");
  await expect(option).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("search-status")).toContainText(/\d+ records? shown/);

  await box.press("Enter");
  await page.waitForURL(`**/risks/${riskNumber}`);
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("heading", { name: RESTRICTED_TITLE })).toBeVisible();

  // Words find records of several types, and the arrow keys move through them.
  await page.getByTestId("open-search").click();
  await box.fill("ransomware");
  await expect(dialog.getByRole("group", { name: "Risks" }).getByRole("option").first()).toBeVisible();
  const first = dialog.getByRole("option").first();
  await expect(first).toHaveAttribute("aria-selected", "true");
  await box.press("ArrowDown");
  await expect(first).toHaveAttribute("aria-selected", "false");
  await box.press("Escape");
  await expect(dialog).toBeHidden();
});

test("a read-only user's search shows only records and pages they may see", async ({ page }) => {
  await signInAs(page, "Marcus Oyelaran");
  const riskNumber = await restrictedRiskNumber(page);
  await signOut(page);

  await signInAs(page, "Jamie Park");
  const trigger = page.getByTestId("open-search");
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Search" });
  const box = dialog.getByRole("combobox", { name: "Search records and pages" });

  // The number's words can match other records the reader may see (the demo assessment
  // ASM-2026-0002 is "Enterprise cybersecurity…"), so the check is that the risk is not among them.
  await box.fill(riskNumber);
  await expect(page.getByTestId("search-status")).toHaveText(/^(No records you can see match this search\.|\d+ records? shown\.)$/);
  await expect(dialog.getByRole("group", { name: "Risks" })).toHaveCount(0);
  await expect(dialog.getByRole("option").filter({ hasText: riskNumber })).toHaveCount(0);
  await expect(dialog.getByRole("option").filter({ hasText: RESTRICTED_TITLE })).toHaveCount(0);

  await box.fill(RESTRICTED_TITLE);
  await expect(page.getByTestId("search-status")).toHaveText("No records you can see match this search.");

  await box.fill("Scheduled Jobs");
  await expect(dialog.getByRole("option")).toHaveCount(0);
  await box.fill("My Work");
  await expect(dialog.getByRole("option", { name: "My Work", exact: true })).toBeVisible();

  await box.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();

  const sameOrigin = { "Sec-Fetch-Site": "same-origin" };
  const search = (data: unknown, headers: Record<string, string> = sameOrigin) => page.request.post("/api/v1/search", { headers, data });
  const api = await search({ q: riskNumber });
  expect(api.status()).toBe(200);
  expect(api.headers()["cache-control"]).toBe("no-store");
  expect(JSON.stringify(await api.json())).not.toContain(riskNumber);
  expect((await search({ q: "x" })).status()).toBe(422);
  expect((await search("not json", { ...sameOrigin, "Content-Type": "application/json" })).status()).toBe(422);
  expect((await search({ q: "a".repeat(3000) })).status()).toBe(422);
  expect((await search({ q: riskNumber }, { Origin: "https://attacker.example", "Sec-Fetch-Site": "cross-site" })).status()).toBe(403);
  expect((await search({ q: riskNumber }, {})).status()).toBe(403);
});
