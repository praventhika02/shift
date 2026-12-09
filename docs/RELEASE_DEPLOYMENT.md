# SHIFT public pilot deployment

This runbook prepares a small public pilot. Complete managed acceptance and obtain
deployment approval before exposing the service. Use synthetic or de-identified
inputs for a hackathon demonstration.

## Hosting

| Layer | Candidate | Requirements |
| --- | --- | --- |
| Next.js | Vercel Hobby when this deployment qualifies as personal and non-commercial | Node.js supported by Next.js 16, App Router server, HTTPS, server actions and same-origin API proxy. Configure the repository as an npm workspace. |
| FastAPI | Render Free web service for a demonstration | Python 3.11, HTTPS, bind to the platform PORT, and use /health for process checks. Keep uploaded files in Supabase Storage. |
| Authentication, PostgreSQL and object storage | Existing managed Supabase project | Applied migrations, RLS, private buckets and server-only privileged key. |
| AI | Existing Gemini free-tier project | Verify the generation, verifier and optional transcription and fallback models using readiness and a structured-output smoke test. Leave billing and paid fallback disabled. |

Render Free idles after 15 minutes without traffic and can take about one minute
to wake. Open the API health page and confirm readiness before a timed demo.
Vercel Functions limits request and response bodies to 4.5 MB. Set the pilot upload
limit below that ceiling, or host Next.js on an existing Node.js server with
a compatible request limit to retain the full 10 MiB application cap.
Use an HTTPS reverse proxy with request and response budgets sufficient for file
transfers and bounded AI calls. Free-tier infrastructure has no uptime guarantee.

- [Vercel Hobby eligibility](https://vercel.com/docs/plans/hobby)
- [Vercel Functions limits](https://vercel.com/docs/functions/limitations)
- [Render Free web services](https://render.com/docs/free)
- [Supabase plans](https://supabase.com/pricing)
- [Gemini rate limits](https://ai.google.dev/gemini-api/docs/rate-limits)

## Environment

Set these frontend variables at build time and runtime. Rebuild after changing them.

| Variable | Value |
| --- | --- |
| NEXT_PUBLIC_API_BASE_URL | HTTPS FastAPI origin |
| NEXT_PUBLIC_SUPABASE_URL | HTTPS Supabase project URL |
| NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY | Publishable Supabase key |

Set these only on the API host.

| Variable | Value |
| --- | --- |
| SHIFT_ENVIRONMENT | production |
| SHIFT_LOG_LEVEL | INFO |
| SHIFT_ALLOWED_ORIGINS | JSON array of exact HTTPS frontend origins |
| SHIFT_SUPABASE_URL | The same managed Supabase project |
| SHIFT_SUPABASE_PUBLISHABLE_KEY | Publishable key of that project |
| SHIFT_SUPABASE_SECRET_KEY | Privileged key in the host secret store |
| SHIFT_AI_PROVIDER | gemini |
| SHIFT_GEMINI_API_KEY | Existing Gemini project key in the host secret store |
| SHIFT_GEMINI_MODEL, SHIFT_GEMINI_VERIFIER_MODEL | Approved available models |
| SHIFT_GEMINI_TRANSCRIPTION_MODEL, SHIFT_GEMINI_FALLBACK_MODEL | Optional approved free-tier models |
| SHIFT_MAX_UPLOAD_BYTES | 4194304 when using Vercel Functions, up to 10485760 with a compatible proxy |
| SHIFT_AI_TIMEOUT_SECONDS, SHIFT_AI_RETRIES | Defaults 45 seconds and one provider retry |

Leave OpenAI credentials unset. Keep backend secrets out of NEXT_PUBLIC variables
and set them using the host's secret settings. Set Supabase Auth Site URL to the
frontend HTTPS origin and allow the exact /auth/confirm callback. Keep the local
callback in development only. Verify the configured email template reaches that
route and confirm sign-up and sign-out before opening registration.
The Confirm signup email template should link to
{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&amp;type=email.
The callback expects type=email and verifies the token hash before starting a session.
[Supabase redirect configuration](https://supabase.com/docs/guides/auth/redirect-urls)

Pitch Studio encodes signed-in recordings as mono 16 kHz, 16-bit PCM WAV.
At 120 seconds the file is approximately 3,840,044 bytes, below the 4 MiB API
pilot limit. The workspace proxy forwards raw audio without base64 or multipart
overhead. The transcription endpoint accepts 1 to 125 seconds. Files encoded
outside Pitch Studio may exceed the cap at the same duration. Verify a
full-length recording and a near-limit accepted file on the deployed proxy. Provider quotas depend on model
and project. Inspect requests per minute, tokens per minute and daily limits in
AI Studio. A daily quota error stops the call. Short retry hints and transient
service errors use bounded retry behavior. Add host-level abuse limits before
open registration and monitor spend, storage, quota and 429/503/504 rates.

## Build, release and rollback

On Vercel, use apps/web as Root Directory, select the Next.js framework preset,
and allow source files outside the root directory so the workspace lockfile is
available. Use npm ci for installation and npm run build for the build command.
For a local production build, run npm ci, then npm run build -w @shift/web from the
monorepo root. For self-hosting start with npm run start -w @shift/web.
For FastAPI, use apps/api as the service root, install with
python -m pip install -r requirements.txt and start with
uvicorn app.main:create_app --factory --host 0.0.0.0 --port "$PORT" --no-access-log.

Verify the schema versions and both health endpoints before routing traffic.
Deploy the API first, then the frontend. Test Auth, uploads, both peer matching
options, PDF export and revocation using approved test identities. Keep the prior
frontend and API artifacts and their environment configuration. If smoke tests
fail, restore both previous application artifacts, verify health and sign-in, and
restrict public access until resolved. Leave additive migrations in place
during an application rollback. Review any database reversal separately.
