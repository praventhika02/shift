# SHIFT

**Work is changing. Be ready for the shift.**

SHIFT helps Singapore students and fresh graduates turn academic learning into practical workplace experiences. Phase 1 provides a Next.js and FastAPI foundation, Supabase account and profile integration, and a database migration for the future experience workflow.

## Run locally on Windows PowerShell

Use Node 24 LTS (the workspace also ran on Node 26), npm and Python 3.11 with the Windows `py` launcher. From the repository root:

```powershell
npm.cmd ci
py -3.11 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r apps/api/requirements.txt
Copy-Item apps/web/.env.example apps/web/.env.local
Copy-Item apps/api/.env.example apps/api/.env
```

In an API terminal, starting from the repository root:

```powershell
Set-Location apps/api
..\..\.venv\Scripts\python.exe -m uvicorn app.main:create_app --factory --port 8000 --no-access-log
```

In another terminal at the repository root:

```powershell
npm.cmd run dev
```

Open `http://localhost:3000` for the live process check and `http://localhost:8000/docs` for OpenAPI. The API starts with blank credentials. In that configuration the public health check works, the account page displays its configuration state, and readiness returns HTTP 503.

## Connect a Supabase project

1. Choose a local or approved development Supabase instance. Set its project URL and publishable key in `apps/web/.env.local` and `apps/api/.env`. Use the same project in both files. Keep the backend Supabase secret blank for Phase 1.
2. Apply the migration to that instance using [the data model instructions](docs/DATA_MODEL.md).
3. Under **Authentication → URL Configuration**, set the Site URL to `http://localhost:3000` for local web testing. Enable email/password under **Authentication → Providers**. If email confirmation is enabled, edit **Authentication → Email Templates → Confirm signup** to use `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email` as the confirmation link.
4. Restart both processes. Open `/account`, register, confirm the email if enabled, sign in, save a student profile, reload the dashboard, and sign out. A separate account should see its own empty dashboard.
5. To enable the OpenAI model availability probe, set `SHIFT_OPENAI_API_KEY` in the API environment file and restart. The probe retrieves model metadata. For backend bearer verification run `GET /api/v1/me` with a Supabase access token in the Authorization header, using a trusted local HTTP client.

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

Browser checks start the production web build and a local API on ports 3000 and 8000. Stop the development servers first. For a credential-free run, build with the example web environment. The Python and browser checks use controlled test cases without paid AI requests. Managed Supabase sign-up, confirmation, storage and OpenAI access are integration checks that require project configuration.

## Documentation

[Product](docs/PRODUCT_SPEC.md) · [Architecture](docs/ARCHITECTURE.md) · [Data model](docs/DATA_MODEL.md) · [API](docs/API_CONTRACTS.md) · [Security](docs/SECURITY.md) · [Development plan](docs/DEVELOPMENT_PLAN.md)
