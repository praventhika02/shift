import { expect, test } from "@playwright/test";

test("the browser can read the live API from the status screen", async ({ page }) => {
  const response = page.waitForResponse((item) => item.url().endsWith("/api/v1/health"));
  await page.goto("/status");
  expect((await response).ok()).toBe(true);
  await expect(page.getByRole("status")).toHaveText("SHIFT API is responding");
});

test("status screen recovers when API connectivity returns", async ({ page }) => {
  await page.route("**/api/v1/health", (route) => route.abort());
  await page.goto("/status");
  await expect(page.getByRole("status")).toHaveText("Could not reach the SHIFT API.");
  await page.unroute("**/api/v1/health");
  await page.getByRole("button", { name: "Check API again" }).click();
  await expect(page.getByRole("status")).toHaveText("SHIFT API is responding");
});

test("an unauthenticated visitor is redirected from the dashboard", async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/account$/);
  await expect(page.getByRole("heading", { name: "Your SHIFT account" })).toBeVisible();
});
