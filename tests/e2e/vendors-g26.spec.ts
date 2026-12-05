import { expect, test } from "@playwright/test";

test("shows portal disabled messaging on the public accept page when the flag is off", async ({ page }) => {
  await page.goto("/vendor-portal/accept?invitation=x&token=y");
  await expect(page.getByRole("heading", { name: "Vendor portal" })).toBeVisible();
  await expect(page.getByText(/VENDOR_PORTAL_ENABLED/i)).toBeVisible();
});