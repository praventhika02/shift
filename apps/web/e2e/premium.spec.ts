import { expect, test } from "@playwright/test";

test("landing navigation and illustrative judgement", async ({ page }, testInfo) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Meet your future workplace." })).toBeVisible();
  await expect.poll(() => page.locator("img.hero-portrait").evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  await page.getByRole("link", { name: "See how it works" }).click();
  await expect(page).toHaveURL(/#how$/);
  await page.getByRole("button", { name: "Accept the claim" }).click();
  await expect(page.getByRole("status")).toContainText("Eight respondents");
  await page.getByRole("button", { name: "Question the claim" }).click();
  await expect(page.getByRole("status")).toContainText("60%");
  await page.evaluate(async () => {
    await document.querySelector<HTMLImageElement>(".hero-portrait")?.decode();
    window.scrollTo({ top: 0, behavior: "instant" });
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  });
  await page.screenshot({ path: testInfo.outputPath("desktop-landing.png"), animations: "disabled" });
  await page.getByRole("link", { name: "Start your shift" }).first().click();
  await expect(page).toHaveURL(/\/account\?mode=register$/);
  await expect(page.getByRole("button", { name: "Create an account" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  await expect(page.getByText("Enter a valid email address.")).toBeVisible();
  await page.getByRole("button", { name: "Show password" }).click();
  await expect(page.getByLabel("Password", { exact: true })).toHaveAttribute("type", "text");
});

test("mobile landing remains readable with reduced motion", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Meet your future workplace." })).toBeVisible();
  await expect.poll(() => page.locator("img.hero-portrait").evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  await page.screenshot({ path: testInfo.outputPath("mobile-landing.png"), animations: "disabled" });
  const characters = page.locator('[data-character="colleague"]');
  await expect(characters.last()).toHaveAttribute("data-state", "presenting");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.getByRole("link", { name: "Start your shift" }).first().click();
  await expect(page.getByRole("heading", { name: "Your SHIFT account" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({ path: testInfo.outputPath("mobile-account.png"), animations: "disabled" });
});
