import { expect, test, type Page } from "@playwright/test";
import { ensurePrimaryNavExpanded, openNavSection, primaryNav } from "./helpers/navigation";

/**
 * Framework library, mapping and obligations (G10) through the browser: the public catalogs added
 * by an administrator and activated by someone else, a control mapped to a NIST CSF 2.0 requirement
 * and a NIST SP 800-53 requirement, each mapping approved by a person independent of it, the
 * "Mapping is not evidence of compliance" statement wherever a mapping is shown, and what a
 * read-only user can do. The test database may already hold the demo's catalogs; the test adds and
 * activates them only when they are missing.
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

/** Makes sure a shipped catalog is in the library with an active version, without activating anyone's own import. */
async function ensureActive(page: Page, key: string, name: string, label: string) {
  await switchTo(page, "Alex Novak");
  await page.goto("/frameworks");
  const row = page.locator(`[data-framework="${key}"]`);
  if ((await row.count()) === 0) {
    await page.getByRole("button", { name: `Add ${name}` }).click();
    await expect(row).toBeVisible({ timeout: 30_000 });
  }
  if ((await row.getByText("None active").count()) > 0) {
    await page.goto(`/frameworks/${key}?tab=versions`);
    // An administrator adds catalogs but does not manage the library, so cannot activate them either.
    await expect(page.getByText("You cannot activate framework versions.")).toBeVisible();
    await switchTo(page, "Andre Dubois");
    await page.goto(`/frameworks/${key}?tab=versions`);
    const form = page.getByRole("form", { name: `Activate or reject version ${label}` });
    await form.getByLabel("Rationale").fill("Source and version checked against the publisher's release.");
    await form.getByRole("button", { name: `Activate version ${label}` }).click();
    await expect(form).toHaveCount(0);
  }
}

async function newControl(page: Page, name: string) {
  await page.goto("/controls/new");
  await page.getByLabel("Control name").fill(name);
  await page.getByRole("button", { name: "Create control" }).click();
  await page.waitForURL(/\/controls\/CTL-\d{4}-\d{4,}$/);
  return page.url().split("/").pop()!;
}

/** Maps the control to a requirement from the requirement's page and submits it; returns the mapping page address. */
async function mapAndSubmit(page: Page, frameworkKey: string, identifier: string, controlCode: string, coverage: string) {
  await page.goto(`/frameworks/${frameworkKey}?q=${encodeURIComponent(identifier)}`);
  await page.getByTestId("requirement-list").getByRole("link", { name: identifier, exact: true }).click();
  await expect(page.getByTestId("requirement-title")).toContainText(identifier);
  await expect(page.getByTestId("mapping-disclaimer")).toHaveText("Mapping is not evidence of compliance.");
  const form = page.getByRole("form", { name: "Map a control" });
  const option = await form.getByLabel("Control").locator("option", { hasText: controlCode }).getAttribute("value");
  await form.getByLabel("Control").selectOption(option!);
  await form.getByLabel("Coverage").selectOption({ label: coverage });
  await form.getByLabel("Rationale").fill(`The control addresses ${identifier} for the workforce (e2e).`);
  await form.getByRole("button", { name: "Save draft mapping" }).click();
  await page.waitForURL(/\/frameworks\/mapping\/[^/?]+$/);
  const url = page.url();
  await expect(page.getByTestId("mapping-disclaimer")).toHaveText("Mapping is not evidence of compliance.");
  await expect(page.getByTestId("mapping-header")).toContainText("Draft");
  await page.getByRole("button", { name: "Submit for approval" }).click();
  await expect(page.getByTestId("mapping-header")).toContainText("In Review");
  return url;
}

test.describe.configure({ mode: "serial" });

