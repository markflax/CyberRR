import { expect, test, type Page } from "@playwright/test";

async function signInAs(page: Page, name: string) {
  await page.goto("/login");
  const persona = page.getByLabel("Sign in as demonstration persona");
  const value = await persona.locator("option", { hasText: name }).getAttribute("value");
  await persona.selectOption(value!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
}

/** Follow every in-app link reachable from the start pages; none may return 404. */
async function crawlInternalLinks(page: Page, startPaths: string[]) {
  const visited = new Set<string>();
  const queue = [...startPaths];
  const maxVisits = 250;

  while (queue.length > 0 && visited.size < maxVisits) {
    const path = queue.shift()!;
    const normalized = path.split("#")[0]?.split("?")[0] ?? path;
    if (visited.has(normalized)) continue;
    visited.add(normalized);

    const response = await page.goto(normalized, { waitUntil: "domcontentloaded" });
    expect(response?.status(), `GET ${normalized} returned ${response?.status()}`).toBeLessThan(400);
    expect(response?.status(), `GET ${normalized} was not found`).not.toBe(404);

    const hrefs = await page.locator("a[href^='/']").evaluateAll((anchors) =>
      anchors.map((a) => a.getAttribute("href")).filter((h): h is string => !!h),
    );
    for (const href of hrefs) {
      const next = href.split("#")[0]?.split("?")[0] ?? href;
      if (next.startsWith("/api/")) continue;
      if (next === "/login") continue;
      if (!visited.has(next)) queue.push(next);
    }
  }
}

test.describe("scoped product link crawl", () => {
  test("sysadmin sees no 404 from navigation starting at home and registers", async ({ page }) => {
    await signInAs(page, "Alex Novak");
    await crawlInternalLinks(page, ["/home", "/workspace", "/risks", "/exceptions/register", "/admin/users"]);
  });

  test("read-only user sees no 404 from home and registers", async ({ page }) => {
    await signInAs(page, "Jamie Park");
    await crawlInternalLinks(page, ["/home", "/risks", "/exceptions/register"]);
  });
});