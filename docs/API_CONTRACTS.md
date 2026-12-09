# API contracts

| Method and path | Contract |
| --- | --- |
| GET /health | HTTP 200 with process status and service name. |
| GET /api/v1/health | Versioned equivalent of process health. |
| GET /api/v1/readiness | HTTP 200 when Supabase Auth settings and generation and verifier model metadata for the selected provider (`ai_model`) are verified. Otherwise HTTP 503 with per-dependency states of verified, unconfigured or unavailable. This probes Auth and model metadata only. |
| GET /api/v1/me | HTTP 200 with the verified user UUID and email. A missing or invalid bearer token yields HTTP 401. Unconfigured or unavailable verification yields HTTP 503. |

FastAPI serves interactive documentation at `/docs` and OpenAPI JSON at `/openapi.json`. Application errors use `{"error":{"code":"…","message":"…","request_id":"…"}}`. A response header also carries the request ID.

Domain types live under `apps/api/app/schemas/`. The public challenge summary has no draft fields. A separate draft type contains only statement IDs and visible text. The internal key schema contains the explanation, correction and source evidence. The workflow API has no answer-key endpoint.

| Method and path under /api/v1 | Contract |
| --- | --- |
| POST /job-analyses • GET /job-analyses/{id} | Create or read an owner-scoped analysis. URLs are metadata. |
| POST /coursework/upload • POST /coursework/text • GET /coursework/{id} | Process raw bytes with a media type and title query, or JSON with pasted text. Read extracted sources and context. |
| GET /matches | Return the owned cached match for `job_id` and `coursework_id`, or null. This read does not call AI. |
| POST /matches | Match a saved posting and coursework pair. `refresh=true` can update legacy matches before a challenge is created. |
| POST /challenges | Generate from a saved match. Send a UUID idempotency key. Reuse the key to recover status and send retry=true to reclaim a failed generation with attempts remaining. |
| GET /challenges/{id}/status • GET /challenges/{id}/brief | Read status or verified brief. A terminal provider or quality failure is a typed failed state. |
| POST /challenges/{id}/attempts | Start or recover the owner's attempt. |
| POST /attempts/{id}/reasoning | Submit four reasoning fields and confidence. Identical repeat submissions are safe. |
| GET /attempts/{id}/draft | Read visible statements. Before reasoning it returns HTTP 409. Unowned records return HTTP 404. |

All workflow endpoints require a verified Supabase bearer token. See OpenAPI for request and response shapes.

## Student experience

Authenticated Phase 3 routes under `/api/v1`

| Method and path | Result |
| --- | --- |
| GET /experience-cursor and POST /experience-cursor | Read and save the current intake references and optional self-reported contribution. Reads also resolve an existing generation status and attempt ID for the saved selection. |
| GET /attempts/{id}/experience | Read owned student work and stage, including saved drafts and decisions. |
| POST /attempts/{id}/review | Save one validated decision. |
| POST /attempts/{id}/review/submit | Require all decisions and lock the review. |
| POST /attempts/{id}/deliverable/{save or submit} | Save a draft or lock the final deliverable. |
| POST /attempts/{id}/handover/{save or submit} | Save a draft or lock the written submission. |
| POST /attempts/{id}/assessment | Claim or check a Gemini assessment. Completion is transactional. |
| GET /attempts/{id}/report | Read an owned completed report. |

The report republishes student work and evidence-linked feedback. The answer key and provider trace remain private.


Validation responses may include an `error.fields` map of public field names to corrective guidance. Error responses never echo submitted values. A repeated job-analysis submission with the same normalized inputs and profile context returns the previously stored owner-scoped analysis.


### Supervisor coaching before the deliverable

Authenticated GET /api/v1/attempts/{attempt_id}/review-coaching returns measured decisions,
source citations and suggested checks for an owned, locked review. It returns 409 before
submission and 404 for another student's attempt. It derives feedback from the verified exercise
and locked decisions without a new provider call or a database migration. The response omits
private key records, expected corrections and provider traces. Final model-assisted evaluation
still requires a submitted handover. An explanation may be labelled uncertain when its link
to the evidence cannot be confirmed.


### Written Pitch Coach

The owned experience adds an optional handover_followup question derived from the student's
saved, submitted deliverable. The web editor saves the written pitch and its separate
follow-up response together through the existing handover contract. Legacy written summaries
remain readable. Final formative feedback supports optional applied_coaching and
professional_understanding fields. Earlier reports retain their existing feedback shape.
