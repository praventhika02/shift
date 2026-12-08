# Phase 3 student experience

## Database setup

Apply `20261208000100_student_experience.sql` after the foundation and AI engine migrations. The new migration adds submission timestamps and an assessment lease to attempts, private assessment telemetry, a secured workspace cursor and a service-role-only transition RPC. It keeps existing learner records and the private key table. Run the full migration once in the approved project's SQL Editor. With a configured Supabase CLI, inspect `supabase db push --dry-run` then apply the pending migration with `supabase db push`. Start the app after migration.

## Student workflow

1. Start a workplace experience, analyse a posting and add coursework. Continue saved setup from a fresh sign-in if necessary.
2. Select a matched task, read the workplace brief and submit independent reasoning. Continue to review from the current workspace or from the dashboard history.
3. Save one decision at a time and resume as needed. A submitted review is immutable. The student sees no answer-key metadata during the review.
4. Save and submit a final deliverable. Use the task-specific format and brief requirements. Save and submit the written handover using the audience, findings, evidence, limitations and next actions.
5. Generate feedback. Refresh or check status if a request is interrupted. The report remains available through dashboard history after sign-out and subsequent sign-in. Use the download button for a readable text copy.

## Scoring and evidence

An accept decision leaves a statement unflagged. Modify and reject flag it. The verified key determines objective detection, missed mistakes, false alarms and correct acceptances. Rates with zero denominators are unavailable. Confidence and agreement apply only to this simulated exercise. Gemini evaluates explanations and corrections separately, accepts supported alternatives, and provides evidence-linked coaching for the student’s review, deliverable and written handover. Private keys and telemetry do not appear in the report.

## Verification

From `apps/api` with the existing virtual environment, run:

```powershell
$env:PYTHONPATH='.'
..\..\.venv\Scripts\python.exe tests/evaluate_student_feedback.py
```

This runs live Gemini feedback on synthetic engineering and marketing attempts without creating database records. It compares actual counts and explanation and correction labels to fixed expected values. Run the existing lint, pytest, build and browser commands from the README for credential-free regression tests.

For the authenticated integration, start the test FastAPI server on port 18001 and build the web application with `NEXT_PUBLIC_API_BASE_URL=http://localhost:18001`. Start that build on port 13001. After applying the migration and obtaining permission to write synthetic test records, run from the repository root:

```powershell
$env:SHIFT_APPROVED_LIVE_TEST='yes'
$env:SHIFT_LIVE_PHASE3='yes'
$env:SHIFT_LIVE_SAMPLE='3'
node apps/web/e2e/live-authenticated.mjs
```

Repeat with sample `2` for marketing. The test creates temporary synthetic accounts and removes their data. It does not print login credentials or private keys. See the [AI engine guide](AI_ENGINE.md) for the optional unavailable-model API check.

Written handover is the implemented baseline. Spoken recording, transcription and speech measurements are deferred.

## Checkpoint regression results

The Phase 1–3 checkpoint passed 69 pytest, 9 Vitest and 4 Playwright regression tests. Ruff, ESLint, TypeScript, dependency checks and the production build also passed. The PostgreSQL fixture tests exercised all three migrations and checked attempt transitions, report isolation and private telemetry grants. Pytest emitted the existing Starlette test-client deprecation warning.

Authentication review covered the sign-in Server Function and email confirmation route. The development configuration disables incoming request and Server Function invocation logging, and the API logs route templates rather than raw request URLs. An isolated Next.js development browser probe submitted a synthetic failed login and opened a callback URL. The captured application logs contained none of the synthetic email, password or callback token.

## Live coaching check

Both controlled cases expected one detection, one miss, one false alarm and two correct acceptances. Both returned those counts. The engineering explanation was supported. The marketing explanation was unsupported even though the student identified the mistake. Gemini marked both alternative corrections accurate.

| Synthetic discipline | Calls | Input tokens | Output tokens | Provider latency |
| --- | ---: | ---: | ---: | ---: |
| Engineering | 1 | 1,378 | 1,197 | 4.40 s |
| Marketing | 1 | 1,400 | 1,294 | 9.76 s |

## Signed-in validation against the migrated project

Read-only Supabase probes returned HTTP 200 for the attempt submission and lease columns, the workspace cursor table, and the private assessment trace column. Both signed-in Chromium workflows then passed using the configured Gemini 3.5 Flash-Lite project.

| Synthetic workflow | Mistakes present / detected / missed | False alarms | Gemini attempts | Reported input / output tokens | Provider time |
| --- | ---: | ---: | ---: | ---: | ---: |
| Business and marketing | 2 / 1 / 1 | 1 | 8 | 4,982 / 4,340 | 47.85 s |
| Engineering | 2 / 1 / 1 | 1 | 8 | 5,291 / 4,596 | 52.12 s |

Attempts include transient HTTP 503 responses that the provider retried. Token counts use usage reported by Gemini. Provider time sums recorded calls and excludes browser, database and retry wait time. The earlier validation runs exposed an overlong coursework response and an incomplete assessment. Intake now requests concise single-excerpt facts. Assessment retains the strict schema and evidence checks and allows one repair for invalid output.

Both cases verified the independent reasoning gate, review saves after refresh, review locking, deliverable draft persistence, written handover, report download, and reopening the report and profile in a fresh signed-in session. Early and cross-user requests were denied. The private key remained inaccessible to the student proxy and user-token PostgREST. Cleanup checked the temporary Auth users, their storage prefixes and their owned workflow rows. No additional database migration, billing change, policy change or application deployment was needed.
