import { expect, test, type Page } from "@playwright/test";
import { openThirdPartyVendors, vendorsTabs } from "./helpers/navigation";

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

async function completeOnboardingStage(page: Page, stagePattern: RegExp) {
  const button = page.getByRole("button", { name: stagePattern });
  await expect(button).toBeVisible({ timeout: 15_000 });
  await expect(button).toBeEnabled();
  await button.click();
  await expect(button).toBeHidden({ timeout: 30_000 });
}

/** G24: onboarding cannot leave contract review without checklist + legal sign-off. */
async function completeContractSecurityReview(page: Page, vendorNumber: string) {
  await page.goto(`/vendors/inventory/${vendorNumber}`);
  await page.getByRole("button", { name: "Start contract security review" }).click();
  await page.waitForURL(/\/vendors\/contracts\/CTR-\d{4}-\d{4}$/);
  const contractUrl = page.url();
  for (let pass = 0; pass < 21; pass++) {
    const done = await page.getByText(/^Recorded as /).count();
    if (done >= 21) break;
    await page.getByRole("button", { name: "Save clause review" }).nth(done).click();
    await expect(page.getByText(/^Recorded as /)).toHaveCount(done + 1, { timeout: 15_000 });
  }
  await switchTo(page, "Sarah Levine");
  await page.goto(contractUrl);
  await page.getByRole("button", { name: "Record legal sign-off" }).click();
  await expect(page.getByText(/Sarah Levine/)).toBeVisible({ timeout: 15_000 });
  await switchTo(page, "Marcus Oyelaran");
}

test("procurement starts intake and the CISO approves through pending approval", async ({ page }) => {
  test.setTimeout(300_000);
  const vendorName = `E2E Intake Vendor ${Date.now()}`;
  await signInAs(page, "Marcus Oyelaran");

  await openThirdPartyVendors(page);
  await vendorsTabs(page).getByRole("link", { name: "Intake", exact: true }).click();
  await page.getByRole("link", { name: "Start intake" }).click();

  await page.getByLabel("Legal name").fill(vendorName);
  await page.getByLabel("Business owner").selectOption({ label: "Nicole Brandt" });
  await page.getByRole("checkbox", { name: "Venue Operations" }).check();
  await page.getByRole("button", { name: "Start intake" }).click();
  await page.waitForURL(/\/vendors\/intake\/VND-\d{4}-\d{4}$/);
  const vendorIntakeUrl = page.url();

  await page.getByLabel("What service is being purchased?").fill("Ticketing SaaS");
  await page.getByLabel("Who owns the business relationship?").fill("Nicole Brandt");
  await page.getByLabel("What systems and data will the vendor access?").fill("CRM contacts");
  await page.getByLabel("Will personal or sensitive information be processed?").selectOption("Yes");
  await page.getByLabel("Will the vendor access production environments?").selectOption("Yes");
  await page.getByLabel("Will AI be used?").selectOption("No");
  await page.getByLabel("Will subcontractors process company information?").selectOption("No");
  await page.getByLabel("Where will information be stored?").fill("United States");
  await page.getByLabel("Is the vendor supporting a critical business process?").selectOption("Yes");
  await page.getByLabel("What is the impact of a vendor outage?").selectOption("HIGH");
  await page.getByLabel("Are regulatory or contractual obligations involved?").selectOption("Yes");
  await page.getByLabel("Is the contract value or data volume material to the organization?").selectOption("Yes");

  await page.getByRole("button", { name: "Finalize intake answers" }).click();
  await expect(page.getByText("Security: Required")).toBeVisible();

  await completeOnboardingStage(page, /Complete intake review stage/i);
  await completeOnboardingStage(page, /Complete due diligence stage/i);
  await completeOnboardingStage(page, /Complete security assessment stage/i);
  const vendorNumber = vendorIntakeUrl.split("/").pop()!;
  await completeContractSecurityReview(page, vendorNumber);
  await page.goto(vendorIntakeUrl);
  await completeOnboardingStage(page, /Complete contract review stage/i);

  await switchTo(page, "Dana Whitfield");
  await page.goto(vendorIntakeUrl);
  await page.getByRole("button", { name: "Approve vendor onboarding" }).click();
  await expect(page.getByText(/· Active$/)).toBeVisible();
});