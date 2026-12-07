# API contracts

| Method and path | Contract |
| --- | --- |
| GET /health | HTTP 200 with process status and service name. |
| GET /api/v1/health | Versioned equivalent of process health. |
| GET /api/v1/readiness | HTTP 200 when Supabase Auth settings and primary OpenAI model metadata are verified. Otherwise HTTP 503 with per-dependency states of verified, unconfigured or unavailable. This probes Auth and model metadata only. |
| GET /api/v1/me | HTTP 200 with the verified user UUID and email. A missing or invalid bearer token yields HTTP 401. Unconfigured or unavailable verification yields HTTP 503. |

FastAPI serves interactive documentation at `/docs` and OpenAPI JSON at `/openapi.json`. Application errors use `{"error":{"code":"…","message":"…","request_id":"…"}}`. A response header also carries the request ID.

Domain types live under `apps/api/app/schemas/`. The public challenge summary has no draft fields. A separate draft type contains only statement IDs and visible text. The internal key schema contains the explanation, correction and source evidence. The HTTP API has no key or workflow endpoint in Phase 1.
