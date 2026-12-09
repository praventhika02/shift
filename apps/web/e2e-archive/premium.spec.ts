import { expect, test, type Page } from "@playwright/test";

test("public CTA points to registration and account validation still works", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "See how it works" }).click();
  await expect(page).toHaveURL(/#how$/);
  await page.getByRole("link", { name: "Begin your SHIFT" }).click();
  await expect(page).toHaveURL(/\/account\?mode=register$/);
  await expect(page.getByRole("button", { name: "Create an account" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  await expect(page.getByText("Enter a valid email address.")).toBeVisible();
  await page.getByRole("button", { name: "Show password" }).click();
  await expect(page.getByLabel("Password", { exact: true })).toHaveAttribute("type", "text");
});

async function startReview(page: Page) {
  for (const action of ["Meet your manager", "Meet your AI colleague", "Open the survey", "Review recommendations"]) {
    await page.getByRole("button", { name: action, exact: true }).click();
  }
}

for (const mobile of [false, true]) {
  const size = mobile ? "mobile" : "desktop";
  test(`${size} renders hero, stages, workplace preview and account`, async ({ page }, testInfo) => {
    if (mobile) {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.emulateMedia({ reducedMotion: "reduce" });
    }
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Meet your future workplace." })).toBeVisible();
    const portrait = page.locator("img.hero-portrait");
    await portrait.evaluate((image: HTMLImageElement) => image.decode());
    await expect(page.locator(".hero")).toHaveAttribute("data-playing", "true");
    const readTransform = () => portrait.evaluate((image) => getComputedStyle(image).transform);
    if (mobile) expect(await readTransform()).toBe("none");
    else {
      const first = await readTransform();
      await expect.poll(readTransform).not.toBe(first);
    }
    await page.screenshot({ path: testInfo.outputPath(`${size}-hero.png`) });
    await page.locator(".stage-grid").scrollIntoViewIfNeeded();
    await page.locator(".stage-grid img").evaluateAll((images) => Promise.all(images.map((img) => (img as HTMLImageElement).decode())));
    await page.locator(".stage-grid").screenshot({ path: testInfo.outputPath(`${size}-stages.png`) });
    const preview = page.locator(".preview-workspace");
    await preview.scrollIntoViewIfNeeded();
    await preview.locator("img").evaluate((image: HTMLImageElement) => image.decode());
    await preview.screenshot({ path: testInfo.outputPath(`${size}-preview-initial.png`) });
    await startReview(page);
    const claim = (number: number) => page.getByRole("button", { name: `Recommendation ${number}`, exact: true });
    await claim(2).focus();
    await page.keyboard.press("Enter");
    await expect(claim(2)).toHaveAttribute("aria-current", "step");
    await expect(page.getByText("The results confirm strong demand across Singapore.")).toBeVisible();
    await expect(page.getByText("The new product achieved a 60% preference rate among survey respondents.")).toHaveCount(0);
    await page.getByText("Open survey evidence", { exact: true }).click();
    await expect(page.getByText("One polytechnic campus")).toBeVisible();
    await page.getByRole("button", { name: "Approve", exact: true }).click();
    await page.getByRole("button", { name: "Request revision", exact: true }).click();
    await expect(page.getByRole("button", { name: "Request revision", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByText("Your decision:", { exact: false })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Continue to confidence" })).toBeDisabled();
    await preview.screenshot({ path: testInfo.outputPath(`${size}-preview-review.png`) });
    await claim(1).click();
    await page.getByRole("button", { name: "Approve", exact: true }).click();
    await claim(3).click();
    await page.getByRole("button", { name: "Request revision", exact: true }).click();
    await page.getByRole("button", { name: "Continue to confidence" }).click();
    const confidence = page.getByRole("slider", { name: /Overall confidence/ });
    await confidence.focus();
    await page.keyboard.press("ArrowRight");
    await expect(confidence).toHaveValue("71");
    await page.getByRole("button", { name: "Back to decisions" }).click();
    await expect(page.getByRole("status")).toHaveText("3 of 3 recommendations reviewed");
    await page.getByRole("button", { name: "Continue to confidence" }).click();
    await page.getByRole("button", { name: "Send review to manager" }).click();
    await expect(page.getByRole("heading", { name: "Manager’s feedback" })).toBeFocused();
    await preview.locator("img").evaluate((image: HTMLImageElement) => image.decode());
    await preview.screenshot({ path: testInfo.outputPath(`${size}-preview-results.png`) });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(mobile ? 390 : 1280);
    await page.getByRole("button", { name: "Replay experience" }).click();
    await expect(page.getByRole("heading", { name: "Welcome to your first day" })).toBeVisible();
    await startReview(page);
    await expect(page.getByRole("status")).toHaveText("0 of 3 recommendations reviewed");
    await page.goto("/account");
    await expect(page.getByRole("heading", { name: "Your SHIFT account" })).toBeVisible();
    await page.locator(".auth-art img").evaluate((image: HTMLImageElement) => image.decode());
    await page.screenshot({ path: testInfo.outputPath(`${size}-login.png`) });
  });
}

test("all eight fictional reviews calculate results from the submitted choices", async ({ page }) => {
  await page.goto("/");
  test.setTimeout(90_000);
  for (let mask = 0; mask < 8; mask++) {
    await startReview(page);
    for (let i = 0; i < 3; i++) {
      await page.getByRole("button", { name: `Recommendation ${i + 1}`, exact: true }).click();
      await page.getByRole("button", { name: mask & (1 << i) ? "Request revision" : "Approve", exact: true }).click();
    }
    await page.getByRole("button", { name: "Continue to confidence" }).click();
    await page.getByRole("slider", { name: /Overall confidence/ }).fill(String(mask * 10));
    await page.getByRole("button", { name: "Send review to manager" }).click();
    await page.getByText("Review details", { exact: true }).click();
    const detected = Number(Boolean(mask & 2)) + Number(Boolean(mask & 4));
    const falseAlarms = mask & 1;
    const metrics = page.locator(".preview-result dd");
    await expect(metrics).toHaveText([String(detected), String(2 - detected), String(falseAlarms), String(1 - falseAlarms), `${mask * 10}%`]);
    await page.getByRole("button", { name: "Replay experience" }).click();
  }
});
