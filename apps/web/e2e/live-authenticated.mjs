// Explicitly invoked against approved live services. Not part of credential-free Playwright.
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdir, writeFile, readFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { completeExperience } from "./phase-three-live-steps.mjs";

process.loadEnvFile(new URL("../../api/.env", import.meta.url));
const { SHIFT_SUPABASE_URL: project, SHIFT_SUPABASE_SECRET_KEY: secret,
  SHIFT_SUPABASE_PUBLISHABLE_KEY: publishable } = process.env;
const web = process.env.SHIFT_LIVE_WEB_URL ?? "http://localhost:13001";
const failedApi = process.env.SHIFT_LIVE_FAILED_API;
assert(project && secret && publishable, "Set the ignored API environment file");
assert.equal(process.env.SHIFT_APPROVED_LIVE_TEST, "yes", "Explicitly enable synthetic test writes");
const samples = JSON.parse(await readFile(new URL(
  "../../api/tests/fixtures/gemini_reliability.json", import.meta.url,
), "utf8"));
samples.push(JSON.parse(await readFile(new URL(
  "../../api/tests/fixtures/fridge_wizard_practice.json", import.meta.url,
), "utf8")));
const cases = (process.env.SHIFT_LIVE_SAMPLES ?? process.env.SHIFT_LIVE_SAMPLE ?? "2").split(",").map(Number);
assert(cases.every(number => Number.isInteger(number) && samples[number - 1]), "Unknown synthetic sample");
const legacyApi = process.env.SHIFT_LIVE_LEGACY_API;
const captures = process.env.SHIFT_LIVE_SCREENSHOTS;
if (captures) await mkdir(captures, { recursive: true });
const adminHeader = { apikey: secret, "Content-Type": "application/json" };
if (secret.startsWith("eyJ")) adminHeader.Authorization = `Bearer ${secret}`;
if (process.env.SHIFT_LIVE_PHASE3 === "yes") {
  const response = await fetch(new URL(
    "/rest/v1/attempts?select=review_submitted_at,handover_submitted_at&limit=0", project,
  ), { headers: adminHeader });
  if (!response.ok) {
    console.error(`Phase 3 preflight could not verify the required schema (HTTP ${response.status}).`);
    process.exit(1);
  }
}
const users = [];
const browser = await chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });

async function request(path, options = {}, headers = adminHeader) {
  return fetch(new URL(path, project), { ...options, headers: { ...headers, ...options.headers } });
}

async function provision() {
  const username = randomUUID();
  const email = `shift-eval-${username}@example.com`;
  const password = randomBytes(20).toString("hex");
  const response = await request("/auth/v1/admin/users", {
    method: "POST", body: JSON.stringify({ email, password, email_confirm: true }),
  });
  assert(response.ok, "Temporary Supabase user creation failed");
  const { id } = await response.json();
  assert.match(id, /^[\da-f-]{36}$/);
  users.push(id);
  return { id, email, password };
}

async function cleanup(owner) {
  const listed = await request("/storage/v1/object/list/coursework", {
    method: "POST", body: JSON.stringify({ prefix: owner, limit: 100 }),
  });
  assert(listed.ok, "Could not list temporary coursework");
  const entries = await listed.json();
  const paths = entries.map(({ name }) => {
    assert.match(name, /^[a-f\d]{64}\.(txt|pdf|docx)$/);
    return `${owner}/${name}`;
  });
  if (paths.length > 0) {
    const removed = await request("/storage/v1/object/coursework", {
      method: "DELETE", body: JSON.stringify({ prefixes: paths }),
    });
    assert(removed.ok, "Could not remove temporary coursework");
  }
  const deleted = await request(`/auth/v1/admin/users/${owner}`, { method: "DELETE" });
  assert(deleted.ok, "Could not delete temporary test account");
  const tables = ["job_analyses", "coursework", "coursework_matches", "challenge_generations",
    "challenges", "attempts", "initial_reasoning", "review_decisions", "deliverables", "handovers",
    "assessments"];
  if (process.env.SHIFT_LIVE_PHASE3 === "yes") tables.push("student_workspaces");
  await Promise.all(tables.map(async (table) => {
    const remaining = await request(`/rest/v1/${table}?select=user_id&user_id=eq.${owner}&limit=1`);
    assert(remaining.ok && (await remaining.json()).length === 0, `Temporary rows remain in ${table}`);
  }));
  const storage = await request("/storage/v1/object/list/coursework", {
    method: "POST", body: JSON.stringify({ prefix: owner, limit: 1 }),
  });
  assert(storage.ok && (await storage.json()).length === 0, "Temporary objects remain");
  const auth = await request(`/auth/v1/admin/users/${owner}`);
  assert.equal(auth.status, 404, "Test user still exists");
  console.log("Temporary account, storage and workflow row cleanup verified.");
}

