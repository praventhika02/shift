# AI provider setup

SHIFT defaults to Gemini. Use a Gemini Developer API key from a Google AI Studio project on the Free Tier with Cloud Billing disabled. Model metadata and generation success cannot identify a project's billing tier. Check the tier in AI Studio. Keep the key in the ignored `apps/api/.env` and submit synthetic or de-identified inputs. Review Google's free-tier data handling before using coursework from students. [Pricing and data handling](https://aistudio.google.com/docs/pricing) · [Google API terms](https://aistudio.google.com/docs/terms)

```dotenv
SHIFT_AI_PROVIDER=gemini
SHIFT_GEMINI_API_KEY=
SHIFT_GEMINI_MODEL=gemini-3.5-flash-lite
SHIFT_GEMINI_VERIFIER_MODEL=gemini-3.5-flash-lite
```

Google lists free standard input and output for Gemini 3.5 Flash-Lite, subject to project quotas. Generation and verification use separate requests. Both default to the same model because the 3.1 Flash-Lite verifier timed out in a live challenge. The SDK uses the Developer API. SHIFT does not switch providers on error. OpenAI is an explicit alternative selected with `SHIFT_AI_PROVIDER=openai` and uses the existing `SHIFT_OPENAI_*` settings.

The adapters share the same Pydantic contracts, prompt handling, evidence checks and private challenge publication. Gemini uses schema-constrained JSON with simpler wire constraints and revalidates against the full local model. Readiness reports `ai_model` and checks metadata only. Generation and verification have separate requests. Daily or zero quotas, longer rate-limit waits and ambiguous timeouts stop the request to avoid repeated usage. Short provider retry hints and temporary service unavailability can trigger one bounded retry.

From `apps/api`, run `..\..\.venv\Scripts\python.exe smoke_gemini.py` for model metadata and two synthetic structured-output calls without Supabase. The existing `evaluate_workflow.py` runner uses the selected provider and additionally requires an authorised Supabase test account and migrated database.

## Voice transcription

[faster-whisper](https://github.com/SYSTRAN/faster-whisper) supports CPU INT8 transcription locally without metered API calls. It requires a compatible native runtime, model weights and a representative audio-quality benchmark. This integration adds no transcription endpoint or runtime. Independent reasoning remains a student-authored submission. The live assessment evaluates the written handover and follow-up response. Pitch Coach offers in-tab microphone rehearsal and playback where supported. Recordings are neither uploaded nor transcribed, and the assessment uses only the submitted written pitch and follow-up.
