# Data model and migrations

| Data | Ownership and release |
| --- | --- |
| Profiles | User UUID equals auth identity. Members can read and update their own profile fields. |
| Job analyses and coursework | Owner-scoped records. Coursework objects belong under the user UUID in the private bucket. |
| Challenges, drafts and keys | Challenges link to same-owner coursework and job analysis. Ready challenges require a draft and verified key before an attempt can start. Drafts have a separate RLS policy. Keys are inaccessible to ordinary users. |
| Attempts and student work | One attempt per owner and challenge. Composite foreign keys enforce ownership for reasoning, review decisions, deliverables and handovers. |
| Assessments | Server writes metrics and feedback. Owner reads become available after completion. |

Phase 2 adds coursework hashes and extraction records, match candidates, generated briefs, structured reasoning, AI traces, and a generation ledger. A per-owner idempotency key and fenced lease coordinate duplicate and interrupted requests. A transaction publishes the challenge, draft and key. Service-only RPCs restrict publication and draft retrieval.

The attempt trigger enforces briefed → reviewing → review finalised → completed. It requires independent reasoning, a deliverable, then a handover and assessment at the relevant transitions. Phase 3 adds review and handover submission timestamps, a fenced assessment lease, a private assessment trace, and an owner-scoped workspace cursor. The service-only transition RPC locks the attempt row, requires a decision for each statement, and prevents edits after each submission.

For a new isolated local Supabase stack, install Docker Desktop and the Supabase CLI. From the repository root run `supabase init` if local CLI config is absent, then run `supabase start` and `supabase migration up --local`. Use the local URL and publishable or anon key from `supabase status`. For an approved managed development project, run `supabase login`, `supabase link --project-ref YOUR_PROJECT_REF`, `supabase db push --dry-run` and review the proposed changes before `supabase db push`. The migration expects standard Supabase Auth and Storage schemas.
