import { expect, test, type Page } from "@playwright/test";

/**
 * Control library v2 and the Policy and Control Mapping blade (G9) through the browser: the blade's
 * navigation, creating and editing a control with the library fields, its relationships
 * (where it applies, compensating controls), designation by an authorized role, bulk owner
 * reassignment from the register, and what read-only users and control owners can do.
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

async function newControl(page: Page, name: string) {
  await page.goto("/controls/new");
  await page.getByLabel("Control name").fill(name);
  await page.getByRole("button", { name: "Create control" }).click();
  await page.waitForURL(/\/controls\/CTL-\d{4}-\d{4,}$/);
  return page.url().split("/").pop()!;
}

test("the Policy and Control Mapping blade shows only the tabs that work", async ({ page }) => {
  await signInAs(page, "Marcus Oyelaran");
  const nav = page.getByRole("navigation", { name: "Primary" });
  const expandNav = nav.getByRole("button", { name: "Expand navigation" });
  if (await expandNav.isVisible()) await expandNav.click();
  await nav.getByRole("button", { name: "Policy and Control Mapping" }).click();
  await expect(nav.getByRole("button", { name: "Policy and Control Mapping" })).toHaveAttribute("aria-expanded", "true");
  await expect(nav.getByRole("link", { name: "Policy Library", exact: true })).toBeVisible();
  for (const tab of ["Policy Library", "Control Library", "Framework Library", "Framework Mapping", "Statement of Applicability", "Control Assessments", "Control Testing", "Evidence Library", "Control Deficiencies", "Policy Exceptions", "Compliance Obligations", "Change History"]) {
    const link = nav.getByRole("link", { name: tab, exact: true });
    await link.scrollIntoViewIfNeeded();
    await expect(link).toBeVisible();
  }
  await expect(nav.getByText("Control Assurance")).toHaveCount(0);

  await nav.getByRole("link", { name: "Statement of Applicability", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Statement of Applicability", exact: true })).toBeVisible();

  await nav.getByRole("link", { name: "Control Library", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Control Library" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Control Library", exact: true })).toHaveAttribute("aria-current", "page");

  // The blade stays open on its tabs in other sections.
  await nav.getByRole("link", { name: "Policy Exceptions" }).click();
  await expect(page.getByRole("heading", { name: "Policy Exceptions" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Policy Exceptions" })).toHaveAttribute("aria-current", "page");
  await nav.getByRole("link", { name: "Change History" }).click();
  await expect(page.getByRole("heading", { name: "Change history" })).toBeVisible();
});

test("a risk manager edits a control and sees its relationships", async ({ page }) => {
  test.setTimeout(120_000);
  const name = `E2E segmentation review ${Date.now()}`;
  await signInAs(page, "Marcus Oyelaran");
  const code = await newControl(page, name);
  const header = page.getByTestId("control-header");
  await expect(header.getByRole("heading", { name })).toBeVisible();
  await expect(header).toContainText("Not recorded");

  await page.getByRole("link", { name: "Edit control" }).click();
  await page.waitForURL(`**/controls/${code}/edit`);
  await page.getByLabel("Domain").selectOption({ label: "Network Security" });
  await page.getByLabel("Operating frequency").selectOption({ label: "Monthly" });
  await page.getByLabel("Control operator").selectOption({ label: "Lucia Ferrari — Infrastructure Security Lead" });
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.waitForURL(new RegExp(`/controls/${code}$`));
  await expect(header).toContainText("Network Security");
  await expect(page.getByText("Monthly")).toBeVisible();
  await expect(page.getByText("Lucia Ferrari, Infrastructure Security Lead")).toBeVisible();

  // Designation, by a role that holds control.classify.
  await page.getByRole("button", { name: "Change designation" }).click();
  await page.getByLabel("Key control").selectOption("YES");
  await page.locator("#designation-rationale").fill("Segmentation is relied on by several high risks.");
  await page.getByRole("button", { name: "Save designation" }).click();
  await expect(page.getByRole("button", { name: "Change designation" })).toBeVisible();
  await expect(header.getByText("Yes", { exact: true })).toBeVisible();

  await page.getByRole("navigation", { name: "Control sections" }).getByRole("link", { name: "Relationships" }).click();
  await expect(page.getByText("Where this control applies is not recorded")).toBeVisible();
  await page.getByLabel("Applies to a").selectOption("BUSINESS_UNIT");
  await page.getByLabel("Which").selectOption({ label: "Venue Operations" });
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByRole("cell", { name: "Venue Operations", exact: true })).toBeVisible();

  const compensating = page.getByLabel("Compensating control", { exact: true });
  const option = await compensating.locator("option").nth(1).textContent();
  await compensating.selectOption({ index: 1 });
  await page.getByLabel("Why it compensates").fill("Monitoring catches traffic that crosses segments while rules are reviewed.");
  await page.getByRole("button", { name: "Add compensating control" }).click();
  const compensatingCode = option!.split(" · ")[0];
  await expect(page.getByRole("link", { name: compensatingCode })).toBeVisible();
  await expect(page.getByText("Monitoring catches traffic")).toBeVisible();
  await expect(page.getByText("No policies are linked to this control")).toBeVisible();

  // The compensating control shows the relationship from its side.
  await page.goto(`/controls/${compensatingCode}?tab=relationships`);
  await expect(page.getByRole("link", { name: code })).toBeVisible();

  // Removing applicability is recorded.
  await page.goto(`/controls/${code}?tab=relationships`);
  await page.getByRole("button", { name: "Remove Business unit Venue Operations" }).click();
  await expect(page.getByText("Where this control applies is not recorded")).toBeVisible();

  await page.goto(`/controls/history?q=${code}`);
  await expect(page.getByRole("cell", { name: "control.designated" }).first()).toBeVisible();
  await expect(page.getByRole("cell", { name: "control.applicability_removed" }).first()).toBeVisible();
});

test("a risk manager reassigns the owner of several controls from the register", async ({ page }) => {
  test.setTimeout(120_000);
  const stamp = Date.now();
  await signInAs(page, "Marcus Oyelaran");
  const first = await newControl(page, `E2E bulk owner ${stamp} A`);
  const second = await newControl(page, `E2E bulk owner ${stamp} B`);

  await page.goto(`/controls?q=${encodeURIComponent(`E2E bulk owner ${stamp}`)}`);
  await expect(page.getByTestId("result-count")).toHaveText("2 controls");
  await page.getByLabel(`Select ${first}`).check();
  await page.getByLabel(`Select ${second}`).check();
  await page.getByText("Reassign owner of selected controls").click();
  await page.getByLabel("New owner").selectOption({ label: "Sam Okafor — Identity and Access Lead" });
  await page.getByLabel("Reason").fill("Access controls moved to the identity team.");
  await page.getByRole("button", { name: "Reassign owner", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Owner reassigned on 2 controls." })).toBeVisible();
  await expect(page.locator("tbody tr").filter({ hasText: "Sam Okafor" })).toHaveCount(2);

  const exported = await page.request.get(`/api/v1/controls/export?q=${encodeURIComponent(`E2E bulk owner ${stamp}`)}`);
  expect(exported.status()).toBe(200);
  const csv = await exported.text();
  expect(csv).toContain(first);
  expect(csv).toContain("Sam Okafor");
});

test("read-only users see the library without changing it, and control owners cannot designate", async ({ page }) => {
  await signInAs(page, "Jamie Park");
  await page.goto("/controls");
  await expect(page.getByRole("heading", { name: "Control Library" })).toBeVisible();
  await expect(page.getByRole("link", { name: "New control" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Export CSV" })).toHaveCount(0);
  await expect(page.getByRole("checkbox")).toHaveCount(0);
  const code = (await page.getByRole("link", { name: /^CTL-\d{4}-\d{4,}$/ }).first().textContent())!.trim();
  await page.goto(`/controls/${code}`);
  await expect(page.getByRole("link", { name: "Edit control" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Change designation" })).toHaveCount(0);
  await page.goto("/controls/new");
  await expect(page.getByRole("alert").filter({ hasText: "does not allow recording controls" })).toBeVisible();
  expect((await page.request.get("/api/v1/controls/export")).status()).toBe(403);
  // Outside the blade's sections, open it to see its tabs: no audit.view, no Change History.
  await page.goto("/dashboard");
  const nav = page.getByRole("navigation", { name: "Primary" });
  await nav.getByRole("button", { name: "Policy and Control Mapping" }).click();
  await expect(nav.getByRole("link", { name: "Control Library", exact: true })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Change History" })).toHaveCount(0);

  await switchTo(page, "Sam Okafor");
  await page.goto(`/controls/${code}`);
  await expect(page.getByRole("link", { name: "Edit control" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Change designation" })).toHaveCount(0);
});
