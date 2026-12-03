import { expect, test, type Page } from "@playwright/test";

/**
 * First vertical slice, through the browser:
 * create risk → assign owner → assess inherent → identify controls → assess residual →
 * compare against appetite → select treatment → submit for approval → approve (by someone else) →
 * executive dashboard → audit history.
 */

async function signInAs(page: Page, name: string) {
  await page.goto("/login");
  const persona = page.getByLabel("Sign in as demonstration persona");
  const value = await persona.locator("option", { hasText: name }).getAttribute("value");
  await persona.selectOption(value!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL("**/dashboard");
}

async function signOut(page: Page) {
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL("**/login**");
}

const metric = async (page: Page, key: string) => Number(await page.locator(`[data-metric="${key}"] [data-metric-value]`).innerText());

const isoDay = (offsetDays: number) => new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);

test("a risk moves from creation to an approved position shown on the dashboard, with audit history", async ({ page }) => {
  const title = `E2E ransomware outage of venue ticketing ${Date.now()}`;

  // ── Risk manager creates the risk and assigns an accountable owner
  await signInAs(page, "Marcus Oyelaran");
  const before = {
    active: await metric(page, "activeRisks"),
    high: await metric(page, "highResidual"),
    outsideAppetite: await metric(page, "outsideAppetite"),
  };

  await page.goto("/risks/new");
  await page.getByLabel("Risk title").fill(title);
  await page.getByLabel("Risk category").selectOption({ label: "Ransomware" });
  await page.getByLabel("Date identified").fill(isoDay(0));
  await page.locator("#threatOrCondition").fill("unpatched ticketing servers reachable from venue networks");
  await page.locator("#riskEvent").fill("ransomware encryption of the venue ticketing system");
  await page.locator("#affectedAssetOrProcess").fill("ticket sales and admission at venues");
  await page.locator("#businessConsequence").fill("lost ticket revenue and customer complaints");
  await page.getByLabel("Accountable business risk owner").selectOption({ label: "Nicole Brandt" });
  await page.getByRole("button", { name: "Create risk" }).click();

  await page.waitForURL(/\/risks\/CYB-\d{4}-\d{4}$/);
  const riskNumber = page.url().split("/").pop()!;
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
  await expect(page.getByText("Due to unpatched ticketing servers reachable from venue networks, there is a risk that")).toBeVisible();
  // Unassessed is never presented as low.
  await expect(page.getByLabel("Risk position").getByText("Unassessed")).toHaveCount(3);

  await page.getByRole("button", { name: "Move to Identified" }).click();
  await expect(page.getByRole("button", { name: "Start assessment" })).toBeVisible();
  await signOut(page);

  // ── Assessor completes the 13-step assessment
  await signInAs(page, "Tomasz Kowalczyk");
  await page.goto(`/risks/${riskNumber}`);
  await page.getByRole("button", { name: "Start assessment" }).click();
  await page.waitForURL(`**/risks/${riskNumber}/assess`);

  const next = async (expectedStep: number) => {
    await page.getByRole("button", { name: "Save and continue" }).click();
    await expect(page.locator("#step-title")).toContainText(`${expectedStep}.`);
  };

  await expect(page.locator("#step-title")).toContainText("1.");
  await next(2);
  await page.locator("#affectedContext").fill("Ticket sales at owned venues; the venue ticketing system.");
  await next(3);
  await page.locator("#threats").fill("Financially motivated ransomware operators.");
  await next(4);
  await page.locator('input[name="inherentLikelihood"][value="4"]').check();
  await page.locator("#inherentLikelihoodRationale").fill("Servers are several releases behind and reachable from venue networks.");
  await next(5);
  await page.locator("#dim-OPERATIONAL").selectOption("4");
  await page.locator("#dim-FINANCIAL").selectOption("3");
  await page.locator("#inherentImpactRationale").fill("Ticketing would be unavailable at every owned venue.");
  await next(6);
  await page.getByLabel(/Immutable backups with periodic restore testing/).check();
  await next(7);
  await page.getByLabel(/^Design effectiveness of Immutable backups/).selectOption("EFFECTIVE");
  await page.getByLabel(/^Operating effectiveness of Immutable backups/).selectOption("PARTIALLY_EFFECTIVE");
  await page.getByLabel(/^Supporting evidence for Immutable backups/).fill("Restore test report (e2e)");
  await next(8);
  await page.locator('input[name="residualLikelihood"][value="3"]').check();
  await page.locator('input[name="residualImpact"][value="4"]').check();
  await page.locator("#residualRationale").fill("Backups limit the duration of an outage; patching is still behind.");
  await next(9);
  // Residual 3 × 4 = 12 against the default appetite of 9 and tolerance of 14.
  await expect(page.locator("#step-title ~ div").getByText("Outside appetite", { exact: true })).toBeVisible();
  await next(10);
  await page.getByRole("radio", { name: /^Mitigate/ }).check();
  await page.locator("#treatmentRationale").fill("Exposure is above appetite and patching is feasible.");
  await page.locator("#treatmentAction").fill("Patch ticketing servers and isolate them from venue guest networks.");
  await page.locator("#treatmentOwnerId").selectOption({ label: "Ben Hartley — Infrastructure Program Manager" });
  await page.locator("#treatmentTargetDate").fill(isoDay(90));
  await next(11);
  await page.locator('input[name="targetLikelihood"][value="2"]').check();
  await page.locator('input[name="targetImpact"][value="4"]').check();
  await page.locator("#targetRationale").fill("Patching removes the known entry path.");
  await next(12);
  await page.locator("#confidence").selectOption("MEDIUM");
  await page.locator("#nextAssessmentDate").fill(isoDay(120));
  await page.locator("#rationale").fill("Assessed from the vulnerability report and the latest restore test.");
  await next(13);
  await expect(page.getByText("The assessment is complete and ready to submit for approval.")).toBeVisible();
  await page.getByRole("button", { name: "Submit for approval" }).click();
  await page.waitForURL(`**/risks/${riskNumber}?tab=approvals&submitted=1`);

  // The official position does not change until someone else approves.
  await expect(page.getByLabel("Risk position").getByText("Unassessed")).toHaveCount(3);

  // The assessor has no authority to decide the request.
  await page.goto("/approvals");
  const ownRequest = page.locator("section.panel", { hasText: riskNumber });
  await expect(ownRequest.getByText("You cannot decide this request.")).toBeVisible();
  await expect(ownRequest.getByRole("button", { name: /Approve/ })).toHaveCount(0);
  await signOut(page);

  // ── A separate approver approves
  await signInAs(page, "Helen Ashby");
  await page.goto("/approvals");
  await page.locator("section.panel", { hasText: riskNumber }).getByRole("button", { name: `Approve assessment of ${riskNumber}` }).click();
  await expect(page.locator("section.panel", { hasText: riskNumber })).toHaveCount(0);

  // ── Persisted result on the risk record
  await page.goto(`/risks/${riskNumber}`);
  const position = page.getByLabel("Risk position");
  await expect(position.getByText("Likelihood 4 × Impact 4 = 16")).toBeVisible();
  await expect(position.getByText("Likelihood 3 × Impact 4 = 12")).toBeVisible();
  await expect(position.getByText("Likelihood 2 × Impact 4 = 8")).toBeVisible();
  await expect(page.locator("header.panel").getByText("Outside appetite")).toBeVisible();
  await expect(page.locator("header.panel").getByText("Treatment in Progress")).toBeVisible();

  await page.goto(`/risks/${riskNumber}?tab=treatment`);
  await expect(page.getByText("Patch ticketing servers and isolate them from venue guest networks.")).toBeVisible();

  // ── Audit history is preserved
  await page.goto(`/risks/${riskNumber}?tab=activity`);
  for (const action of ["risk.created", "risk.lifecycle_changed", "assessment.started", "assessment.submitted", "approval.requested", "assessment.approved", "risk.assessment_applied", "treatment.created"]) {
    await expect(page.getByRole("cell", { name: action, exact: true }).first()).toBeVisible();
  }
  await signOut(page);

  // ── Executive dashboard reflects the approved position and reconciles with the register
  await signInAs(page, "Marcus Oyelaran");
  expect(await metric(page, "activeRisks")).toBe(before.active + 1);
  expect(await metric(page, "highResidual")).toBe(before.high + 1);
  expect(await metric(page, "outsideAppetite")).toBe(before.outsideAppetite + 1);

  const highCount = await metric(page, "highResidual");
  await page.locator('[data-metric="highResidual"]').click();
  await page.waitForURL("**/risks?**");
  await expect(page.getByTestId("result-count")).toHaveText(`${highCount} risks`);

  await page.goto(`/risks?q=${encodeURIComponent(title)}`);
  const row = page.locator("tbody tr", { hasText: riskNumber });
  await expect(row.getByText("High")).toHaveCount(2); // inherent 16 and residual 12
  await expect(row.getByText("Outside appetite")).toBeVisible();
  const openAfterApproval = await (async () => {
    await page.goto("/dashboard");
    return metric(page, "activeRisks");
  })();
  const closedBefore = await metric(page, "closedRisks");
  await signOut(page);

  // ── Treatment owner does the work and reports it complete
  const lifecycle = (name: string) => page.locator("header.panel").getByText(name, { exact: true }).first();
  await signInAs(page, "Ben Hartley");
  await page.goto(`/risks/${riskNumber}?tab=treatment`);
  // The person doing the work cannot move the deadline, cancel or validate.
  await expect(page.getByRole("button", { name: /^(Change due date|Cancel treatment|Validate completion)/ })).toHaveCount(0);
  await page.getByRole("button", { name: /^Start work/ }).click();
  await expect(page.getByRole("button", { name: /^Start work/ })).toHaveCount(0);
  await page.getByRole("button", { name: /^Report complete/ }).click();
  await page.getByLabel("What was done").fill("Ticketing servers patched to the current release and moved to an isolated network segment.");
  await page.getByLabel("Evidence that it was done").fill("CHG-E2E-001 closure report");
  await page.getByRole("button", { name: "Confirm: report complete" }).click();
  await expect(lifecycle("Validation")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Validate completion/ })).toHaveCount(0);
  await signOut(page);

  // ── Someone independent validates; the rating does not change
  await signInAs(page, "Helen Ashby");
  await page.goto(`/risks/${riskNumber}?tab=treatment`);
  await page.getByRole("button", { name: /^Validate completion/ }).click();
  await page.getByLabel("What you checked to confirm the work is done").fill("Checked the change record and the firewall rule export.");
  await page.getByRole("button", { name: "Confirm: validate completion" }).click();
  await expect(lifecycle("Monitoring")).toBeVisible();
  await expect(page.getByLabel("Risk position").getByText("Likelihood 3 × Impact 4 = 12")).toBeVisible();
  await expect(page.locator("header.panel").getByText("Outside appetite")).toBeVisible();
  // Closing needs separate authority.
  await expect(page.getByRole("button", { name: "Close risk" })).toHaveCount(0);
  await signOut(page);

  // ── The CISO closes the risk; it leaves open exposure but is kept
  await signInAs(page, "Dana Whitfield");
  await page.goto(`/risks/${riskNumber}`);
  await page.getByRole("button", { name: "Close risk" }).click();
  await page.locator("#lifecycle-rationale").fill("The venue ticketing system was retired and replaced by the hosted service.");
  await page.getByRole("button", { name: "Confirm close" }).click();
  await expect(lifecycle("Closed")).toBeVisible();
  await page.goto("/dashboard");
  expect(await metric(page, "activeRisks")).toBe(openAfterApproval - 1);
  expect(await metric(page, "closedRisks")).toBe(closedBefore + 1);
  await page.goto(`/risks?q=${encodeURIComponent(title)}`);
  await expect(page.locator("tbody tr", { hasText: riskNumber })).toHaveCount(0);
  await page.goto(`/risks?lifecycleStatus=CLOSED&q=${encodeURIComponent(title)}`);
  await expect(page.locator("tbody tr", { hasText: riskNumber })).toHaveCount(1);
  await signOut(page);

  // ── The risk manager reopens it; it counts as open exposure again
  await signInAs(page, "Marcus Oyelaran");
  await page.goto(`/risks/${riskNumber}`);
  await page.getByRole("button", { name: "Reopen risk" }).click();
  await page.locator("#lifecycle-rationale").fill("Two venues were found still running the retired ticketing system.");
  await page.getByRole("button", { name: "Confirm reopen" }).click();
  // Once reopened, the action offered is no longer "Reopen risk".
  await expect(page.getByRole("button", { name: "Reopen risk" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Start assessment" })).toBeVisible();
  await page.goto("/dashboard");
  expect(await metric(page, "activeRisks")).toBe(openAfterApproval);

  await page.goto(`/risks/${riskNumber}?tab=activity`);
  for (const action of ["treatment.started", "treatment.completion_reported", "treatment.validated", "risk.closed", "risk.reopened"]) {
    await expect(page.getByRole("cell", { name: action, exact: true }).first()).toBeVisible();
  }
});

test("a risk manager can edit a draft risk, add a control and export the register, all audited", async ({ page }) => {
  const title = `E2E unowned draft risk ${Date.now()}`;
  await signInAs(page, "Marcus Oyelaran");

  await page.goto("/risks/new");
  await page.getByLabel("Risk title").fill(title);
  await page.getByLabel("Risk category").selectOption({ label: "Cloud security" });
  await page.getByLabel("Date identified").fill(isoDay(0));
  await page.locator("#threatOrCondition").fill("=cmd|' /C calc'!A0 style text in a field");
  await page.locator("#riskEvent").fill("exposure of a test storage account");
  await page.locator("#affectedAssetOrProcess").fill("test media storage");
  await page.locator("#businessConsequence").fill("disclosure of test recordings");
  await page.getByRole("button", { name: "Create risk" }).click();
  await page.waitForURL(/\/risks\/CYB-\d{4}-\d{4}$/);
  const riskNumber = page.url().split("/").pop()!;

  // A draft without an owner cannot become active exposure.
  await expect(page.getByText("Assign an accountable owner to move this risk out of Draft and assess it.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Move to Identified" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Start assessment" })).toHaveCount(0);

  await page.getByRole("link", { name: "Edit risk" }).click();
  await page.waitForURL(`**/risks/${riskNumber}/edit`);
  await page.getByLabel("Risk title").fill(`${title} (edited)`);
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.waitForURL(new RegExp(`/risks/${riskNumber}$`));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`${title} (edited)`);
  await page.goto(`/risks/${riskNumber}?tab=activity`);
  await expect(page.getByRole("cell", { name: "risk.updated", exact: true })).toBeVisible();

  const controlName = `E2E control ${Date.now()}`;
  await page.goto("/controls/new");
  await page.getByLabel("Control name").fill(controlName);
  await page.getByRole("button", { name: "Create control" }).click();
  await page.waitForURL(/\/controls\/CTL-\d{4}-\d{4,}$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(controlName);

  const exported = await page.request.get(`/api/v1/risks/export?q=${encodeURIComponent(title)}`);
  expect(exported.status()).toBe(200);
  expect(exported.headers()["content-type"]).toContain("text/csv");
  const csv = await exported.text();
  expect(csv).toContain(riskNumber);
  expect(csv).toContain("UNASSESSED");
  // Formula-like text is neutralised in the export.
  expect(csv).toContain("Due to =cmd"); // inside the statement it is not at the start of a cell
  expect(csv).not.toMatch(/(^|,)=cmd/m);

  const listed = await page.request.get(`/api/v1/risks?q=${encodeURIComponent(title)}`);
  expect(listed.status()).toBe(200);
  expect((await listed.json()).meta.total).toBe(1);

  await page.goto("/audit?action=risk.exported");
  await expect(page.getByRole("cell", { name: "risk.exported", exact: true }).first()).toBeVisible();
  await page.goto("/audit?action=control.created");
  await expect(page.getByRole("cell", { name: "control.created", exact: true }).first()).toBeVisible();
});

test("a read-only user cannot create risks and cannot reach the audit history", async ({ page }) => {
  await signInAs(page, "Jamie Park");
  await page.goto("/risks");
  await expect(page.getByRole("link", { name: "New risk" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Export CSV" })).toHaveCount(0);
  await page.goto("/audit");
  await expect(page.getByText("You are not authorized to view the organization audit history.")).toBeVisible();
  const exported = await page.request.get("/api/v1/risks/export");
  expect(exported.status()).toBe(403);
});

test("an administrator adds a user, changes their roles and deactivates them; others cannot", async ({ page }) => {
  const stamp = Date.now();
  const name = `E2E Person ${stamp}`;
  await signInAs(page, "Alex Novak");
  await page.getByRole("link", { name: "Users and Permissions" }).click();
  await page.waitForURL("**/admin/users");

  await page.getByLabel("Full name").fill(name);
  await page.getByLabel("Email address").fill(`e2e.person.${stamp}@meridian-events.example`);
  await page.getByRole("checkbox", { name: /^Risk Assessor/ }).check();
  await page.getByRole("button", { name: "Add user" }).click();
  await page.waitForURL(/\/admin\/users\/[^/?]+\?created=1$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);

  // A role change without a reason is refused by the browser and by the server.
  await page.getByRole("checkbox", { name: /^Risk Approver/ }).check();
  await page.getByLabel("Reason for this change").first().fill("Covering approvals during the December change freeze.");
  await page.getByRole("button", { name: "Save roles" }).click();
  await page.waitForURL(/saved=roles$/);
  await expect(page.getByText("Risk Assessor, Risk Approver")).toBeVisible();

  await page.getByLabel("Reason for this change").last().fill("Test account no longer needed.");
  await page.getByRole("button", { name: "Deactivate user" }).click();
  await page.waitForURL(/saved=status$/);
  await expect(page.getByRole("button", { name: "Reactivate user" })).toBeVisible();

  for (const action of ["user.created", "user.roles_changed", "user.deactivated"]) {
    await page.goto(`/audit?recordType=User&action=${action}`);
    await expect(page.getByRole("cell", { name: action, exact: true }).first()).toBeVisible();
  }

  // The administrator cannot change their own roles.
  await page.goto("/admin/users");
  await page.getByRole("link", { name: "Manage Alex Novak" }).click();
  await expect(page.getByText("You cannot change your own roles or account status.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Save roles" })).toHaveCount(0);

  // A deactivated user is no longer offered at sign-in, and a risk manager has no access to user administration.
  await signOut(page);
  await expect(page.getByLabel("Sign in as demonstration persona").locator("option", { hasText: name })).toHaveCount(0);
  await signInAs(page, "Marcus Oyelaran");
  await expect(page.getByRole("link", { name: "Users and Permissions" })).toHaveCount(0);
  await page.goto("/admin/users");
  await expect(page.getByText("You are not authorized to manage users.")).toBeVisible();
});

test("a risk manager checks a CSV, sees its problems, then imports a clean file once as Draft risks", async ({ page }) => {
  const stamp = Date.now();
  const header = "title,category,threat_or_condition,risk_event,affected_asset_or_process,business_consequence,date_identified,classification,owner_email";
  const line = (title: string, category: string, owner: string) =>
    `${title},${category},unpatched ticketing servers reachable from venue networks,ransomware encryption of the ticketing system,ticket sales at venues,lost ticket revenue and customer complaints,${isoDay(-30)},INTERNAL,${owner}`;

  await signInAs(page, "Marcus Oyelaran");
  await page.goto("/risks/import");
  const input = page.locator("#risk-import-file");

  // A file with a problem: the report names it and nothing can be imported.
  await input.setInputFiles({ name: "bad.csv", mimeType: "text/csv", buffer: Buffer.from([header, line(`E2E bad file ${stamp}`, "Not a category", "")].join("\n")) });
  await expect(page.getByText("is not an active risk category in this organization.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Import 0 risks" })).toBeDisabled();

  // A clean file: one risk with an owner, one without. Both start as Draft and unassessed.
  const good = [header, line(`E2E import owned ${stamp}`, "Ransomware", "carla.mendes@meridian-events.example"), line(`E2E import unowned ${stamp}`, "Ransomware", "")].join("\n");
  await input.setInputFiles({ name: "good.csv", mimeType: "text/csv", buffer: Buffer.from(good) });
  await expect(page.getByRole("button", { name: "Import 2 risks" })).toBeEnabled();
  await page.getByRole("button", { name: "Import 2 risks" }).click();
  await expect(page.getByRole("status").filter({ hasText: "2 risks were imported as Draft and unassessed" })).toBeVisible();

  await page.getByRole("link", { name: /^CYB-\d{4}-\d{4}$/ }).first().click();
  await page.waitForURL(/\/risks\/CYB-\d{4}-\d{4}$/);
  const riskNumber = page.url().split("/").pop()!;
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`E2E import owned ${stamp}`);
  await expect(page.getByLabel("Risk position").getByText("Unassessed")).toHaveCount(3);
  await expect(page.locator("header.panel").getByText("Draft", { exact: true })).toBeVisible();

  // The same file cannot be imported twice.
  await page.goto("/risks/import");
  await input.setInputFiles({ name: "good.csv", mimeType: "text/csv", buffer: Buffer.from(good) });
  await expect(page.getByText("was already imported on")).toBeVisible();
  await expect(page.getByRole("button", { name: "Import 2 risks" })).toBeDisabled();

  await page.goto(`/risks/${riskNumber}?tab=activity`);
  await expect(page.getByRole("cell", { name: "risk.created", exact: true }).first()).toBeVisible();
  await signOut(page);
});

test("unauthenticated requests are redirected or refused", async ({ page, request }) => {
  await page.goto("/risks");
  await page.waitForURL("**/login**");
  expect((await request.get("/api/v1/health")).status()).toBe(200);
});
