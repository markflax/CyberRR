import { expect, test, type Page } from "@playwright/test";

async function signInAs(page: Page, name: string) {
  await page.goto("/login");
  const persona = page.getByLabel("Sign in as demonstration persona");
  const value = await persona.locator("option", { hasText: name }).getAttribute("value");
  await persona.selectOption(value!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
}

test.describe("risk and exception product scope", () => {
  test("navigation shows registers, My Work and admin only", async ({ page }) => {
    await signInAs(page, "Alex Novak");
    await expect(page.getByRole("heading", { name: /Risk and exception position/i })).toBeVisible();
    const nav = page.getByRole("navigation", { name: "Primary" });
    await expect(nav.getByRole("link", { name: "My Work" })).toBeVisible();
    await nav.getByRole("button", { name: "Risk" }).click();
    await expect(nav.getByRole("link", { name: "Risk Register" })).toBeVisible();
    await nav.getByRole("button", { name: "Exceptions" }).click();
    await expect(nav.getByRole("link", { name: "Register" })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Control Library" })).toHaveCount(0);
    await expect(nav.getByRole("link", { name: "Executive Overview" })).toHaveCount(0);
  });

  test("typed URLs to hidden modules return not found", async ({ page }) => {
    await signInAs(page, "Alex Novak");
    const controls = await page.goto("/controls");
    expect(controls?.status()).toBe(404);
    const api = await page.request.get("/api/v1/controls/export");
    expect(api.status()).toBe(404);
  });
});