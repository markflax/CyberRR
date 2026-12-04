import { expect, test, type Page } from "@playwright/test";

async function signInAs(page: Page, name: string) {
  await page.goto("/login");
  const persona = page.getByLabel("Sign in as demonstration persona");
  const value = await persona.locator("option", { hasText: name }).getAttribute("value");
  await persona.selectOption(value!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL("**/dashboard");
}

test("changing a factor updates treatment priority without changing residual score", async ({ page }) => {
  const title = `E2E priority factor ${Date.now()}`;
  await signInAs(page, "Marcus Oyelaran");
  await page.goto("/risks/new");
  await page.getByLabel("Risk title").fill(title);
  await page.getByLabel("Risk category").selectOption({ label: "Ransomware" });
  await page.getByLabel("Date identified").fill(new Date().toISOString().slice(0, 10));
  await page.locator("#threatOrCondition").fill("exposed management interfaces on backup servers");
  await page.locator("#riskEvent").fill("ransomware encryption of backup infrastructure");
  await page.locator("#affectedAssetOrProcess").fill("backup and recovery services");
  await page.locator("#businessConsequence").fill("inability to restore systems after an incident");
  await page.getByLabel("Accountable business risk owner").selectOption({ label: "Nicole Brandt" });
  await page.getByRole("button", { name: "Create risk" }).click();
  await page.waitForURL(/\/risks\/CYB-\d{4}-\d{4}$/);
  const riskNumber = page.url().split("/").pop()!;

  await page.getByRole("button", { name: "Move to Identified" }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL("**/login**");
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
  await page.locator("#affectedContext").fill("Backup and recovery services.");
  await next(3);
  await page.locator("#threats").fill("Ransomware operators targeting backup infrastructure.");
  await next(4);
  await page.locator('input[name="inherentLikelihood"][value="3"]').check();
  await page.locator("#inherentLikelihoodRationale").fill("Interfaces are exposed on the management network.");
  await next(5);
  await page.locator("#dim-FINANCIAL").selectOption("3");
  await page.locator("#inherentImpactRationale").fill("Recovery downtime would be costly.");
  await next(6);
  await page.getByLabel(/Immutable backups with periodic restore testing/).check();
  await next(7);
  await page.getByLabel(/^Design effectiveness of Immutable backups/).selectOption("EFFECTIVE");
  await page.getByLabel(/^Operating effectiveness of Immutable backups/).selectOption("PARTIALLY_EFFECTIVE");
  await page.getByLabel(/^Supporting evidence for Immutable backups/).fill("E2E backup restore note");
  await next(8);
  await page.locator('input[name="residualLikelihood"][value="3"]').check();
  await page.locator('input[name="residualImpact"][value="3"]').check();
  await page.locator("#residualRationale").fill("Controls reduce likelihood but encrypted backups would still hurt recovery.");
  await next(9);
  await next(10);
  await page.getByRole("radio", { name: /^Mitigate/ }).check();
  await page.locator("#treatmentRationale").fill("Improve backup isolation and monitoring.");
  await page.locator("#treatmentAction").fill("Segment backup management and add alerting.");
  await page.locator("#treatmentOwnerId").selectOption({ label: "Ben Hartley — Infrastructure Program Manager" });
  await page.locator("#treatmentTargetDate").fill(new Date(Date.now() + 90 * 86_400_000).toISOString().slice(0, 10));
  await next(11);
  await page.locator('input[name="targetLikelihood"][value="2"]').check();
  await page.locator('input[name="targetImpact"][value="2"]').check();
  await page.locator("#targetRationale").fill("Isolation limits spread.");
  await next(12);
  await page.locator("#rationale").fill("E2E assessment rationale for prioritization factor testing.");

  const velocitySelect = page.locator("[aria-labelledby='factor-RISK_VELOCITY-label']");
  const explanation = page.getByTestId("priority-explanation");
  await expect(explanation).toBeVisible();

  const saveDraft = page.getByRole("button", { name: "Save draft" });
  await velocitySelect.selectOption("2");
  await expect(saveDraft).toBeEnabled();
  await saveDraft.click();
  await expect(page.getByText(/Draft saved/)).toBeVisible();
  const priorityLow = await explanation.innerText();

  await velocitySelect.selectOption("5");
  await expect(page.getByText("Unsaved changes")).toBeVisible();
  await saveDraft.click();
  await expect(page.getByText(/Draft saved/)).toBeVisible();
  const priorityHigh = await explanation.innerText();

  expect(priorityHigh).not.toEqual(priorityLow);
  await expect(page.locator("body")).toContainText("Residual Moderate9");
});