import { expect, test, type Page } from "@playwright/test";
import { openNavSection, primaryNav } from "./helpers/navigation";

/**
 * Findings and remediation actions (G11) through the browser: the cyber risk manager records a
 * finding and proposes a risk from it (a Draft, unassessed risk linked back to the finding), adds a
 * remediation action owned by a control owner, the owner reports completion and cannot validate it,
 * someone else validates it, and the finding is closed. A read-only user can read the finding but
 * is offered none of the changes.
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

const isoDay = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

test.describe.configure({ mode: "serial" });

test.describe("findings and remediation", () => {
  const title = `Venue Wi-Fi controller uses a default admin password ${Date.now()}`;
  let findingNumber = "";
  let actionNumber = "";

  test("a finding is recorded and a Draft, unassessed risk is proposed from it", async ({ page }) => {
    await signInAs(page, "Marcus Oyelaran");
    await openNavSection(page, "Risk");
    await primaryNav(page).getByRole("link", { name: "Findings", exact: true }).click();
    await expect(page).toHaveURL(/\/findings$/);
    await page.getByRole("link", { name: "New finding" }).click();

    await page.getByLabel("Title").fill(title);
    await page.getByLabel("Severity").selectOption({ label: "High" });
    await page.getByLabel("Description").fill("The penetration test found the venue Wi-Fi controller still accepting the vendor's default admin password.");
    await page.locator("#source").selectOption({ label: "Assessment" });
    await page.getByLabel("Business impact").fill("Attendee and staff traffic could be intercepted at venues.");
    await page.locator("#ownerId").selectOption({ label: "Lucia Ferrari — Infrastructure Security Lead" });
    await page.getByRole("button", { name: "Record finding" }).click();

    await page.waitForURL(/\/findings\/FND-\d{4}-\d{4}$/);
    findingNumber = page.url().split("/").pop()!;
    const header = page.getByTestId("finding-header");
    await expect(header.getByRole("heading", { level: 1 })).toHaveText(title);
    await expect(header.getByText("Open", { exact: true })).toBeVisible();

    await header.getByRole("link", { name: "Propose a risk" }).click();
    await expect(page).toHaveURL(new RegExp(`/risks/new\\?fromFinding=${findingNumber}$`));
    await expect(page.getByText(`This form is prefilled from finding`)).toBeVisible();
    await expect(page.getByLabel("Risk title")).toHaveValue(title);
    await expect(page.locator("#businessConsequence")).toHaveValue("Attendee and staff traffic could be intercepted at venues.");
    await page.getByLabel("Risk category").selectOption({ label: "Network security" });
    await page.locator("#threatOrCondition").fill("a venue Wi-Fi controller that accepts the vendor's default admin password");
    await page.locator("#riskEvent").fill("an attacker takes over the venue wireless network");
    await page.locator("#affectedAssetOrProcess").fill("venue wireless networks");
    await page.getByRole("button", { name: "Create risk" }).click();

    await page.waitForURL(/\/risks\/CYB-\d{4}-\d{4}$/);
    const riskNumber = page.url().split("/").pop()!;
    // The proposed risk starts as a Draft, and unassessed is never shown as low.
    await expect(page.getByText("Draft").first()).toBeVisible();
    await expect(page.getByLabel("Risk position").getByText("Unassessed")).toHaveCount(3);

    await page.goto(`/findings/${findingNumber}?tab=relationships`);
    const linked = page.getByRole("row", { name: new RegExp(riskNumber) });
    await expect(linked.getByText("Risk proposed from this finding")).toBeVisible();
    await expect(linked.getByRole("button", { name: /Remove link/ })).toHaveCount(0);
  });

  test("a remediation action is added, reported complete by its owner and validated by someone else", async ({ page }) => {
    await signInAs(page, "Marcus Oyelaran");
    await page.goto(`/findings/${findingNumber}?tab=remediation`);
    await page.getByRole("button", { name: "Add remediation action" }).click();
    const add = page.getByRole("form", { name: "Add remediation action" });
    await add.getByLabel("Action").fill("Rotate the controller admin password and disable local accounts");
    await add.getByLabel("Owner").selectOption({ label: "Lucia Ferrari" });
    await add.getByLabel("Due date").fill(isoDay(14));
    await add.getByLabel("Estimated cost (estimate)").fill("500");
    await add.getByRole("button", { name: "Add action" }).click();
    await expect(add).toHaveCount(0);
    const row = page.getByRole("row", { name: /Rotate the controller admin password/ });
    await expect(row.getByText("Planned")).toBeVisible();
    actionNumber = (await row.getByRole("link", { name: /RMD-/ }).textContent())!.trim();
    await expect(page.getByTestId("finding-header").getByText("In Remediation", { exact: true })).toBeVisible();

    await switchTo(page, "Lucia Ferrari");
    await page.goto("/workspace");
    await expect(page.getByTestId("my-remediation").locator(`[data-remediation="${actionNumber}"]`)).toBeVisible();
    await page.goto(`/remediation/${actionNumber}`);
    await page.getByRole("button", { name: `Report complete ${actionNumber}` }).click();
    const complete = page.getByRole("form", { name: `Report complete ${actionNumber}` });
    await complete.getByLabel("What was done").fill("Admin password rotated into the vault and local accounts disabled on the controller.");
    await complete.getByLabel("Evidence that it was done").fill("Change CHG-2207");
    await complete.getByRole("button", { name: "Confirm: report complete" }).click();
    await expect(page.getByTestId("remediation-header").getByText("Reported complete, awaiting validation")).toBeVisible();
    // The owner cannot validate their own work.
    await expect(page.getByRole("button", { name: new RegExp(`Validate completion ${actionNumber}`) })).toHaveCount(0);

    await switchTo(page, "Marcus Oyelaran");
    await page.goto("/workspace");
    await expect(page.getByTestId("remediation-to-validate").locator(`[data-remediation="${actionNumber}"]`)).toBeVisible();
    await page.goto(`/remediation/${actionNumber}`);
    await page.getByRole("button", { name: `Validate completion ${actionNumber}` }).click();
    const validate = page.getByRole("form", { name: `Validate completion ${actionNumber}` });
    await validate.getByLabel("What you checked to confirm the work is done").fill("Checked the vault entry and the controller's local account list.");
    await validate.getByRole("button", { name: "Confirm: validate completion" }).click();
    await expect(page.getByTestId("remediation-header").getByText("Validated", { exact: true })).toBeVisible();
    await page.getByRole("link", { name: "Progress and Validation" }).click();
    await expect(page.getByText("by Lucia Ferrari")).toBeVisible();
    await expect(page.getByText("by Marcus Oyelaran")).toBeVisible();

    await page.goto(`/findings/${findingNumber}`);
    await page.getByRole("button", { name: "Close finding" }).click();
    await page.getByLabel("Why the finding is resolved").fill("The only remediation action is validated.");
    await page.getByRole("button", { name: "Confirm: close finding" }).click();
    await expect(page.getByTestId("finding-header").getByText("Closed", { exact: true })).toBeVisible();
    await expect(page.getByText("Closing a finding does not close, accept or rescore any linked risk.")).toBeVisible();
  });

  test("the registers list the work, and a read-only user is offered no changes", async ({ page }) => {
    await signInAs(page, "Jamie Park");
    await page.goto(`/remediation?q=${actionNumber}`);
    await expect(page.getByRole("link", { name: actionNumber })).toBeVisible();
    await page.goto(`/findings?q=${findingNumber}`);
    await expect(page.getByRole("link", { name: findingNumber })).toBeVisible();
    await expect(page.getByRole("link", { name: "New finding" })).toHaveCount(0);
    await page.goto(`/findings/${findingNumber}`);
    await expect(page.getByRole("link", { name: "Edit finding" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Propose a risk" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Reopen finding|Close finding/ })).toHaveCount(0);
    await page.goto("/exceptions/remediation");
    await expect(page.getByRole("heading", { name: "Remediation Plans", level: 1 })).toBeVisible();
  });
});
