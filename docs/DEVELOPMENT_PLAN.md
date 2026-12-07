# Development plan

## AI and evidence pipeline

1. Extract responsibilities, requirements and expectations from pasted job postings into validated structured outputs.
2. Extract actual text from PDF, DOCX and plain text with bounded parsing and stable evidence locations.
3. Classify each career responsibility as potentially AI-capable, AI-assisted or human-led and present an AI-generated estimate.
4. Match coursework evidence to one relevant workplace task and produce a supervisor brief.
5. Generate a workplace draft from the selected evidence, using stable statement IDs.
6. Plant controlled errors and store the original assertion, correction, explanation and exact source references in a private key.
7. Run a separate verifier against source excerpts and the draft. Resolve references and statement IDs in code, and reject unsupported, ambiguous or unverifiable errors. Model agreement can still miss mistakes.
8. Capture independent student reasoning and confidence, then unlock the draft transactionally.
9. Collect accept, modify or reject decisions, confidence and reasoning for every statement. Capture corrections and a final deliverable before finalising.
10. Compute detection and false alarms directly from the private keyed statement IDs and student decisions. Use a defined confidence event and squared probability error for calibration, with empty denominators shown as unavailable.
11. Generate evidence-grounded qualitative feedback using a validated schema. Persist it separately from computed metrics.
12. Evaluate a required written handover for understanding, factual accuracy, evidence use, reasoning and communication. Add audio recording and transcription after written handover works.
13. Generate a downloadable experience report from saved observations and work samples. Include evidence and recommendations with clear practice framing.

## Delivery order

Verify Phase 2 against a configured Supabase instance and run the live evaluation runner. Build statement review and the corrected deliverable flow, followed by written handover, assessment and export. Design the mentor, AI colleague and supervisor around those application states. Use optimised static assets and Motion before considering real-time 3D.
