import { expect, test } from "@playwright/test";

test("the live development workflow and its proxy require a signed-in account", async ({ page, request }) => {
  await page.goto("/dashboard/workflow");
  await expect(page).toHaveURL(/\/account$/);
  const unauthorised = await request.get("/api/workflow/coursework/00000000-0000-4000-8000-000000000001");
  expect(unauthorised.status()).toBe(401);
  const unpublished = await request.get("/api/workflow/challenge_keys/00000000-0000-4000-8000-000000000001");
  expect(unpublished.status()).toBe(404);
});
