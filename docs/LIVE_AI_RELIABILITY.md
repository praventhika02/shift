# Phase 2 live reliability verification

## Confirmed causes

The earlier traces showed a grounding timeout and a completed generation that proposed zero mistakes. The generic provider error did not preserve an upstream status. The instrumented trials confirmed Google HTTP 503 responses and a 35-second verification timeout on Gemini 3.1 Flash-Lite. Other retries rejected non-verbatim quotations, too many proposed alterations for the remaining clean draft, and arithmetic proposals with missing calculations. A marketing coursework response finished with STOP and failed Pydantic with `string_too_long`. Its bounded repeat succeeded. The successful cases did not require a quota override or provider change. There was no observed quota or truncation failure in the listed successful runs.

The authenticated browser test also exposed a separate Supabase issue. The deployed profile table returned HTTP 403 with PostgreSQL code 42501 to the service-role profile query. The API now reads that optional profile through the verified student token and the existing RLS rule. The deployed database policies stayed intact.

Grounding and alteration proposals now share one request, followed by a separate verifier request. Both default to Gemini 3.5 Flash-Lite. The server reconstructs exact source text from selected excerpt IDs, preserves source and statement identifiers, discards ineligible candidate mutations, and rejects incomplete verifier coverage or any unsupported statement left in the draft. The existing bounded regeneration and atomic publication still apply.

## Live Gemini results

These are the successful synthetic runs. The local evaluation used real Gemini requests and production evidence and challenge services with a temporary evaluation store. Each match was rated strong by the model and validated against source references. Token totals reflect usage returned by Google. Failed transport calls count as requests and may have no usage report. Stage durations include provider attempts for that stage.

| Discipline | Job analysis and workplace task | Proposed / verified | Discarded proposals | Generation / verification | Requests | Input / output tokens | Total |
| --- | --- | ---: | --- | ---: | ---: | ---: | ---: |
| Applied AI and data analytics | Junior Analytics Intern. Brief the analytics lead on classifier accuracy, billing subgroup performance and dataset constraints. | 2 / 1 | One missing its calculation | 6.40 s / 7.83 s | 6 | 3,037 / 3,632 | 41.67 s |
| Business and marketing | Marketing Intern. Summarise the 60 classroom survey responses and limitations for the marketing lead. | 2 / 1 | One unsupported unit conversion | 6.54 s / 8.02 s | 6 | 3,224 / 4,056 | 42.79 s |
| Engineering | Junior Design Assistant. Write a design review note covering prototype comparisons, test scope, and evidence gaps. | 2 / 2 | None | 9.52 s / 4.76 s | 6 | 3,017 / 3,303 | 31.79 s |
| Life sciences | Research Intern. Summarise study design and sampling limits from archived teaching records. | 2 / 1 | One missing its calculation | 5.75 s / 6.32 s | 6 | 2,866 / 2,801 | 26.32 s |

All four successful runs checked that final private-key quotations exist verbatim in the selected source material. The separate verifier confirmed the alterations and corrections and audited all unchanged statements. This is automated verification of synthetic examples. The results do not establish a human-reviewed accuracy rate or eliminate intermittent provider failures.

## Live signed-in integration

The engineering case completed in Chromium through Next.js, the authenticated FastAPI routes, Gemini and the configured Supabase project. The test verified the stored owner, refreshed and resumed the challenge, denied four cross-account record requests, hid the private key from the browser proxy and user-token PostgREST, and rejected draft access before reasoning. It then submitted independent reasoning and opened the visible draft. The interface surfaced a real source validation error. A second isolated API with an intentionally unavailable model saved a failed generation and denied brief and attempt creation. Cleanup verified removal of both temporary accounts and their test storage and challenge records. Existing accounts, migrations, RLS, and billing were preserved.

Reproduce the steps with the commands and opt-in live test in [AI engine guide](AI_ENGINE.md).
