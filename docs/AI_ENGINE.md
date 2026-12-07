# Phase 2 workplace challenge engine

## Runtime pipeline

1. Analyse pasted job text. A posting URL is saved as metadata. Responsibilities, skills and stated deliverables carry exact evidence. AI capability estimates, industry and competency mappings are labelled as interpretations.
2. Process coursework from pasted text or an uploaded PDF, DOCX or UTF-8 TXT. Ingestion creates stable source segments and context, saves a SHA-256 digest, and stores accepted originals in the private bucket. DOCX table cells are joined with column separators. PDF extraction preserves text and page locations, with layout fidelity depending on the document. Scanned/image-only files need a text export.
3. Map each responsibility to the coursework as strong, partial or insufficient. The student selects a candidate and can override the AI-capability estimate. An unrelated match cannot create a challenge.
4. Build a grounded brief and clean draft, then separately request controlled statement replacements. Draft statements receive stable UUIDs. Exact source quotations, statement IDs, unique errors, sufficient valid statements and supported arithmetic are checked in Python. Arithmetic coverage includes percentages, percent change and a small explicit unit conversion set.
5. Send the candidate brief, draft, sources and internally proposed key to the configured verifier in a fresh request. Require a verdict for every statement and reject ambiguous errors, unsupported corrections, unsafe work, unintended unsupported statements and unachievable tasks. Agreement between models is automated evidence review. It does not guarantee correctness.
6. Publish the brief, visible draft and private artifacts atomically. The private artifacts contain the clean draft, key, and verification record. The student starts an attempt, submits four reasoning fields and confidence, then can load the visible draft. Raw answer keys have no student endpoint.

The provider uses the OpenAI Responses API with a schema-constrained Pydantic result. The service bounds payload bytes, output tokens, per-call timeout, transport retries, and challenge rounds. Calls set `store=false`. The application records configured and resolved model names, prompt version, request ID, latency, token use when reported, and quality-gate outcomes. Request logs avoid source text and answer keys. OpenAI model listing verifies availability; a configured model still needs to support the requested structured output. [OpenAI Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs)

## Occupational reference

`app/services/competencies.py` contains the 16 Critical Core Skills names in the Thinking Critically, Interacting with Others, and Staying Relevant categories. It uses SkillsFuture Singapore’s 2021 report, page 54, as a dated reference. Model mappings are contextual suggestions. SHIFT assigns no official proficiency rating or recognition. [SkillsFuture Singapore 2021](https://www.skillsfuture.gov.sg/docs/default-source/initiatives/ssg-skills_demand_for_the_future_economy_2021.pdf#page=54)

## Evaluation

Execute credential-free pytest, Vitest and browser checks as described in the README. The labelled synthetic fixtures cover life sciences, marketing, engineering, data analysis and humanities. Embedded PostgreSQL runs the original and incremental SQL against a fixture representation of platform schemas. This validates SQL and policies separately from managed Supabase and OpenAI.

For live evaluation, use a dedicated confirmed test account on an approved project that has both migrations, and set `SHIFT_EVAL_ACCESS_TOKEN` privately in the environment of a PowerShell session. Keep the Supabase privileged and OpenAI keys in the API `.env`. Start the API then run `..\..\.venv\Scripts\python.exe evaluate_workflow.py` from `apps/api`. The runner exercises life sciences and marketing, measures latency and token usage, checks draft gating, and reports statement counts and verification outcomes. It writes real test records and consumes AI quota. Review source evidence and the private database key with a trusted administrative client where available. A useful manual evaluation checks semantic entailment, naturalness, independence of errors, and discipline suitability. Keep keys out of shared evaluation summaries.