async function login(user) {
  const context = await browser.newContext({ baseURL: web });
  const page = await context.newPage();
  page.setDefaultTimeout(75000);
  await page.goto("/account");
  const form = page.locator("form");
  await form.getByLabel("Email", { exact: true }).fill(user.email);
  await form.getByLabel("Password", { exact: true }).fill(user.password);
  await form.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL("**/dashboard");

  return page;
}

async function call(page, path, payload) {
  return page.evaluate(async ({ path, payload }) => {
    const options = payload === undefined ? {} : {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    };
    const response = await fetch(`/api/workflow/${path}`, options);
    return { status: response.status, data: await response.json() };
  }, { path, payload });
}

async function checkFailure(owner, input) {
  if (!failedApi) return;
  const loginResponse = await request("/auth/v1/token?grant_type=password", {
    method: "POST", body: JSON.stringify({ email: owner.email, password: owner.password }),
  }, { apikey: publishable, "Content-Type": "application/json" });
  assert(loginResponse.ok, "Test token minting failed");
  const { access_token: token } = await loginResponse.json();
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  const response = await fetch(`${failedApi}/api/v1/challenges`, {
    method: "POST", headers, body: JSON.stringify({ ...input, idempotency_key: randomUUID() }),
  });
  assert(response.ok);
  const failed = await response.json();
  assert.equal(failed.state, "failed");
  assert.equal(failed.error_code, "ai_model_unavailable");
  assert.equal((await fetch(`${failedApi}/api/v1/challenges/${failed.id}/brief`, { headers })).status, 404);
  assert.equal((await fetch(`${failedApi}/api/v1/challenges/${failed.id}/attempts`, {
    method: "POST", headers,
  })).status, 404);
  console.log("Unavailable model saved a failed status without a usable brief or attempt.");
}

async function submitWithRecovery(page, path, button, timeout = 180000) {
  const run = async () => {
    const reply = page.waitForResponse(response => response.url().endsWith(path) &&
      response.request().method() === "POST", { timeout });
    await page.getByRole("button", { name: button, exact: true }).click();
    return reply;
  };
  let reply = await run();
  if ([503, 504].includes(reply.status())) {
    const payload = await reply.json();
    console.log(JSON.stringify({ stage: path, error: payload.error?.code, request_id: payload.error?.request_id, action: "retry saved inputs" }));
    await page.getByRole("button", { name: button, exact: true }).waitFor();
    reply = await run();
  }
  return reply;
}

async function captureStage(page, number, name) {
  if (!captures) return;
  await page.evaluate(() => window.scrollTo(0, 0));
  assert((await page.evaluate(() => document.documentElement.scrollWidth)) <= (page.viewportSize()?.width ?? 1280));
  await page.screenshot({ path: join(captures, "live-" + number + "-" + name + ".png"), fullPage: true });
}

