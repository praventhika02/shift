# Architecture

The npm workspace contains the Next.js App Router web application. A Python 3.11 virtual environment hosts the FastAPI application. Browser status queries call the FastAPI endpoint directly. Next.js server components and actions use a cookie-backed Supabase client with the student’s identity for profile and dashboard queries. FastAPI verifies bearer tokens against Supabase Auth.

Supabase PostgreSQL is the source of truth for ownership and workflow data. The three versioned migrations define client read restrictions and lifecycle transition guards. The workflow API uses owner-filtered REST queries and transactional PostgreSQL RPCs for generation claims, publication, attempt creation, reasoning, draft access, review locks, and assessment claims. Phase 3 saves review decisions, deliverable drafts, and handovers in the existing tables. A service-role-only transition RPC serialises stage changes and fences assessment completion. A saved cursor supports resuming challenge setup across sessions. The Next.js workspace forwards allowlisted requests with a server-held user token. FastAPI independently validates that token. The generation service makes bounded schema-constrained requests and writes structured private verification records. Storage is a private bucket with access scoped by owner prefix. The assessment service derives judgment counts from the private verified key and uses Gemini 3.5 Flash-Lite for separate evidence-linked coaching. The report reads the completed owned attempt, student work and validated assessment. Its API omits the answer key and private trace.

Next.js disables incoming-request, Server Function invocation, and browser-to-terminal logging. FastAPI disables raw Uvicorn access logs and records route templates, request IDs, status and timing. Authentication handlers return generic failure messages.

The target deployment is the Next.js workspace on Vercel, FastAPI on Render or equivalent, and managed Supabase. GitHub Actions runs the credential-free checks. Configure HTTPS allowed origins and service environments when deployment is approved.


The learning loop presents supervisor coaching immediately after review submission. The read
endpoint joins the locked owner review to the verified draft and key in FastAPI and publishes
only decision outcomes, citation excerpts and category-specific professional checks. No new
AI call runs at this stage. The student's deliverable remains their own authored work.
After handover, the separate Gemini assessment evaluates explanations and corrections.
Supported explanation labels require an excerpt from the student's submitted reasoning and
a minimum source-specific overlap. Paraphrases the check cannot corroborate may be marked
uncertain. This check is a guard against unsupported credit and does not replace the model's
evaluation of the argument.
