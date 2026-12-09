# SHIFT

**Work is changing. Be ready for the shift.**

SHIFT helps Singapore students and fresh graduates turn academic learning into practical workplace experiences. The Phase 1–3 checkpoint includes the account and profile foundation, evidence-grounded Gemini challenge generation, and the full student journey through reviewed work, written handover, and a downloadable report.

## Peer-learning workspace

SHIFT connects students around their academic projects. They exchange genuine feedback,
use it to generate a practical task, author a deliverable, rehearse a pitch and export a
Professional Growth Report. The older solo AI workflow is retained in the historical
archive. See [peer learning setup and validation](docs/PEER_LEARNING.md) for the
additive migrations and the managed browser run.

## Run locally on Windows PowerShell

Use Node 24 LTS (the workspace also ran on Node 26), npm and Python 3.11 with the Windows `py` launcher. From the repository root:

```powershell
npm.cmd ci
py -3.11 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r apps/api/requirements.txt
if (!(Test-Path apps/web/.env.local)) { Copy-Item apps/web/.env.example apps/web/.env.local }
if (!(Test-Path apps/api/.env)) { Copy-Item apps/api/.env.example apps/api/.env }
```

In an API terminal, starting from the repository root:

```powershell
Set-Location apps/api
..\..\.venv\Scripts\python.exe -m uvicorn app.main:create_app --factory --port 8000 --no-access-log
```

In another terminal at the repository root:

```powershell
npm.cmd run dev -- --port 3000
```

Open `http://localhost:3000` for the student experience, `http://localhost:3000/status` for the live process check and `http://localhost:8000/docs` for OpenAPI. The API starts with blank credentials. In that configuration the public health check works, the account page displays its configuration state, and readiness returns HTTP 503.

## Connect a Supabase project

The peer discovery migration is 20261209000400_peer_discovery.sql. Apply it once after the portfolio migration. New accounts remain outside identifiable discovery until they choose a display name, opt in and approve a project preview.

1. Choose a local or approved development Supabase instance. Set its project URL and publishable key in `apps/web/.env.local` and `apps/api/.env`. Use the same project in both files. Set the backend-only `SHIFT_SUPABASE_SECRET_KEY` to the Supabase secret or legacy service-role key to enable workflow persistence.
2. Apply the migration files in filename order to that instance using [the data model instructions](docs/DATA_MODEL.md).
3. Under **Authentication → URL Configuration**, set the Site URL to `http://localhost:3000` for local web testing. Enable email/password under **Authentication → Providers**. If email confirmation is enabled, edit **Authentication → Email Templates → Confirm signup** to use `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email` as the confirmation link.
4. Restart both processes. Open `/account`, register, confirm the email if enabled, sign in, save a student profile, reload the dashboard, and sign out. A separate account should see its own empty dashboard.
5. Set `SHIFT_AI_PROVIDER=gemini` and add the Free Tier project key as `SHIFT_GEMINI_API_KEY` in the API environment file. The readiness probe checks both configured model IDs. See [AI provider setup](docs/AI_PROVIDERS.md) for model defaults and the live synthetic smoke test. For backend bearer verification run `GET /api/v1/me` with a Supabase access token in the Authorization header, using a trusted local HTTP client.

For the archived solo experience, sign in and open `/dashboard/workflow`. Analyse a posting, process coursework, choose a supported match, generate the brief, and submit independent reasoning to open the draft. Lock the review, submit the deliverable and written handover, and open the resulting report from the dashboard. See [the AI engine guide](docs/AI_ENGINE.md) for the live evaluation runner.

[Phase 3 student journey and database setup](docs/STUDENT_EXPERIENCE.md)

## Checks

```powershell
npm.cmd run lint
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
npx.cmd playwright install chromium
npm.cmd run test:e2e
Push-Location apps/api
..\..\.venv\Scripts\python.exe -m ruff check .
..\..\.venv\Scripts\python.exe -m pytest
Pop-Location
```

Browser checks start the production web build and a local API on ports 3000 and 8000. Stop the development servers first, or set SHIFT_E2E_WEB_PORT and SHIFT_E2E_API_PORT and build with NEXT_PUBLIC_API_BASE_URL pointing to the test API port. For a credential-free run, build with the example web environment. The Python and browser checks use controlled test cases without paid AI requests. Managed Supabase sign-up, confirmation, storage and live AI access are integration checks that require project configuration.

To include the signed-in UI fixture in a credential-free browser run, set the following two PowerShell variables before the build and keep them set for Playwright. The fixture runs only on this loopback address and uses synthetic state. It makes no requests to managed Supabase or Gemini.

```powershell
$env:NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:15432"
$env:NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_local_fixture"
npm.cmd run build
npm.cmd run test:e2e
```

The Phase 1–3 checkpoint passed 69 pytest, 9 Vitest, and 4 Playwright regression tests. Live Gemini challenges verified in four disciplines in Phase 2. After the Phase 3 migration, the marketing and engineering signed-in workflows both passed, including refresh, fresh sign-in, isolation, and scoped test cleanup.

Phase 4.1 adds shared dimensional character art, a fictional product-launch review on the landing page, and a separate student profile page. The preview scores only the visitor’s local decisions and uses no AI quota. Signed-in work continues through the existing Supabase and FastAPI workflow. Written handover and text report downloads are supported. Spoken recording and transcription remain deferred. Gemini Free Tier can return transient errors or rate limits. Feedback is for a simulated exercise.

Phase 4.2 adds a guided authenticated workflow. Use **Continue saved setup** to return to analysed sources, cached assignments or a verified supervisor brief. Use **My Experiences** for active attempts and **My Reports** for completed work samples. Existing records and the Phase 3 migration are sufficient. The contribution note is optional and self-reported. It stays with the current setup.

To evaluate updated prompts with synthetic Marketing, Engineering and Fridge Wizard data, run from `apps/api` with the configured Gemini Free Tier:

```powershell
$env:PYTHONPATH='.'
..\..\.venv\Scripts\python.exe tests/evaluate_gemini_reliability.py --only 2 --only 3 --only 5
```

## Phase 4.3 local troubleshooting

The workflow requires the API and web application to run from compatible revisions. An older API process exposes only `POST /api/v1/matches`, so the guided setup’s cached-match GET receives HTTP 405. Older cursor schemas also forbid the `contribution` field, which can produce HTTP 422 after job analysis has already returned HTTP 201. Restart the API from the current checkout before using an older running web tab. Check `/openapi.json` for `GET /api/v1/matches` and `WorkspaceCursor.contribution`, then check `/api/v1/readiness` and reload the tab.

The guided setup can reopen saved sources against the older match route and omits empty contributions. The current API reports validation errors by field without returning submitted values. Retrying the same job posting, optional metadata and profile context reuses the stored analysis. No new migration is needed.

## Documentation

[Product](docs/PRODUCT_SPEC.md) · [Architecture](docs/ARCHITECTURE.md) · [Data model](docs/DATA_MODEL.md) · [API](docs/API_CONTRACTS.md) · [Security](docs/SECURITY.md) · [Development plan](docs/DEVELOPMENT_PLAN.md) · [AI engine](docs/AI_ENGINE.md)


### Student learning loop

Start a new experience in **Overview**, connect a posting to your coursework, and choose
a practice assignment. After you lock the AI review, read the supervisor's feedback and
use **Apply this feedback** to write the deliverable. Save a draft to resume it in a later
session. Submit a written handover and generate the final report. The report can be
reopened under **My Reports** and downloaded as a text file. The early coaching endpoint
reuses persisted review and evidence records and needs no migration.
