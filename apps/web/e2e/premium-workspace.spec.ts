import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";

// Synthetic UI fixture only. Supabase and workflow results here do not validate live services.
const owner = "00000000-0000-4000-8000-000000000001";
const attempt = "00000000-0000-4000-8000-000000000002";
const user = { id: owner, aud: "authenticated", role: "authenticated", email: "student@example.invalid", user_metadata: {}, app_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
const expiration = Math.floor(Date.now() / 1000) + 3600;
const token = `${Buffer.from('{"alg":"HS256","typ":"JWT"}').toString("base64url")}.${Buffer.from(JSON.stringify({ sub: owner, exp: expiration })).toString("base64url")}.fixture`;
const profile = { display_name: "Synthetic Student", education_level: "Diploma", academic_discipline: "Design", career_interests: "Service design" };
const challenge = "Compare two survey options";
const evidence = [{ id: "source-1", location: "Page 1", text: "12 of 20 respondents chose option A." }];
const statement = { id: "statement-1", section: "Survey findings", text: "Everybody chose option A.", evidence: [] };
const initialReasoning = { understanding: "Compare preferences.", approach: "Check the counts.", evidence: "Use the survey.", risks: "Small sample.", confidence: 80 };
const base = {
  id: attempt, role: "Design intern", coursework_title: "Synthetic survey", evidence,
  brief: { title: challenge, supervisor_brief: "Summarise the survey.", audience: "Project lead", deliverable: "Memo",
    scenario: "Review a survey before launch.", objective: "Compare preferences.", constraints: ["Use the supplied counts."],
    completion_criteria: ["State the sample size."], reasoning_questions: ["How many people responded?"] },
};

test("synthetic signed-in UI supports onboarding, interrupted review, locking and text export", async ({ page, context }, testInfo) => {
  const fixtureUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  test.skip(fixtureUrl !== "http://127.0.0.1:15432", "Requires explicit local Supabase fixture URL.");
  let savedProfile: typeof profile | null = null;
  const server = createServer(async (req, res) => {
    res.setHeader("content-type", "application/json");
    if (req.url?.startsWith("/auth/v1/user")) return res.end(JSON.stringify({ user }));
    if (req.url?.startsWith("/rest/v1/profiles")) {
      if (req.method === "POST") {
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        savedProfile = JSON.parse(Buffer.concat(chunks).toString()) as typeof profile;
        res.statusCode = 201;
        return res.end();
      }
      return res.end(JSON.stringify(savedProfile ? [savedProfile] : []));
    }
    if (req.url?.startsWith("/rest/v1/attempts")) return res.end(JSON.stringify([
      { id: attempt, state: "reviewing", challenges: { title: challenge } },
    ]));
    res.statusCode = 404;
    return res.end("{}");
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(15432, "127.0.0.1", resolve);
  });
  try {
    const auth = { access_token: token, expires_at: expiration, refresh_token: "synthetic-refresh", user };
    await context.addCookies([{ name: "sb-127-auth-token", value: "base64-" + Buffer.from(JSON.stringify(auth)).toString("base64url"), url: page.url() === "about:blank" ? String(testInfo.project.use.baseURL) : page.url() }]);
    await page.goto("/dashboard");
    await expect(page.getByRole("heading", { name: "Your workspace" })).toBeVisible();
    await page.getByLabel("Name", { exact: true }).fill(profile.display_name);
    await page.getByLabel("Education level").fill(profile.education_level);
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await page.getByLabel("Academic discipline").fill(profile.academic_discipline);
    await page.getByLabel("Career interests").fill(profile.career_interests);
    await page.getByRole("button", { name: "Save profile" }).click();
    await expect(page.getByRole("heading", { name: "Welcome, Synthetic Student" })).toBeVisible();
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await page.screenshot({ path: testInfo.outputPath("desktop-dashboard.png"), animations: "disabled" });

    let state = "briefed";
    let reviewed = false;
    let decisions: unknown[] = [];
    let failDraft = true;
    let deliverable: string | null = null;
    let handover: string | null = null;
    let draftRequests = 0;
    const current = () => ({ ...base, state, decisions, review_submitted: reviewed, handover_submitted: Boolean(handover), deliverable, handover });
    await page.route("**/api/workflow/attempts/**", async (route) => {
      const path = new URL(route.request().url()).pathname.split("/").at(-1);
      const full = new URL(route.request().url()).pathname;
      if (path === "draft") {
        draftRequests++;
        if (state === "briefed" || failDraft) return route.fulfill({ status: state === "briefed" ? 409 : 503, json: { error: { message: "Draft unavailable. Try again." } } });
        return route.fulfill({ json: { statements: [statement] } });
      }
      if (path === "experience") return route.fulfill({ json: current() });
      if (path === "report" && state === "completed") return route.fulfill({ json: {
        experience: current(), draft: [statement], initial_reasoning: initialReasoning,
        metrics: { mistakes: 1, detected: 1, missed: 0, false_alarms: 0, correct_accepted: 0, detection_rate: 1,
          false_alarm_rate: null, mean_confidence: 80, accuracy: 1, judgments: [{ statement_id: statement.id, mistaken: true, confidence: 80 }] },
        feedback: { statements: [], independent_reasoning: "Grounded in the supplied count.", deliverable: {}, handover: {}, improvements: [], practice: [] },
      } });
      if (path === "reasoning") state = "reviewing";
      else if (path === "review" && !reviewed) decisions = [route.request().postDataJSON()];
      else if (full.endsWith("/review/submit")) reviewed = true;
      else if (full.endsWith("/deliverable/submit")) { deliverable = route.request().postDataJSON().content; state = "review_finalised"; }
      else if (full.endsWith("/handover/submit")) handover = route.request().postDataJSON().content;
      else if (path === "assessment") state = "completed";
      else return route.fulfill({ status: 409, json: { error: { message: "Unavailable" } } });
      return route.fulfill({ json: {} });
    });

    await page.getByRole("link", { name: /continue experience/i }).click();
    await expect(page.getByRole("heading", { name: "Independent reasoning" })).toBeVisible();
    expect(draftRequests).toBe(0);
    await expect(page.getByText("Everybody chose option A.")).toHaveCount(0);
    for (const [name, value] of Object.entries(initialReasoning)) await page.locator(`[name="${name}"]`).fill(String(value));
    await page.getByRole("button", { name: "Submit independent reasoning" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Draft unavailable" })).toBeVisible();
    failDraft = false;
    await page.getByRole("button", { name: "Retry draft" }).click();
    await expect(page.getByText("Everybody chose option A.")).toBeVisible();
    await expect(page.getByText("Verified mistake", { exact: true })).toHaveCount(0);
    await page.getByLabel("Decision", { exact: true }).selectOption("modify");
    await page.getByLabel("Reasoning", { exact: true }).fill("12 out of 20 is a majority.");
    await page.getByLabel("Corrected statement").fill("60% chose option A.");
    await page.getByLabel("Confidence (0–100)").fill("80");
    await page.getByRole("button", { name: "Save decision" }).click();
    await expect(page.getByText("1 of 1 decisions saved.")).toBeVisible();
    await page.reload();
    await expect(page.getByLabel("Corrected statement")).toHaveValue("60% chose option A.");
    await page.screenshot({ path: testInfo.outputPath("desktop-review.png"), animations: "disabled" });
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await page.getByRole("heading", { name: "Review the AI colleague’s draft" }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath("mobile-review.png"), animations: "disabled" });
    await page.getByRole("button", { name: "Submit and lock review" }).click();
    await expect(page.getByRole("dialog", { name: "Lock your review?" })).toBeVisible();
    await page.getByRole("button", { name: "Keep editing" }).click();
    await expect(page.getByLabel("Decision", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Submit and lock review" }).click();
    await page.getByRole("button", { name: "Confirm and lock review" }).click();
    await expect(page.getByLabel("Decision", { exact: true })).toHaveCount(0);
    await page.getByLabel("Your deliverable").fill("60% chose option A.");
    await page.getByRole("button", { name: "Submit final version" }).click();
    await page.getByLabel("Your written handover").fill("Use the survey result with a small-sample caveat.");
    await page.getByRole("button", { name: "Submit final version" }).click();
    await page.getByRole("button", { name: "Generate feedback or check status" }).click();
    await expect(page.getByRole("heading", { name: "Workplace experience report" })).toBeVisible();
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: /Download readable report/ }).click();
    const exported = await download;
    expect(exported.suggestedFilename()).toBe("shift-workplace-experience.txt");
    expect(await readFile((await exported.path())!, "utf8")).toContain("60% chose option A.");
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
