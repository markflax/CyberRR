import { expect, test, type Page } from "@playwright/test";

/**
 * The evidence library through the browser (G4): a file is uploaded once on a control, then the
 * same item is linked to a second control from that control's page and to an exception from the
 * library page. The exception shows the same document; a reviewer who did not upload it accepts it.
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

async function controlCodes(page: Page) {
  await page.goto("/controls");
  const links = page.getByRole("link", { name: /^CTL-\d{4}-\d{4,}$/ });
  return [(await links.nth(0).textContent())!.trim(), (await links.nth(1).textContent())!.trim()];
}

test("a document uploaded once supports two controls and an exception, and is reviewed by someone else", async ({ page }) => {
  test.setTimeout(240_000);
  const stamp = Date.now();
  const title = `Access review export ${stamp}`;

  await signInAs(page, "Marcus Oyelaran");
  const [first, second] = await controlCodes(page);

  // An exception the document will also support.
  await page.goto("/exceptions/new");
  const exceptionTitle = `E2E evidence reuse ${stamp}`;
  await page.getByLabel("Title", { exact: true }).fill(exceptionTitle);
  await page.getByLabel("Category", { exact: true }).selectOption({ label: "Network security" });
  await page.getByRole("button", { name: "Create draft and continue" }).click();
  await page.waitForURL(/\/exceptions\/EXC-\d{4}-\d{6}\/edit$/);
  const exceptionNumber = page.url().split("/").at(-2)!;

  // Upload once, on the first control, with catalog details.
  await page.goto(`/controls/${first}?tab=evidence`);
  const add = page.getByRole("form", { name: "Add evidence" });
  await add.getByLabel("Document type", { exact: true }).selectOption("OPERATING_EVIDENCE");
  await add.getByLabel("Title", { exact: true }).fill(title);
  await add.getByLabel("Classification", { exact: true }).selectOption("CONFIDENTIAL");
  await add.locator("#evidence-file").setInputFiles({ name: "access-review.txt", mimeType: "text/plain", buffer: Buffer.from("Quarterly access review completed.\n") });
  await add.getByText("Catalog details (optional)").click();
  await add.getByLabel("Evidence type", { exact: true }).selectOption("ATTESTATION");
  await add.getByLabel("Source system", { exact: true }).fill("Identity governance (demo)");
  await add.getByRole("button", { name: "Add evidence" }).click();
  const card = page.getByRole("region", { name: `Evidence: ${title}` });
  await expect(card.getByRole("link", { name: "Download access-review.txt" })).toBeVisible();
  const evidenceNumber = (await card.getByRole("link", { name: /^EVD-\d{4}-\d{4,}$/ }).textContent())!.trim();

  const download = await page.request.get((await card.getByRole("link", { name: "Download access-review.txt" }).getAttribute("href")) ?? "");
  expect(download.status()).toBe(200);
  expect(download.headers()["content-disposition"]).toContain("attachment");
  expect(await download.text()).toBe("Quarterly access review completed.\n");

  // Reuse it on the second control, from that control's page.
  await page.goto(`/controls/${second}?tab=evidence`);
  const reuse = page.getByRole("form", { name: "Link existing evidence" });
  await reuse.getByLabel("Library document", { exact: true }).selectOption({ label: `${evidenceNumber} · ${title} (confidential)` });
  await reuse.getByLabel("Role on this record", { exact: true }).selectOption("DESIGN_EVIDENCE");
  await reuse.getByRole("button", { name: "Link document" }).click();
  await expect(page.getByRole("region", { name: `Evidence: ${title}` })).toBeVisible();

  // And on the exception, from the library page.
  await page.goto(`/evidence/${evidenceNumber}?tab=relationships`);
  const link = page.getByRole("form", { name: "Link to a record" });
  await link.getByLabel("Kind of record", { exact: true }).selectOption("EXCEPTION");
  await link.getByLabel("Record", { exact: true }).selectOption({ label: `${exceptionNumber} · ${exceptionTitle}` });
  await link.getByLabel("Role on the record", { exact: true }).selectOption("CONTROL_VALIDATION");
  await link.getByRole("button", { name: "Link to record" }).click();
  const supported = page.getByRole("table").filter({ hasText: "Purpose" });
  await expect(supported.getByRole("row")).toHaveCount(4);
  await expect(supported.getByRole("link", { name: exceptionNumber })).toBeVisible();
  await expect(supported.getByRole("link", { name: first })).toBeVisible();
  await expect(supported.getByRole("link", { name: second })).toBeVisible();

  // The exception shows the same document, held once.
  await page.goto(`/exceptions/${exceptionNumber}?tab=documents`);
  const onException = page.getByRole("region", { name: `Evidence: ${title}` });
  await expect(onException.getByRole("link", { name: evidenceNumber })).toBeVisible();
  await expect(onException.getByText("Supports 3 records")).toBeVisible();

  // The library register lists it once with its catalog values.
  await page.goto(`/evidence?q=${encodeURIComponent(evidenceNumber)}`);
  const row = page.getByRole("row").filter({ hasText: evidenceNumber });
  await expect(row).toHaveCount(1);
  await expect(row.getByText("Attestation")).toBeVisible();
  await expect(row.getByText("Not reviewed")).toBeVisible();

  // The uploader cannot review it; a risk assessor can.
  await page.goto(`/evidence/${evidenceNumber}`);
  await expect(page.getByText("You uploaded this version, so someone else must review it.")).toBeVisible();
  await expect(page.getByRole("form", { name: "Review this version" })).toHaveCount(0);
  await signOut(page);

  await signInAs(page, "Tomasz Kowalczyk");
  await page.goto(`/evidence/${evidenceNumber}`);
  const review = page.getByRole("form", { name: "Review this version" });
  await review.getByLabel("Accept").check();
  await review.getByRole("button", { name: "Record review" }).click();
  await expect(page.getByTestId("evidence-header").getByText("Accepted (v1)")).toBeVisible();
  await page.goto(`/evidence/${evidenceNumber}?tab=history`);
  await expect(page.getByRole("cell", { name: "evidence.reviewed" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "evidence.linked" })).toHaveCount(2);
});

test("a read-only user finds the evidence library in the navigation, without an export", async ({ page }) => {
  await signInAs(page, "Jamie Park");
  const nav = page.getByRole("navigation", { name: "Primary" });
  await nav.getByRole("button", { name: "Compliance" }).click();
  await expect(nav.getByRole("link", { name: "Evidence", exact: true })).toBeVisible();
  await page.goto("/evidence");
  await expect(page.getByRole("heading", { name: "Evidence Library" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Export CSV" })).toHaveCount(0);
});
