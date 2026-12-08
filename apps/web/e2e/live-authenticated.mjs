// Explicitly invoked against approved live services. Not part of credential-free Playwright.
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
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
const sample = samples[Number(process.env.SHIFT_LIVE_SAMPLE ?? 2) - 1];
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
const browser = await chromium.launch();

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
  await page.getByLabel("Email").fill(user.email);
  await page.getByLabel("Password").fill(user.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL("**/dashboard");
  await page.goto("/dashboard/workflow");
  await page.getByRole("heading", { name: "Start a workplace experience" }).waitFor();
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

try {
  const owner = await provision();
  const stranger = await provision();
  const page = await login(owner);
  const otherPage = await login(stranger);

  const invalid = page.waitForResponse(response => response.url().endsWith("/coursework/text"));
  await page.getByLabel("Coursework title").fill("Synthetic coursework");
  await page.getByRole("button", { name: "Process coursework" }).click();
  assert.equal((await invalid).status(), 422);
  await page.getByRole("alert").filter({ hasText: "Request validation failed." }).waitFor();
  console.log("The interface showed a real validation failure.");

  const receiveJob = page.waitForResponse(response => response.url().endsWith("/job-analyses"));
  await page.getByLabel("Job posting", { exact: true }).fill(sample.job);
  await page.getByRole("button", { name: "Analyse posting" }).click();
  const jobResponse = await receiveJob;
  const job = await jobResponse.json();
  assert.equal(jobResponse.status(), 201, `Job analysis failed: ${job.error?.code}`);

  const receiveCourse = page.waitForResponse(response => response.url().endsWith("/coursework/text"));
  await page.getByLabel("Or paste coursework").fill(sample.course);
  await page.getByRole("button", { name: "Process coursework" }).click();
  const courseResponse = await receiveCourse;
  const course = await courseResponse.json();
  assert.equal(courseResponse.status(), 201, `Coursework failed: ${course.error?.code}`);

  const receiveMatches = page.waitForResponse(response => response.url().endsWith("/matches"));
  await page.getByRole("button", { name: "Find matches" }).click();
  const matchesResponse = await receiveMatches;
  assert.equal(matchesResponse.status(), 200);
  const matches = await matchesResponse.json();
  const candidate = matches.candidates.find(item => item.suitability === "strong")
    ?? matches.candidates.find(item => item.suitability === "partial");
  assert(candidate, "No viable match");
  await checkFailure(owner, {
    job_id: job.id, coursework_id: course.id, responsibility_id: candidate.responsibility_id,
  });
  const generation = page.waitForResponse(response => response.url().endsWith("/challenges"), { timeout: 240000 });
  await page.locator(`input[type=radio][value="${candidate.responsibility_id}"]`).check();
  await page.getByRole("button", { name: "Generate challenge" }).click();
  const status = await (await generation).json();
  assert.equal(status.state, "verified", `Live challenge rejected: ${status.error_code}`);
  await page.getByRole("heading", { name: "4. Read the supervisor brief" }).waitFor();

  const ownership = await request(`/rest/v1/challenges?select=user_id&id=eq.${status.id}`);
  assert.deepEqual(await ownership.json(), [{ user_id: owner.id }]);
  await page.reload();
  await page.getByRole("button", { name: "Continue saved setup" }).click();
  await page.getByRole("heading", { name: "4. Read the supervisor brief" }).waitFor();

  const attemptRequest = page.waitForResponse(response => response.url().endsWith("/attempts"));
  await page.getByRole("button", { name: "Start or resume attempt" }).click();
  const attempt = await (await attemptRequest).json();
  assert.equal((await call(page, `attempts/${attempt.id}/draft`)).status, 409);
  for (const path of [`job-analyses/${job.id}`, `coursework/${course.id}`,
    `challenges/${status.id}/brief`, `attempts/${attempt.id}/draft`]) {
    assert.equal((await call(otherPage, path)).status, 404);
  }
  assert.equal((await call(page, `challenge_keys/${status.id}`)).status, 404);

  await page.getByLabel("What is the task?").fill("Summarise results for the intended audience.");
  await page.getByLabel("What approach would you take?").fill("Compare the stated counts and limitations.");
  await page.getByLabel("What evidence is relevant?").fill("The evidence is in the synthetic coursework.");
  await page.getByLabel("What risks or limitations do you see?").fill("Scope is limited to the supplied coursework.");
  await page.getByLabel("Initial confidence (0–100)").fill("60");
  await page.getByRole("button", { name: "Submit reasoning" }).click();
  const draftRequest = page.waitForResponse(response => response.url().endsWith("/draft"));
  await page.getByRole("button", { name: "Reveal draft" }).click();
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
  if (process.env.SHIFT_LIVE_PHASE3 === "yes") {
    await completeExperience({ owner, page, otherPage, call, request, login, sample, status, attempt, draft });
  }
} catch (error) {
  // Avoid Playwright request traces or upstream response bodies in live test output.
  console.error("Live browser test failed:", error instanceof assert.AssertionError ? error.message : error.name);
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
