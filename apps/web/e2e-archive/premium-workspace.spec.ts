import type { SavedSetup } from "../src/features/workflow/client";
import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";

// Synthetic UI fixture only. Supabase and workflow results here do not validate live services.
const owner = "00000000-0000-4000-8000-000000000001";
const attempt = "00000000-0000-4000-8000-000000000002";
const jobId = "00000000-0000-4000-8000-000000000003";
const courseId = "00000000-0000-4000-8000-000000000004";
const responsibility = "00000000-0000-4000-8000-000000000005";
const challengeId = "00000000-0000-4000-8000-000000000006";
const user = { id: owner, aud: "authenticated", role: "authenticated", email: "student@example.invalid", user_metadata: {}, app_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
const expiration = Math.floor(Date.now() / 1000) + 3600;
const token = `${Buffer.from('{"alg":"HS256","typ":"JWT"}').toString("base64url")}.${Buffer.from(JSON.stringify({ sub: owner, exp: expiration })).toString("base64url")}.fixture`;
const profile = { display_name: "Synthetic Student", education_level: "Diploma", academic_discipline: "Design", career_interests: "Service design" };
const challenge = "Compare two survey options";
const evidence = [{ id: "source-1", location: "Page 1", text: "12 of 20 respondents chose option A." }];
const statement = { id: "statement-1", section: "Survey findings", text: "Everybody chose option A.", evidence: [] };
const secondStatement = { id: "statement-2", section: "Study scope", text: "Twenty people responded.", evidence: [] };
const initialReasoning = { understanding: "Compare preferences.", approach: "Check the counts.", evidence: "Use the survey.", risks: "Small sample.", confidence: 80 };
const base = {
  id: attempt, role: "Design intern", coursework_title: "Synthetic survey", evidence,
  brief: { title: challenge, supervisor_brief: "Summarise the survey.", audience: "Project lead", deliverable: "Memo",
    scenario: "Review a survey before launch.", objective: "Compare preferences.", constraints: ["Use the supplied counts."],
    completion_criteria: ["State the sample size."], reasoning_questions: ["How many people responded?"] },
};

// Use Chromium's synthetic microphone signal to exercise the actual MediaRecorder API.
test.use({ launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] } });