let checkpoint = "preflight";
try {
  const probe = await browser.newPage();
  await probe.goto(new URL("/account", web).href);
  assert.equal(await probe.locator("form").getByLabel("Email", { exact: true }).count(), 1);
  assert.equal(await probe.locator("form").getByLabel("Password", { exact: true }).count(), 1);
  assert.equal(await probe.locator("form").getByRole("button", { name: "Sign in", exact: true }).count(), 1);
  await probe.close();
  console.log("Browser preflight found exactly one email, password and sign-in submit.");
  if (process.env.SHIFT_LIVE_PREFLIGHT_ONLY === "yes") process.exitCode = 0;
  else {
  checkpoint = "provisioning";
  const owner = await provision();
  const stranger = process.env.SHIFT_LIVE_SINGLE_USER === "yes" ? null : await provision();
  checkpoint = "signing in";
  const page = await login(owner);
  const otherPage = stranger ? await login(stranger) : null;
  let ownerToken;
  checkpoint = "legacy contract probe";
  if (legacyApi) {
    const minted = await request("/auth/v1/token?grant_type=password", {
      method: "POST", body: JSON.stringify({ email: owner.email, password: owner.password }),
    }, { apikey: publishable, "Content-Type": "application/json" });
    assert(minted.ok, "Could not authenticate the compatibility probe");
    ownerToken = (await minted.json()).access_token;
    const oldMatch = await fetch(`${legacyApi}/api/v1/matches`, { headers: { Authorization: `Bearer ${ownerToken}` } });
    const oldCursor = await fetch(`${legacyApi}/api/v1/experience-cursor`, {
      method: "POST", headers: { Authorization: `Bearer ${ownerToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ contribution: null }),
    });
    assert.equal(oldMatch.status, 405);
    assert.equal(oldCursor.status, 422);
    console.log(JSON.stringify({ legacy_match_get: oldMatch.status, legacy_cursor_post: oldCursor.status,
      match_request_id: oldMatch.headers.get("x-request-id"), cursor_request_id: oldCursor.headers.get("x-request-id") }));
  }

  for (const number of cases) {
  const sample = samples[number - 1];
  checkpoint = `sample ${number}: job creation`;
  try {
  console.log(`Starting synthetic workflow ${number}: ${sample.discipline}`);
  await page.goto("/dashboard/workflow?setup=new");
  await page.getByRole("heading", { name: "Explore a role" }).waitFor();
  const invalidPosting = await call(page, "job-analyses", { posting_text: sample.job, source_url: "ftp://example.invalid/job" });
  assert.equal(invalidPosting.status, 422);
  assert(invalidPosting.data.error.fields?.source_url);
  console.log("The updated job endpoint returned a source URL field error without generating.");
  const jobInputs = { posting_text: sample.job, source_url: "https://example.invalid/job", title: null, organisation: null };
  await page.getByText("Optional posting details", { exact: true }).click();
  await page.getByLabel("Source URL").fill(jobInputs.source_url);
  const receiveCursor = page.waitForResponse(response => response.url().endsWith("/experience-cursor") && response.request().method() === "POST");
  await page.getByRole("textbox", { name: /^Job posting/ }).fill(sample.job);
  const jobResponse = await submitWithRecovery(page, "/job-analyses", "Analyse posting");
  const job = await jobResponse.json();
  assert.equal(jobResponse.status(), 201, `Job analysis failed: ${job.error?.code}`);
  assert.equal((await receiveCursor).status(), 200, "Cursor did not save after successful job analysis");
  const same = await call(page, "job-analyses", jobInputs);
  assert.equal(same.status, 201);
  assert.equal(same.data.id, job.id);
  console.log("Valid source URL, cursor persistence and job retry idempotency verified.");

  await page.getByRole("button", { name: "Continue to coursework" }).waitFor();
  await captureStage(page, number, "discover");
  checkpoint = "coursework";
  await page.getByRole("button", { name: "Continue to coursework" }).click();
  const invalid = page.waitForResponse(response => response.url().endsWith("/coursework/text"));
  await page.getByLabel("Coursework title").fill("Synthetic coursework");
  await page.getByRole("button", { name: "Process coursework" }).click();
  assert.equal((await invalid).status(), 422);
  await page.getByRole("alert").filter({ hasText: "Request validation failed." }).waitFor();
  await page.getByLabel("Or paste coursework").fill(sample.course);
  const courseResponse = await submitWithRecovery(page, "/coursework/text", "Process coursework");
  const course = await courseResponse.json();
  assert.equal(courseResponse.status(), 201, `Coursework failed: ${course.error?.code}`);

  checkpoint = `sample ${number}: assignment`;
  const matchesResponse = await submitWithRecovery(page, "/matches", "Connect coursework to role");
  assert.equal(matchesResponse.status(), 200);
  await page.getByRole("button", { name: "Continue to assignments" }).waitFor();
  await captureStage(page, number, "connect");
  await page.getByRole("button", { name: "Continue to assignments" }).click();
  await captureStage(page, number, "choose");
  const matches = await matchesResponse.json();
  const eligible = matches.candidates.filter(item =>
    item.practice_feasibility === "feasible" || item.practice_feasibility === "feasible_with_limits");
  const practical = eligible.filter(item => item.decision && item.learning_goal && item.knowledge_transfer);
  const candidate = practical.find(item => /evaluat|validation|test|benchmark/i.test(item.assignment_title ?? ""))
    ?? practical[0];
  assert(candidate && matches.version === 3, "No fresh practical mission");
  console.log(JSON.stringify({ task: candidate.potential_task, decision: candidate.decision,
    learning_goal: candidate.learning_goal, deliverable: candidate.deliverable }));
  if (captures) await writeFile(join(captures, "fresh-match.json"), JSON.stringify({ job, course, matches, candidate }, null, 2));
  await checkFailure(owner, {
    job_id: job.id, coursework_id: course.id, responsibility_id: candidate.responsibility_id,
  });
  const generation = page.waitForResponse(response => response.url().endsWith("/challenges"), { timeout: 240000 });
  const choice = page.locator(`input[type=radio][value="${candidate.responsibility_id}"]`);
  if (!await choice.isVisible()) await page.getByText("More feasible assignments", { exact: true }).click();
  await choice.check();
  await page.getByRole("button", { name: "Generate challenge" }).click();
  const generated = await generation;
  let status = await generated.json();
  if (status.state === "failed" && ["challenge_unverified", "ai_timeout", "ai_unavailable"].includes(status.error_code)) {
    console.log(`Verified challenge was unavailable on the first request: ${status.error_code}. Trying the normal retry action once.`);
    const retry = page.waitForResponse(response => response.url().includes("/challenges?retry=true"), { timeout: 240000 });
    await page.getByRole("button", { name: "Retry challenge" }).click();
    status = await (await retry).json();
  }
  const legacyCursor = await call(page, "experience-cursor", {
    job: job.id, course: course.id, selection: generated.request().postDataJSON(),
  });
  assert.equal(legacyCursor.status, 200, "Legacy-shaped cursor did not save");
  assert.equal(status.state, "verified", `Live challenge rejected: ${status.error_code}`);
  await page.getByRole("heading", { name: "Meet your supervisor" }).waitFor();

  checkpoint = `sample ${number}: restore and ownership`;
  const ownership = await request(`/rest/v1/challenges?select=user_id&id=eq.${status.id}`);
  assert.deepEqual(await ownership.json(), [{ user_id: owner.id }]);
  await page.goto("/dashboard");
  await page.getByRole("link", { name: "Continue saved setup" }).click();
  await page.getByRole("heading", { name: "Meet your supervisor" }).waitFor();
  await page.reload();
  await page.getByRole("heading", { name: "Meet your supervisor" }).waitFor();
  if (captures) {
    await page.screenshot({ path: join(captures, `live-${number}-desktop-brief.png`), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    assert((await page.evaluate(() => document.documentElement.scrollWidth)) <= 390);
    await page.screenshot({ path: join(captures, `live-${number}-mobile-brief.png`), fullPage: true });
    await page.setViewportSize({ width: 1280, height: 720 });
  }
  console.log("Legacy-shaped saved setup reopened from the dashboard and after refresh.");

  checkpoint = `sample ${number}: attempt and reasoning gate`;
  const attemptRequest = page.waitForResponse(response => response.url().endsWith("/attempts"));
  await page.getByRole("button", { name: "Start or resume attempt" }).click();
  const attempt = await (await attemptRequest).json();
  assert.equal((await call(page, `attempts/${attempt.id}/draft`)).status, 409);
  for (const path of [`job-analyses/${job.id}`, `coursework/${course.id}`,
    `challenges/${status.id}/brief`, `attempts/${attempt.id}/draft`]) {
    if (otherPage) assert.equal((await call(otherPage, path)).status, 404);
  }
  assert.equal((await call(page, `challenge_keys/${status.id}`)).status, 404);

  await page.getByLabel("What is the task?").fill("Summarise results for the intended audience.");
  await page.getByLabel("What approach would you take?").fill("Compare the stated counts and limitations.");
  await page.getByLabel("What evidence is relevant?").fill("The evidence is in the synthetic coursework.");
  await page.getByLabel("What risks or limitations do you see?").fill("Scope is limited to the supplied coursework.");
  await page.getByLabel("Initial confidence (0–100)").fill("60");
  assert.equal((await call(page, "attempts/" + attempt.id + "/review-coaching")).status, 409);
  await captureStage(page, number, "independent-approach");
  const draftRequest = page.waitForResponse(response => response.url().endsWith("/draft"));
  await page.getByRole("button", { name: "Submit independent reasoning" }).click();
  const draftResponse = await draftRequest;
  assert.equal(draftResponse.status(), 200);
  const draft = await draftResponse.json();
  assert(draft.statements.length >= 5);
  for (const statement of draft.statements) {
    assert.deepEqual(Object.keys(statement).sort(), ["evidence", "id", "section", "text"]);
  }
  // A user token may read their draft after reasoning but never the private key via PostgREST.
  const tokenResponse = await request("/auth/v1/token?grant_type=password", {
    method: "POST", body: JSON.stringify({ email: owner.email, password: owner.password }),
  }, { apikey: publishable, "Content-Type": "application/json" });
  assert(tokenResponse.ok);
  const { access_token: token } = await tokenResponse.json();
  const keyResponse = await request(`/rest/v1/challenge_keys?select=id&challenge_id=eq.${status.id}`, {},
    { apikey: publishable, Authorization: `Bearer ${token}` });
  assert([401, 403].includes(keyResponse.status), "The user could read a private key table");
  console.log("Browser workflow verified ownership, refresh, private isolation and reasoning gate.");
  if (captures) {
    const brief = await call(page, "challenges/" + status.id + "/brief");
    assert.equal(brief.status, 200);
    await writeFile(join(captures, "live-" + number + "-discover.json"),
      JSON.stringify({ discipline: sample.discipline, job, course, matches, candidate, brief: brief.data, draft }, null, 2));
  }
  checkpoint = `sample ${number}: review, handover and report`;
  if (process.env.SHIFT_LIVE_PHASE3 === "yes") {
    await completeExperience({ owner, page, otherPage, call, request, login, sample, status, attempt, draft, captures, number });
  }
  } catch (error) {
    console.error(checkpoint, error instanceof assert.AssertionError ? error.message : error.name);
    process.exitCode = 1;
    if (error instanceof assert.AssertionError && /quota|rate_limit/.test(error.message)) break;
  }
  if (number !== cases.at(-1)) {
    checkpoint = "reusing the approved test user";
    const resumed = await login(owner);
    const session = await resumed.context().storageState();
    await page.context().addCookies(session.cookies);
    await resumed.context().close();
  }
  }
  }
} catch (error) {
  // Avoid Playwright request traces or upstream response bodies in live test output.
  console.error("Live browser test failed at", checkpoint, error instanceof assert.AssertionError ? error.message : error.name);
  process.exitCode = 1;
} finally {
  try {
    await browser.close();
  } finally {
    for (const owner of users) {
      try {
        await cleanup(owner);
      } catch {
        console.error("Cleanup requires attention for temporary user:", owner);
        process.exitCode = 1;
      }
    }
  }
}
