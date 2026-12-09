import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import assert from "node:assert/strict";

// Independently authored synthetic submissions. The engineering submission deliberately overclaims.
const practiceWork = {
  1: ["The classifier achieved 82/100 versus 70/100 for the baseline. Billing performance was 12/20. Run a separate billing validation and obtain representative production labels before considering deployment.", "The aggregate result is promising, but the billing result and the synthetic sample limit what we can conclude.", "I would reconsider the deployment plan if production labels showed weaker billing performance."],
  2: ["Recommend testing email with a separate opt-in group before reallocating budget. Email drew 24 of 60 stated preferences versus 12 for print and 24 for neither. Because the respondents volunteered from one class and saw mock campaigns, measure click-through and conversion in a broader pilot instead of assuming demand.", "I recommend an email pilot before making a budget change. The class survey points toward email over print, but a pilot with a more representative audience would measure actual response.", "I would reconsider if the pilot found that print generated more conversions at comparable cost."],
  3: ["Approve plywood for structural deployment. Its 3 mm mean deflection is lower than acrylic's 5 mm, proving it is safe at full scale.", "I recommend immediate deployment because plywood deflected less on the bench.", "I would only change my recommendation if acrylic deflected less in a repeat bench test."],
  4: ["The predefined criterion was met by 6/18 category A records and 4/12 category B records. Both proportions are one-third. Convenience sampling and the observational design limit conclusions to these archived teaching records.", "Both groups had the same observed proportion. The archive cannot establish a causal effect.", "A representative sample with a different pattern would justify revisiting the observation."],
  5: ["Specify the kitchen dashboard as a prototype, not a releasable system. It should display inventory and expiry dates and mark missing dates as unknown. Separate the proposed expiry prediction from confirmed inventory data. Before approval, agree on how to identify ingredients, update an expiry entry, and display low-confidence predictions. Test missing dates, conflicting updates and multiple food categories before setting a release threshold.", "The specification makes uncertainty visible and keeps proposed predictions distinct from recorded inventory. I recommend validating state updates and missing-data behaviour before showing predictions to users.", "If different food categories produced unreliable predictions, I would keep those predictions out of the dashboard until we have category-specific validation."],
};