test("synthetic signed-in UI supports onboarding, interrupted review, locking and text export", async ({ page, context }, testInfo) => {
  const fixtureUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  test.skip(fixtureUrl !== "http://127.0.0.1:15432", "Requires explicit local Supabase fixture URL.");
  test.setTimeout(90_000);
  let cursor: SavedSetup = {};
  let attemptStarted = false;
  let generationCalls = 0;
  let matchesReady = false;
  let legacyMatches = true;
  let savedProfile: typeof profile | null = null;
  const server = createServer(async (req, res) => {
    res.setHeader("content-type", "application/json");
    if (req.url?.startsWith("/auth/v1/user")) return res.end(JSON.stringify({ user }));
    if (req.url?.startsWith("/auth/v1/logout")) { res.statusCode = 204; return res.end(); }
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
    if (req.url?.startsWith("/rest/v1/attempts")) {
      const completed = new URL(req.url, fixtureUrl).searchParams.get("state") === "eq.completed";
      if (!completed && !attemptStarted) return res.end("[]");
      return res.end(JSON.stringify([{ id: attempt, state: completed ? "completed" : "reviewing", challenges: { title: challenge, job_analyses: { role_title: "Design intern" } } }]));
    }
    res.statusCode = 404;
    return res.end("{}");
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(15432, "127.0.0.1", resolve);
  });
  try {
    const auth = { access_token: token, expires_at: expiration, refresh_token: "synthetic-refresh", user };
    const applySession = () => context.addCookies([{ name: "sb-127-auth-token",
      value: "base64-" + Buffer.from(JSON.stringify(auth)).toString("base64url"),
      url: String(testInfo.project.use.baseURL) }]);
    await applySession();
    const capture = async (name: string) => {
      for (const size of ["desktop", "mobile"] as const) {
        const width = size === "desktop" ? 1280 : 390;
        await page.setViewportSize({ width, height: size === "desktop" ? 720 : 844 });
        await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        await page.screenshot({ path: testInfo.outputPath(`${size}-${name}.png`), animations: "disabled", fullPage: true });
      }
      await page.setViewportSize({ width: 1280, height: 720 });
    };
    const cite = [{ segment_id: evidence[0].id, quote: evidence[0].text }];
    const role = { id: jobId, posted: { posting_text: "Design intern. Review survey evidence and brief the project lead." }, responsibility_ids: [responsibility],
      classification_notice: "An estimate for practice.", framework: "Synthetic fixture",
      analysis: { title: { text: "Design intern", evidence: cite }, organisation: null, industry_estimate: null, summary: "Interpret survey evidence for product decisions.",
        responsibilities: [{ responsibility: { text: "Review survey evidence", evidence: cite }, display_title: "Review survey evidence",
          classification: "ai_assisted", rationale: "Summarise survey responses.", limitations: "The sample is small.",
          human_judgement: "Decide how much weight the survey deserves.", student_explanation: "Read survey results and flag their limitations.", competencies: ["Sense Making"] }],
        required_skills: [], preferred_skills: [], stated_deliverables: [] } };
    const coursework = { id: courseId, title: "Synthetic survey", context: { topic: "Product preferences", findings: [{ text: "Option A received 12 votes.", evidence: cite }], quantitative_observations: [] }, segments: evidence };
    const matches = { version: 2, candidates: [{ responsibility_id: responsibility, suitability: "partial", practice_feasibility: "feasible_with_limits",
      assignment_title: "Summarise survey preferences", potential_task: "Prepare a concise recommendation grounded in the sample.", deliverable: "Memo",
      explanation: "Practise interpreting scope and sample size.", existing_evidence: "The sample counts support comparison.",
      transferable_knowledge: ["Evidence interpretation"], missing_information: ["Wider sampling"], evidence: cite }] };
    const status = { id: challengeId, state: "verified", error_code: null };
    await page.route("**/api/workflow/**", async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname.replace("/api/workflow/", "");
      if (path === "experience-cursor") {
        if (request.method() === "POST") {
          cursor = request.postDataJSON();
          if (!cursor.contribution) expect(cursor).not.toHaveProperty("contribution");
        }
        return route.fulfill({ json: { ...cursor, challenge: cursor.selection && generationCalls ? status : null,
          attempt: cursor.selection && attemptStarted ? attempt : null } });
      }
      if (path.startsWith("job-analyses")) return route.fulfill({ json: role });
      if (path.startsWith("coursework")) return route.fulfill({ json: coursework });
      if (path === "matches") {
        if (request.method() === "GET" && legacyMatches) return route.fulfill({ status: 405, json: {
          error: { code: "http_error", message: "Request could not be completed." },
        } });
        if (request.method() === "POST") { matchesReady = true; legacyMatches = false; }
        return route.fulfill({ body: matchesReady ? JSON.stringify(matches) : "null", contentType: "application/json" });
      }
      if (path === "challenges") { generationCalls++; return route.fulfill({ json: status }); }
      if (path.endsWith("/status")) return route.fulfill({ json: status });
      if (path.endsWith("/brief")) return route.fulfill({ json: { ...base.brief, evidence: cite } });
      if (path.endsWith("/attempts")) {
        attemptStarted = true;
        return route.fulfill({ json: { id: attempt, challenge_id: challengeId, state: "briefed" } });
      }
      return route.fallback();
    });
    await page.goto("/");
    await expect(page.getByRole("link", { name: "Begin your SHIFT" })).toHaveAttribute("href", "/dashboard/profile");
    await page.getByRole("link", { name: "Begin your SHIFT" }).click();
    await expect(page.getByRole("heading", { name: "Student profile" })).toBeVisible();
    await page.getByLabel("Name", { exact: true }).fill(profile.display_name);
    await page.getByLabel("Education level").fill(profile.education_level);
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await page.getByLabel("Academic discipline").fill(profile.academic_discipline);
    await page.getByLabel("Career interests").fill(profile.career_interests);
    await capture("settings");
    await page.getByRole("button", { name: "Save profile" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Profile saved" })).toBeVisible();
    await page.goto("/");
    await expect(page.getByRole("link", { name: "Begin your SHIFT" })).toHaveAttribute("href", "/dashboard");
    await page.getByRole("link", { name: "Begin your SHIFT" }).click();
    await expect(page.getByRole("heading", { name: "Welcome, Synthetic Student" })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Main navigation" })).toHaveCount(0);
    await capture("dashboard");
    await page.getByRole("link", { name: "Start a new experience" }).click();
    await expect(page.getByRole("heading", { name: "Explore a role" })).toBeVisible();
    await expect(page.getByLabel("Coursework title")).toHaveCount(0);
    await capture("role-input");
    const posting = page.getByRole("textbox", { name: /^Job posting/ });
    await posting.fill("Too short");
    await page.getByRole("button", { name: "Analyse posting" }).click();
    await expect(page.getByText("Paste 30 to 50,000 characters", { exact: false })).toBeVisible();
    await expect(posting).toHaveValue("Too short");
    await posting.fill(role.posted.posting_text);
    await page.getByText("Optional posting details", { exact: true }).click();
    await page.getByLabel("Source URL").fill("ftp://example.invalid/job");
    await page.getByRole("button", { name: "Analyse posting" }).click();
    await expect(page.getByText("Use a full http:// or https:// address, or leave it blank.")).toBeVisible();
    await expect(posting).toHaveValue(role.posted.posting_text);
    await page.getByLabel("Source URL").fill("https://example.invalid/job");
    await page.getByRole("button", { name: "Analyse posting" }).click();
    await expect(page.getByText(role.analysis.responsibilities[0].student_explanation)).toBeVisible();
    await capture("role-insights");
    await page.getByRole("button", { name: "Continue to coursework" }).click();
    await expect(page.getByRole("textbox", { name: /^Job posting/ })).toHaveCount(0);
    await page.getByLabel("Coursework title").fill(coursework.title);
    await capture("coursework-upload");
    await page.getByLabel("Or paste coursework").fill("Synthetic coursework contains a survey with counts and one limitation.");
    await page.getByRole("button", { name: "Process coursework" }).click();
    await expect(page.getByText("Option A received 12 votes.", { exact: true })).toBeVisible();
    await page.getByLabel(/Your contribution/).fill("I wrote the survey questions.");
    await capture("coursework-insights");
    await page.getByRole("button", { name: "Connect coursework to role" }).click();
    await page.getByRole("button", { name: "Continue to assignments" }).click();
    expect(cursor.contribution).toBe("I wrote the survey questions.");
    await page.reload();
    await expect(page.getByRole("heading", { name: "Choose an assignment" })).toBeVisible();
    await page.getByRole("radio", { name: "Summarise survey preferences" }).check();
    await capture("assignment-selection");
    await page.getByRole("button", { name: "Generate challenge" }).click();
    await expect(page.getByRole("heading", { name: "Meet your supervisor" })).toBeVisible();
    await capture("supervisor-brief");
    await page.getByRole("button", { name: "Save and exit" }).click();
    await expect(page.getByText("Read your supervisor’s brief")).toBeVisible();
    await capture("saved-setup");
    await page.locator(".profile-menu summary").click();
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/account$/);
    await applySession();
    await page.goto("/dashboard");
    await expect(page.getByText("Read your supervisor’s brief")).toBeVisible();
    await page.getByRole("link", { name: "Continue saved setup" }).click();
    await expect(page.getByRole("heading", { name: "Meet your supervisor" })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("heading", { name: "Meet your supervisor" })).toBeVisible();
    expect(generationCalls).toBe(1);
    let state = "briefed";
    let reviewed = false;
    const decisions = new Map<string, unknown>();
    let failDraft = true;
    let deliverable: string | null = null;
    let handover: string | null = null;
    let pitchSubmitted = false;
    let draftRequests = 0;
    const current = () => ({ ...base, state, decisions: [...decisions.values()], review_submitted: reviewed, handover_submitted: pitchSubmitted, deliverable, handover,
      handover_followup: deliverable ? "What sample limitation would change your recommendation?" : null });
    await page.route("**/api/workflow/attempts/**", async (route) => {
      const path = new URL(route.request().url()).pathname.split("/").at(-1);
      const full = new URL(route.request().url()).pathname;
      if (path === "draft") {
        draftRequests++;
        if (state === "briefed" || failDraft) return route.fulfill({ status: state === "briefed" ? 409 : 503, json: { error: { message: "Draft unavailable. Try again." } } });
        return route.fulfill({ json: { statements: [statement, secondStatement] } });
      }
      if (path === "experience") return route.fulfill({ json: current() });
      if (path === "report" && state === "completed") return route.fulfill({ json: {
        experience: current(), draft: [statement, secondStatement], initial_reasoning: initialReasoning,
        metrics: { mistakes: 1, detected: 1, missed: 0, false_alarms: 0, correct_accepted: 1, detection_rate: 1,
          false_alarm_rate: null, mean_confidence: 80, accuracy: 1, judgments: [{ statement_id: statement.id, mistaken: true, confidence: 80 }] },
        feedback: {
          statements: [{ statement_id: statement.id, explanation_quality: "supported", correction_quality: "accurate",
            feedback: "Your revision expresses the surveyed group as a proportion.",
            evidence: [{ segment_id: evidence[0].id, quote: evidence[0].text }] }],
          independent_reasoning: "Grounded in the supplied count.",
          deliverable: { accuracy: "The preference rate is accurate. State the denominator in the memo." },
          handover: { clarity: "The caveat is clear. Identify who should run the follow-up." },
          improvements: ["Include both numerator and denominator."],
          practice: ["Draft a one-paragraph brief for a broader survey."],
        },
      } });
      if (path === "reasoning") state = "reviewing";
      else if (path === "review" && !reviewed) {
        const decision = route.request().postDataJSON();
        decisions.set(decision.statement_id, decision);
      }
      else if (full.endsWith("/review-coaching")) return route.fulfill({ json: { metrics: { detected: 0, missed: 0, false_alarms: 0 }, items: [] } });
      else if (full.endsWith("/review/submit")) reviewed = true;
      else if (full.endsWith("/deliverable/save")) deliverable = route.request().postDataJSON().content;
      else if (full.endsWith("/deliverable/submit")) { deliverable = route.request().postDataJSON().content; state = "review_finalised"; }
      else if (full.endsWith("/handover/save")) handover = route.request().postDataJSON().content;
      else if (full.endsWith("/handover/submit")) { handover = route.request().postDataJSON().content; pitchSubmitted = true; }
      else if (path === "assessment") state = "completed";
      else return route.fulfill({ status: 409, json: { error: { message: "Unavailable" } } });
      return route.fulfill({ json: {} });
    });

    await page.getByRole("button", { name: "Start or resume attempt" }).click();
    await expect(page.getByRole("heading", { name: "Independent reasoning" })).toBeVisible();
    await capture("independent-reasoning");
    expect(draftRequests).toBe(0);
    await expect(page.getByText("Everybody chose option A.")).toHaveCount(0);
    for (const [name, value] of Object.entries(initialReasoning)) await page.locator(`[name="${name}"]`).fill(String(value));
    await page.getByRole("button", { name: "Submit independent reasoning" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Draft unavailable" })).toBeVisible();
    failDraft = false;
    await page.getByRole("button", { name: "Retry draft" }).click();
    await expect(page.getByText("Everybody chose option A.")).toBeVisible();
    await expect(page.getByText("Verified mistake", { exact: true })).toHaveCount(0);
    await page.locator(".decision-card:visible").getByLabel("Decision", { exact: true }).selectOption("modify");
    await page.locator(".decision-card:visible").getByLabel("Reasoning", { exact: true }).fill("12 out of 20 is a majority.");
    await page.getByLabel("Corrected statement").fill("60% chose option A.");
    await page.locator(".decision-card:visible").getByLabel("Confidence (0–100)").fill("80");
    await page.locator(".decision-card:visible").getByRole("button", { name: "Save decision" }).click();
    await expect(page.getByText("1 of 2 decisions saved.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Submit and lock review" })).toBeDisabled();
    await page.getByRole("button", { name: "Next statement" }).click();
    await expect(page.getByText("Twenty people responded.")).toBeVisible();
    await expect(page.getByText("Everybody chose option A.")).toBeHidden();
    await page.getByRole("combobox", { name: "Decision" }).selectOption("accept");
    await page.getByRole("textbox", { name: "Reasoning", exact: true }).fill("The source establishes the denominator.");
    await page.getByRole("spinbutton", { name: /Confidence/ }).fill("80");
    await page.getByRole("button", { name: "Save decision" }).click();
    await expect(page.getByText("2 of 2 decisions saved.")).toBeVisible();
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
    await expect(page.locator(".decision-card:visible").getByLabel("Decision", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Submit and lock review" }).click();
    await page.getByRole("button", { name: "Confirm and lock review" }).click();
    await expect(page.getByLabel("Decision", { exact: true })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Supervisor coaching" })).toBeVisible();
    await capture("coaching");
    await page.getByRole("button", { name: "Apply this feedback" }).click();
    await expect(page.getByRole("heading", { name: "Write your workplace deliverable" })).toBeVisible();
    await capture("deliverable");
    await expect(page.getByRole("group", { name: "Work sample sections" })).toBeVisible();
    await page.getByLabel("Your deliverable").fill("60% chose option A.");
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Deliverable saved." })).toBeVisible();
    await page.reload();
    await expect(page.getByLabel("Your deliverable")).toHaveValue("60% chose option A.");
    await page.getByRole("button", { name: "Submit final version" }).click();
    await expect(page.getByRole("heading", { name: "Professional handover" })).toBeVisible();
    await capture("handover");
    await page.getByText("Rehearse aloud", { exact: true }).click();
    await page.getByRole("button", { name: "Record rehearsal" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Recording" })).toBeVisible();
    // Let the media stream deliver a playable segment before ending this short rehearsal.
    await page.waitForTimeout(600);
    await page.getByRole("button", { name: "Stop recording" }).click();
    const rehearsal = page.locator("audio");
    await expect(rehearsal).toBeVisible();
    await rehearsal.evaluate(async (audio: HTMLAudioElement) => { await audio.play(); });
    await expect.poll(() => rehearsal.evaluate((audio: HTMLAudioElement) => audio.currentTime)).toBeGreaterThan(0);
    await page.getByLabel("Your written handover").fill("Use the survey result with a small-sample caveat.");
    await page.getByRole("button", { name: "Present to supervisor" }).click();
    await expect(page.getByRole("heading", { name: "Supervisor follow-up" })).toBeVisible();
    await capture("handover-follow-up");
    await page.getByRole("button", { name: "Submit final version" }).click();
    await expect(page.locator(".document-panel").getByRole("alert"))
      .toHaveText("Answer the supervisor’s follow-up before submitting.");
    const answer = "A different preference in a wider sample would change the recommendation.";
    await page.getByLabel("Your follow-up response").fill(answer);
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Handover saved." })).toBeVisible();
    await page.reload();
    await expect(page.getByLabel("Your follow-up response")).toHaveValue(answer);
    await page.getByRole("button", { name: "Submit final version" }).click();
    await expect(page.getByRole("heading", { name: "Assessment and feedback" })).toBeVisible();
    await capture("assessment");
    await page.getByRole("button", { name: "Generate feedback or check status" }).click();
    await expect(page.getByRole("heading", { name: "Workplace experience report" })).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator(".experience-storyboard").screenshot({ path: testInfo.outputPath("mobile-final-report.png"), animations: "disabled" });
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.locator(".experience-storyboard").screenshot({ path: testInfo.outputPath("desktop-final-report.png"), animations: "disabled" });
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: /Download readable report/ }).click();
    const exported = await download;
    expect(exported.suggestedFilename()).toBe("shift-workplace-experience.txt");
    expect(await readFile((await exported.path())!, "utf8")).toContain("60% chose option A.");
    await page.getByRole("link", { name: "My Experiences" }).click();
    await expect(page.getByRole("heading", { name: "My Experiences" })).toBeVisible();
    await expect(page.getByText(/Design intern/)).toBeVisible();
    await capture("my-experiences");
    await page.getByRole("link", { name: "My Reports" }).click();
    await expect(page.getByRole("heading", { name: "My Reports" })).toBeVisible();
    await expect(page.getByRole("link", { name: /Open report/ })).toBeVisible();
    await capture("my-reports");
    const workDownload = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download work sample" }).click();
    const workFile = await workDownload;
    expect(workFile.suggestedFilename()).toBe("shift-work-sample.txt");
    expect(await readFile((await workFile.path())!, "utf8")).toContain("60% chose option A.");
    await page.locator(".profile-menu summary").click();
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/account$/);
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/account$/);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
