import assert from "node:assert/strict";

export async function completeExperience({ owner, page, otherPage, call, request, login, sample, status, attempt, draft }) {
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
  await page.getByRole("link", { name: "Continue to review" }).click();
  await page.getByRole("heading", { name: "Review the AI colleague’s draft" }).waitFor();
  await page.reload();
  await page.getByText(`${draft.statements.length} of ${draft.statements.length} decisions saved.`).waitFor();
  assert.equal((await call(otherPage, `${prefix}/experience`)).status, 404);
  assert.equal((await call(otherPage, `${prefix}/review`, firstDecision)).status, 404);
  await page.getByRole("button", { name: "Submit and lock review" }).click();
  await page.getByRole("button", { name: "Confirm and lock review" }).click();
  await page.getByRole("heading", { name: "Write your workplace deliverable" }).waitFor();
  assert.equal((await run("review", firstDecision)).status, 409);
  assert.equal((await run("handover/submit", { content: "Premature handover" })).status, 409);
  const finalWork = answer.grounded_draft.map(item => item.text).join("\n");
  await page.getByLabel("Your deliverable").fill(finalWork);
  await page.getByRole("button", { name: "Save draft" }).click();
  await page.getByRole("status").filter({ hasText: "Deliverable saved." }).waitFor();
  await page.reload();
  assert.equal(await page.getByLabel("Your deliverable").inputValue(), finalWork);
  await page.getByRole("button", { name: "Submit final version" }).click();
  await page.getByRole("heading", { name: "Professional handover" }).waitFor();
  await page.getByLabel("Your written handover").fill(
    `Here are my findings and evidence. ${finalWork} I recommend checking the stated limits before any wider application.`,
  );
  await page.getByRole("button", { name: "Submit final version" }).click();
  const generate = page.getByRole("button", { name: "Generate feedback or check status" });
  await generate.waitFor();
  const saving = page.waitForResponse(response => response.url().endsWith("/assessment"), { timeout: 180000 });
  await generate.click();
  const assessed = await saving;
  const assessedBody = await assessed.json();
  assert.equal(assessed.status(), 200, `Assessment failed: ${assessedBody.error?.code}`);
  await page.getByRole("heading", { name: "Workplace experience report" }).waitFor();
  const report = await call(page, `${prefix}/report`);
  assert.equal(report.status, 200);
  const count = report.data.metrics;
  assert.deepEqual([count.mistakes, count.detected, count.missed, count.false_alarms],
    [planted.size, 1, planted.size - 1, 1]);
  assert.equal(count.correct_accepted, draft.statements.length - planted.size - 1);
  assert.equal(count.mean_confidence, 60);
  assert.equal((await call(otherPage, `${prefix}/report`)).status, 404);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download readable report" }).click();
  assert.equal((await download).suggestedFilename(), "shift-workplace-experience.txt");
  const trace = await request(`/rest/v1/assessments?select=private_trace&attempt_id=eq.${attempt.id}&user_id=eq.${owner.id}`);
  const [{ private_trace: calls }] = await trace.json();
  console.log(JSON.stringify({ discipline: sample.discipline, detected: count.detected,
    missed: count.missed, false_alarms: count.false_alarms, assessment_calls: calls.map(
      ({ model, latency_ms, input_tokens, output_tokens }) => ({ model, latency_ms, input_tokens, output_tokens }),
    ) }));
  await page.goto("/dashboard");
  await page.getByLabel("Name", { exact: true }).fill("Synthetic student");
  await page.getByLabel("Education level").fill("University");
  const continueProfile = page.getByRole("button", { name: "Continue", exact: true });
  if (await continueProfile.isVisible()) await continueProfile.click();
  await page.getByLabel("Academic discipline").fill(sample.discipline);
  await page.getByLabel("Career interests").fill("Research and analysis");
  await page.getByRole("button", { name: "Save profile" }).click();
  await page.getByRole("status").filter({ hasText: "Profile saved" }).waitFor();
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL("**/account");
  const returned = await login(owner);
  await returned.goto("/dashboard");
  await returned.getByRole("heading", { name: "Welcome, Synthetic student" }).waitFor();
  await returned.getByRole("link", { name: /Open report/ }).click();
  await returned.getByRole("heading", { name: "Workplace experience report" }).waitFor();
  console.log("Completed report and profile survived sign-out and a fresh browser session.");
}
