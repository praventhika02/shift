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
| POST /matches | Match a saved posting and coursework pair. |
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
| GET /experience-cursor and POST /experience-cursor | Read and save the current intake references. |
| GET /attempts/{id}/experience | Read owned student work and stage, including saved drafts and decisions. |
| POST /attempts/{id}/review | Save one validated decision. |
| POST /attempts/{id}/review/submit | Require all decisions and lock the review. |
| POST /attempts/{id}/deliverable/{save or submit} | Save a draft or lock the final deliverable. |
| POST /attempts/{id}/handover/{save or submit} | Save a draft or lock the written submission. |
| POST /attempts/{id}/assessment | Claim or check a Gemini assessment. Completion is transactional. |
| GET /attempts/{id}/report | Read an owned completed report. |

The report republishes student work and evidence-linked feedback. The answer key and provider trace remain private.
