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
  await page.getByRole("button", { name: "Start assessment" }).click();
  await page.waitForURL(`**/risks/${riskNumber}/assess`);

  for (let step = 1; step < 12; step++) {
    if (step >= 4) {
      const radio = page.locator('input[name="inherentLikelihood"][value="3"]');
      if (await radio.isVisible()) await radio.check();
    }
    if (step === 8) {
      await page.locator('input[name="residualLikelihood"][value="3"]').check();
      await page.locator('input[name="residualImpact"][value="3"]').check();
      await page.locator("#residualRationale").fill("Controls reduce likelihood but encrypted backups would still hurt recovery.");
    }
    if (step === 10) {
      await page.getByLabel("Mitigate").click();
      await page.locator("#treatmentRationale").fill("Improve backup isolation and monitoring.");
    }
    if (step === 11) {
      await page.locator('input[name="targetLikelihood"][value="2"]').check();
      await page.locator('input[name="targetImpact"][value="2"]').check();
      await page.locator("#targetRationale").fill("Isolation limits spread.");
    }
    await page.getByRole("button", { name: "Save and continue" }).click();
  }

  const priority = page.getByTestId("treatment-priority");
  const residualBefore = await page.getByText("Residual").locator("..").innerText();
  await page.locator("select").filter({ has: page.locator("option", { hasText: "Not rated" }) }).first().selectOption("2");
  await page.getByRole("button", { name: "Save draft" }).click();
  const priorityLow = await priority.innerText();
  await page.locator("select").filter({ has: page.locator("option", { hasText: "2" }) }).first().selectOption("5");
  await page.getByRole("button", { name: "Save draft" }).click();
  const priorityHigh = await priority.innerText();
  expect(priorityHigh).not.toEqual(priorityLow);
  const residualAfter = await page.getByText("Residual").locator("..").innerText();
  expect(residualAfter).toContain("9");
  expect(residualBefore).toContain("9");
});