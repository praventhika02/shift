# Architecture

The npm workspace contains the Next.js App Router web application. A Python 3.11 virtual environment hosts the FastAPI application. Browser status queries call the FastAPI endpoint directly. Next.js server components and actions use a cookie-backed Supabase client with the student’s identity for profile and dashboard queries. FastAPI verifies bearer tokens against Supabase Auth.

Supabase PostgreSQL is the source of truth for ownership and workflow data. The migration defines client read restrictions and lifecycle transition guards. The future workflow API will use transactional server writes. Storage is a private bucket with access scoped by owner prefix.

The target deployment is the Next.js workspace on Vercel, FastAPI on Render or equivalent, and managed Supabase. GitHub Actions runs the credential-free checks. Configure HTTPS allowed origins and service environments when deployment is approved.
