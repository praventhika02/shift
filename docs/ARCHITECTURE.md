# Architecture

The npm workspace contains the Next.js App Router web application. A Python 3.11 virtual environment hosts the FastAPI application. Browser status queries call the FastAPI endpoint directly. Next.js server components and actions use a cookie-backed Supabase client with the student’s identity for profile and dashboard queries. FastAPI verifies bearer tokens against Supabase Auth.

Supabase PostgreSQL is the source of truth for ownership and workflow data. The migration defines client read restrictions and lifecycle transition guards. The workflow API uses owner-filtered REST queries and transactional PostgreSQL RPCs for generation claims, publication, attempt creation, reasoning and draft access. The Next.js workspace forwards allowlisted requests with a server-held user token. FastAPI independently validates that token. The generation service makes bounded schema-constrained requests and writes structured private verification records. Storage is a private bucket with access scoped by owner prefix.

The target deployment is the Next.js workspace on Vercel, FastAPI on Render or equivalent, and managed Supabase. GitHub Actions runs the credential-free checks. Configure HTTPS allowed origins and service environments when deployment is approved.