test("a control is mapped to a CSF 2.0 and an SP 800-53 requirement and approved by someone independent", async ({ page }) => {
  test.setTimeout(240_000);
  await ensureActive(page, "nist-csf", "NIST Cybersecurity Framework", "2.0");
  await ensureActive(page, "nist-sp-800-53", "NIST SP 800-53 Security and Privacy Controls", "Rev. 5");

  await switchTo(page, "Marcus Oyelaran");
  const name = `E2E workforce MFA ${Date.now()}`;
  const code = await newControl(page, name);
  const toCsf = await mapAndSubmit(page, "nist-csf", "PR.AA-05", code, "Partial");
  const to53 = await mapAndSubmit(page, "nist-sp-800-53", "IA-2(2)", code, "Full");

  // The submitter cannot decide his own mapping.
  await page.goto(`${toCsf}?tab=workflow`);
  await expect(page.getByText("You submitted or wrote this mapping, or own the control, so you cannot approve this run.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Record decision" })).toHaveCount(0);

  await switchTo(page, "Andre Dubois");
  await page.goto("/approvals");
  await expect(page.getByRole("link", { name: new RegExp(`${code} → NIST Cybersecurity Framework PR\\.AA-05`) })).toBeVisible();
  for (const url of [toCsf, to53]) {
    await page.goto(`${url}?tab=workflow`);
    const decision = page.getByRole("form", { name: /^Mapping review for / });
    await decision.getByLabel("Approve").check();
    await decision.getByLabel("Rationale").fill("Coverage and rationale are consistent with the control design.");
    await decision.getByRole("checkbox").check();
    await decision.getByRole("button", { name: "Record decision" }).click();
    await expect(page.getByText(/Approved by Andre Dubois/)).toBeVisible();
    await expect(page.getByTestId("mapping-header")).toContainText("Approved");
  }

  await page.goto(`/controls/${code}?tab=relationships`);
  await expect(page.getByTestId("mapping-disclaimer")).toContainText("Mapping is not evidence of compliance.");
  const mappings = page.getByTestId("control-mappings");
  await expect(mappings.getByRole("row")).toHaveCount(3);
  await expect(mappings.getByRole("row", { name: /NIST Cybersecurity Framework.*PR\.AA-05.*Partial.*Approved/ })).toBeVisible();
  await expect(mappings.getByRole("row", { name: /NIST SP 800-53.*IA-2\(2\).*Full.*Approved/ })).toBeVisible();

  await page.goto(`/frameworks/mapping?q=${code}`);
  await expect(page.getByTestId("mapping-disclaimer")).toHaveText("Mapping is not evidence of compliance.");
  const row = page.getByTestId("mapping-matrix").locator(`[data-control="${code}"]`);
  await expect(row).toContainText("Partial");
  await expect(row).toContainText("Full");
  await expect(page.getByTestId("mapping-register").getByRole("row")).toHaveCount(3);
});

test("a read-only user reads the library, mappings and obligations but cannot change them", async ({ page }) => {
  test.setTimeout(120_000);
  await ensureActive(page, "nist-csf", "NIST Cybersecurity Framework", "2.0");
  await switchTo(page, "Jamie Park");
  await ensurePrimaryNavExpanded(page);
  await openNavSection(page, "Compliance");
  const nav = primaryNav(page);
  await nav.getByRole("link", { name: "Frameworks", exact: true }).click();
  const frameworkTabs = page.getByRole("navigation", { name: "Frameworks sections" });
  await frameworkTabs.getByRole("link", { name: "Library", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Framework Library" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Import a framework" })).toHaveCount(0);
  await expect(page.getByTestId("builtin-catalogs")).toHaveCount(0);

  await page.goto("/frameworks/import");
  await expect(page.getByRole("heading", { name: "Import a framework" })).toHaveCount(0);

  await frameworkTabs.getByRole("link", { name: "Mapping", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Framework Mapping" })).toBeVisible();
  await expect(page.getByTestId("mapping-disclaimer")).toHaveText("Mapping is not evidence of compliance.");
  await expect(page.getByRole("link", { name: "Export CSV" })).toHaveCount(0);

  // The previous test leaves approved mappings in the register.
  await page.getByTestId("mapping-register").getByRole("link", { name: "Open" }).first().click();
  await expect(page.getByTestId("mapping-disclaimer")).toHaveText("Mapping is not evidence of compliance.");
  await expect(page.getByRole("button", { name: "Submit for approval" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Retire mapping" })).toHaveCount(0);

  await page.goto("/frameworks/nist-csf?q=PR.AA-01");
  await page.getByTestId("requirement-list").getByRole("link", { name: "PR.AA-01", exact: true }).click();
  await expect(page.getByTestId("mapping-disclaimer")).toBeVisible();
  await expect(page.getByRole("form", { name: "Map a control" })).toHaveCount(0);

  await frameworkTabs.getByRole("link", { name: "Obligations", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Compliance Obligations" })).toBeVisible();
});