export async function completeExperience({ owner, page, otherPage, call, request, login, sample, status, attempt, draft, captures, number }) {
  const prefix = `attempts/${attempt.id}`;
  const run = (suffix, data) => call(page, `${prefix}/${suffix}`, data ?? null);
  assert.equal((await call(page, `${prefix}/report`)).status, 409);
  assert.equal((await run("review/submit")).status, 409);
  const privateCheck = await request(
    `/rest/v1/challenge_keys?select=answer_key&challenge_id=eq.${status.id}&user_id=eq.${owner.id}`,
  );
  assert(privateCheck.ok);
  const [{ answer_key: answer }] = await privateCheck.json();
  const planted = new Map(answer.errors.map(item => [item.statement_id, item]));
  const firstError = answer.errors[0].statement_id;
  const falseAlarm = draft.statements.find(item => !planted.has(item.id)).id;
  let firstDecision;
  for (const item of draft.statements) {
    const key = planted.get(item.id);
    const action = item.id === firstError ? "modify" : item.id === falseAlarm ? "reject" : "accept";
    const decision = {
      statement_id: item.id, action,
      reasoning: item.id === firstError ? key.explanation : "I made this synthetic decision without further evidence.",
      confidence: 60,
      correction: item.id === firstError ? key.expected_correction : null,
    };
    if (!firstDecision) firstDecision = decision;
    assert.equal((await run("review", decision)).status, 200);
  }
  await page.goto(`/dashboard/workflow?attempt=${attempt.id}`);
  await page.getByRole("heading", { name: "Review the AI colleague’s draft" }).waitFor();
  if (captures) await page.locator(".document-panel").screenshot({ path: join(captures, "live-" + number + "-review.png") });
  await page.reload();
  await page.getByText(`${draft.statements.length} of ${draft.statements.length} decisions saved.`).waitFor();
  if (otherPage) assert.equal((await call(otherPage, `${prefix}/experience`)).status, 404);
  if (otherPage) assert.equal((await call(otherPage, `${prefix}/review`, firstDecision)).status, 404);
  await page.getByRole("button", { name: "Submit and lock review" }).click();
  await page.getByRole("button", { name: "Confirm and lock review" }).click();
  await page.getByRole("heading", { name: "Supervisor coaching" }).waitFor();
  if (otherPage) assert.equal((await call(otherPage, prefix + "/review-coaching")).status, 404);
  const coaching = await call(page, prefix + "/review-coaching");
  assert.equal(coaching.status, 200);
  assert.deepEqual(Object.keys(coaching.data).sort(), ["items", "metrics"]);
  if (captures) {
    await writeFile(join(captures, "live-" + number + "-coaching.json"), JSON.stringify(coaching.data, null, 2));
    await page.locator(".document-panel").screenshot({ path: join(captures, "live-" + number + "-coaching.png") });
  }
  await page.getByRole("button", { name: "Apply this feedback" }).click();
  await page.getByRole("heading", { name: "Write your workplace deliverable" }).waitFor();
  assert.equal((await run("review", firstDecision)).status, 409);
  assert.equal((await run("handover/submit", { content: "Premature handover" })).status, 409);
  const [finalWork, pitch, response] = practiceWork[number];
  const workSections = page.getByRole("group", { name: "Work sample sections" }).getByRole("button");
  const sectionCount = await workSections.count();
  const parts = finalWork.match(/[^.!?]+[.!?]?/g) ?? [finalWork];
  const answerFor = (index) => (parts[index] ?? parts[0]).trim();
  for (let index = 0; index < sectionCount; index++) {
    await workSections.nth(index).click();
    await page.getByLabel("Your deliverable").fill(answerFor(index));
  }
  if (captures) await page.locator(".document-panel").screenshot({ path: join(captures, "live-" + number + "-deliverable.png") });
  await page.getByRole("button", { name: "Save draft" }).click();
  await page.getByRole("status").filter({ hasText: "Deliverable saved." }).waitFor();
  await page.reload();
  assert.equal(await page.getByLabel("Your deliverable").inputValue(), answerFor(0));
  await page.getByRole("button", { name: "Submit final version" }).click();
  await page.getByRole("heading", { name: "Professional handover" }).waitFor();
  await page.getByText("Rehearse aloud", { exact: true }).click();
  await page.getByRole("button", { name: "Record rehearsal" }).click();
  await page.getByRole("status").filter({ hasText: "Recording" }).waitFor();
  await page.waitForTimeout(700);
  await page.getByRole("button", { name: "Stop recording" }).click();
  const clip = page.locator("audio");
  await clip.waitFor();
  await clip.evaluate(async element => { await element.play(); });
  await page.waitForFunction(() => document.querySelector("audio")?.currentTime > 0);
  console.log("Browser MediaRecorder captured and played a synthetic microphone stream.");
  await page.getByLabel("Your written handover").fill(pitch);
  await page.getByRole("button", { name: "Present to supervisor" }).click();
  await page.getByLabel("Your follow-up response").fill(response);
  if (captures) await page.locator(".document-panel").screenshot({ path: join(captures, "live-" + number + "-handover.png") });
  await page.getByRole("button", { name: "Submit final version" }).click();
  const generate = page.getByRole("button", { name: "Generate feedback or check status" });
  await generate.waitFor();
  const assess = async () => {
    const saving = page.waitForResponse(response => response.url().endsWith("/assessment"), { timeout: 180000 });
    await generate.click();
    return saving;
  };
  let assessed = await assess();
  if ([503, 504].includes(assessed.status())) {
    console.log("Assessment temporarily unavailable. Retrying the saved handover once.");
    assessed = await assess();
  }
  const assessedBody = await assessed.json();
  assert.equal(assessed.status(), 200, `Assessment failed: ${assessedBody.error?.code}`);
  await page.getByRole("heading", { name: "Workplace experience report" }).waitFor();
  if (captures) {
    await page.locator(".report").screenshot({ path: join(captures, `live-${number}-desktop-report.png`) });
    await page.setViewportSize({ width: 390, height: 844 });
    assert((await page.evaluate(() => document.documentElement.scrollWidth)) <= 390);
    await page.locator(".report").screenshot({ path: join(captures, `live-${number}-mobile-report.png`) });
    await page.setViewportSize({ width: 1280, height: 720 });
  }
  const report = await call(page, `${prefix}/report`);
  assert.equal(report.status, 200);
  if (captures) await writeFile(join(captures, "live-" + number + "-report.json"), JSON.stringify(report.data, null, 2));
  assert(report.data.experience.handover.includes(response));
  const count = report.data.metrics;
  const ungrounded = report.data.feedback.statements.filter(item => item.statement_id !== firstError);
  assert(!ungrounded.some(item => item.explanation_quality === "supported"), "Evidence-free explanation received supported credit");
  assert.deepEqual([count.mistakes, count.detected, count.missed, count.false_alarms],
    [planted.size, 1, planted.size - 1, 1]);
  assert.equal(count.correct_accepted, draft.statements.length - planted.size - 1);
  assert.equal(count.mean_confidence, 60);
  if (otherPage) assert.equal((await call(otherPage, `${prefix}/report`)).status, 404);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download readable report" }).click();
  assert.equal((await download).suggestedFilename(), "shift-workplace-experience.txt");
  const trace = await request(`/rest/v1/assessments?select=private_trace&attempt_id=eq.${attempt.id}&user_id=eq.${owner.id}`);
  const [{ private_trace: calls }] = await trace.json();
  console.log(JSON.stringify({ discipline: sample.discipline, detected: count.detected,
    missed: count.missed, false_alarms: count.false_alarms, assessment_calls: calls.map(
      ({ model, latency_ms, input_tokens, output_tokens }) => ({ model, latency_ms, input_tokens, output_tokens }),
    ) }));
  await page.goto("/dashboard/profile");
  await page.getByLabel("Name", { exact: true }).fill("Synthetic student");
  await page.getByLabel("Education level").fill("University");
  const continueProfile = page.getByRole("button", { name: "Continue", exact: true });
  if (await continueProfile.isVisible()) await continueProfile.click();
  await page.getByLabel("Academic discipline").fill(sample.discipline);
  await page.getByLabel("Career interests").fill("Research and analysis");
  await page.getByRole("button", { name: "Save profile" }).click();
  await page.getByRole("status").filter({ hasText: "Profile saved" }).waitFor();
  await page.getByText("Profile", { exact: true }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL("**/account");
  const returned = await login(owner);
  await returned.goto("/dashboard");
  await returned.getByRole("heading", { name: "Welcome, Synthetic student" }).waitFor();
  await returned.getByRole("link", { name: /Open report/ }).and(
    returned.locator(`a[href="/dashboard/workflow?attempt=${attempt.id}"]`)
  ).click();
  await returned.getByRole("heading", { name: "Workplace experience report" }).waitFor();
  console.log("Completed report and profile survived sign-out and a fresh browser session.");
}
