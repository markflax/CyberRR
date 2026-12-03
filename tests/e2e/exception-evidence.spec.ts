import { expect, test, type Page } from "@playwright/test";

/**
 * Evidence on an exception, through the browser: a file is uploaded through the upload route
 * (which checks the request origin and the file's content), a note and a link are added, a
 * file gets a new version, the cyber risk manager places a legal hold and marks a document
 * required, and a comment appears in the activity tab. Each test creates its own exception.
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

async function createDraft(page: Page, title: string) {
  await page.goto("/exceptions/new");
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByLabel("Category", { exact: true }).selectOption({ label: "Network security" });
  await page.getByRole("button", { name: "Create draft and continue" }).click();
  await page.waitForURL(/\/exceptions\/EXC-\d{4}-\d{6}\/edit$/);
  return page.url().split("/").at(-2)!;
}

test("evidence is uploaded, versioned, held and discussed on an exception", async ({ page }) => {
  test.setTimeout(180_000);
  await signInAs(page, "Priya Raman");
  const number = await createDraft(page, `E2E evidence ${Date.now()}`);
  const evidenceTab = `/exceptions/${number}?tab=documents`;
  await page.goto(evidenceTab);
  await expect(page.getByRole("form", { name: "Add evidence" })).toBeVisible();

  // A file goes through the upload route; the server checks its content and records its hash.
  const add = page.getByRole("form", { name: "Add evidence" });
  await add.getByLabel("Title", { exact: true }).fill("Firmware validation log");
  await add.locator("#evidence-file").setInputFiles({
    name: "validation-log.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("Firmware 4.2 validated on the venue switches.\n"),
  });
  await add.getByRole("button", { name: "Add evidence" }).click();
  const fileDoc = page.getByRole("region", { name: "Evidence: Firmware validation log" });
  await expect(fileDoc.getByRole("link", { name: "Download validation-log.txt" })).toBeVisible();
  await expect(fileDoc.getByText(/SHA-256 [0-9a-f]{12}…/)).toBeVisible();
  await expect(fileDoc.getByText("Version 1,")).toBeVisible();

  // The download returns the stored bytes with a forced attachment disposition.
  const download = await page.request.get(await fileDoc.getByRole("link", { name: "Download validation-log.txt" }).getAttribute("href") ?? "");
  expect(download.status()).toBe(200);
  expect(download.headers()["content-disposition"]).toContain("attachment");
  expect(download.headers()["x-content-type-options"]).toBe("nosniff");
  expect(await download.text()).toBe("Firmware 4.2 validated on the venue switches.\n");

  // A file whose content does not match its name is refused with a message, and nothing is added.
  await add.getByLabel("Title", { exact: true }).fill("Disguised program");
  await add.locator("#evidence-file").setInputFiles({ name: "report.pdf", mimeType: "application/pdf", buffer: Buffer.from("MZ not a pdf at all") });
  await add.getByRole("button", { name: "Add evidence" }).click();
  await expect(page.getByRole("alert").filter({ hasText: /content|type/i }).first()).toBeVisible();
  await expect(page.getByRole("region", { name: "Evidence: Disguised program" })).toHaveCount(0);

  // A note is rendered as Markdown without executing HTML.
  await add.getByLabel("Title", { exact: true }).fill("Test summary");
  await add.getByLabel("Content", { exact: true }).selectOption("NOTE");
  await add.getByLabel("Note", { exact: true }).fill("## Result\n\nAll **12** switches passed. <script>window.__xss = 1</script>");
  await add.getByRole("button", { name: "Add evidence" }).click();
  const noteDoc = page.getByRole("region", { name: "Evidence: Test summary" });
  await expect(noteDoc.getByRole("heading", { name: "Result" })).toBeVisible();
  await expect(noteDoc.getByText("<script>window.__xss = 1</script>")).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();

  // A link is recorded, not followed.
  await add.getByLabel("Title", { exact: true }).fill("Change ticket");
  await add.getByLabel("Content", { exact: true }).selectOption("LINK");
  await add.getByLabel("Address", { exact: true }).fill("https://tickets.example.org/CHG-2026-0099");
  await add.getByRole("button", { name: "Add evidence" }).click();
  const linkDoc = page.getByRole("region", { name: "Evidence: Change ticket" });
  await expect(linkDoc.getByText("External link, not checked by the platform")).toBeVisible();

  // The first version stays on record when a new one is added.
  await fileDoc.getByRole("button", { name: "Add a new version: Firmware validation log" }).click();
  const version = page.getByRole("form", { name: "New version of Firmware validation log" });
  await version.locator("input[type=file]").setInputFiles({ name: "validation-log-v2.txt", mimeType: "text/plain", buffer: Buffer.from("Firmware 4.3 validated.\n") });
  await version.getByLabel("What changed?", { exact: true }).fill("Re-validated after the 4.3 update.");
  await version.getByRole("button", { name: "Add version" }).click();
  await expect(fileDoc.getByRole("link", { name: "Download validation-log-v2.txt" }).first()).toBeVisible();
  await fileDoc.getByText("Version history (2)").click();
  await expect(fileDoc.getByRole("link", { name: "Download validation-log.txt" })).toBeVisible();
  await expect(fileDoc.getByText("Re-validated after the 4.3 update.")).toBeVisible();

  // A comment appears in the activity tab and cannot be edited.
  await page.goto(`/exceptions/${number}?tab=activity`);
  await page.getByLabel("Comment", { exact: true }).fill("Evidence attached for the approvers.");
  await page.getByRole("button", { name: "Post comment" }).click();
  await expect(page.getByText("Evidence attached for the approvers.")).toBeVisible();
  await expect(page.getByRole("cell", { name: "exception.evidence_added", exact: true }).first()).toBeVisible();
  await expect(page.getByRole("cell", { name: "exception.evidence_version_added", exact: true })).toBeVisible();
  await expect(page.getByRole("cell", { name: "exception.evidence_downloaded", exact: true })).toBeVisible();
  await signOut(page);

  // The cyber risk manager marks a document required and places a legal hold.
  await signInAs(page, "Marcus Oyelaran");
  await page.goto(evidenceTab);
  const held = page.getByRole("region", { name: "Evidence: Test summary" });
  await held.getByRole("button", { name: "Required, hold and retention: Test summary" }).click();
  const controls = page.getByRole("form", { name: "Required, hold and retention for Test summary" });
  await controls.getByLabel("Required evidence", { exact: true }).check();
  await controls.getByLabel("Legal hold", { exact: true }).check();
  await controls.getByLabel("Reason", { exact: true }).fill("Preserved for the audit of this exception.");
  await controls.getByRole("button", { name: "Save changes" }).click();
  await expect(held.getByText("Legal hold", { exact: true })).toBeVisible();
  await expect(held.getByText("Required", { exact: true })).toBeVisible();

  // A held, required document cannot be superseded and the page says why.
  await held.getByRole("button", { name: "Supersede: Test summary" }).click();
  await expect(page.getByRole("form", { name: "Supersede Test summary" }).getByText("under legal hold and cannot be superseded")).toBeVisible();
  await expect(page.getByRole("button", { name: "Supersede document" })).toHaveCount(0);
});

test("a person without clearance for the exception cannot open its evidence", async ({ page }) => {
  await signInAs(page, "Priya Raman");
  const number = await createDraft(page, `E2E evidence visibility ${Date.now()}`);
  await signOut(page);

  await signInAs(page, "Jamie Park");
  const response = await page.goto(`/exceptions/${number}?tab=documents`);
  expect(response?.status()).toBe(404);
  const api = await page.request.get(`/api/v1/exceptions/${number}/evidence`);
  expect(api.status()).toBe(404);
});

test("an upload from another origin is refused", async ({ page }) => {
  await signInAs(page, "Priya Raman");
  const number = await createDraft(page, `E2E evidence origin ${Date.now()}`);
  const response = await page.request.post(`/api/v1/exceptions/${number}/evidence`, {
    headers: { Origin: "https://attacker.example", "Sec-Fetch-Site": "cross-site" },
    multipart: { role: "CONTROL_VALIDATION", title: "Cross-site upload", file: { name: "a.txt", mimeType: "text/plain", buffer: Buffer.from("x") } },
  });
  expect(response.status()).toBe(403);
  await page.goto(`/exceptions/${number}?tab=documents`);
  await expect(page.getByRole("region", { name: "Evidence: Cross-site upload" })).toHaveCount(0);
});
