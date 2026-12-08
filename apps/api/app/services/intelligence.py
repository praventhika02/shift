import json
import os
import subprocess
import sys
from hashlib import sha256
from uuid import UUID, uuid4

import anyio

from app.core.errors import ApiError
from app.schemas.workflow import (
    AcademicContext,
    CourseworkRecord,
    JobExtraction,
    JobInput,
    JobRecord,
    Matches,
    Segment,
)
from app.services.ai import AI
from app.services.competencies import FRAMEWORK, SKILLS
from app.services.documents import DOCX, PDF, TXT, segments
from app.services.evidence import (
    EXCERPT_INSTRUCTIONS,
    QualityError,
    bind_excerpts,
    source_excerpts,
    verify_references,
)
from app.services.workflow_store import WorkflowStore

EXTRACTION_WORKERS = anyio.CapacityLimiter(2)
MEDIA = {PDF: "pdf", DOCX: "docx", TXT: "txt"}
CLASSIFICATION_NOTICE = (
    "AI-generated estimates for practice. Employer practices and job displacement are unverified."
)


def source_segments(text: str, prefix: str = "job") -> list[Segment]:
    try:
        return [Segment(**item) for item in segments([("Job posting", text)], prefix)]
    except ValueError:
        raise ApiError(
            422, "posting_invalid", "Provide a substantive job posting within limits."
        ) from None


async def parse_cited(ai: AI, stage: str, instruction: str, payload, schema, sources):
    excerpts = source_excerpts(sources)
    if excerpts:
        payload = {
            **payload,
            "sources": [{"id": key, "text": item.quote} for key, item in excerpts.items()],
        }
    for attempt in range(2):
        suffix = (
            " Copy each quotation directly from its cited segment, without paraphrasing, "
            "normalising numbers, or joining separate excerpts. Include all required fields. "
            "Keep each fact text under 180 characters and each quote within one excerpt."
            if attempt
            else ""
        )
        try:
            output = await ai.parse(
                stage, instruction + EXCERPT_INSTRUCTIONS + suffix, payload, schema
            )
        except ApiError as exc:
            if exc.code != "ai_incomplete" or attempt:
                raise
            continue
        try:
            resolved = bind_excerpts(output.model_dump(), excerpts)
            verify_references(resolved, sources)
            return schema.model_validate(resolved)
        except QualityError as exc:
            ai.events.append({"evidence_stage": stage, "evidence_rejection": str(exc)})
    raise ApiError(422, "unsupported_evidence", "The AI output did not cite verifiable evidence.")


async def analyse_job(store: WorkflowStore, ai: AI, inputs: JobInput) -> JobRecord:
    source = source_segments(inputs.posting_text)
    profile = await store.profile()
    output = await parse_cited(
        ai,
        "job_analysis",
        "Extract stated facts separately from classification estimates and industry inference. "
        "Use null when the title or company name is not explicit in the posting. Use empty lists "
        "for absent skills and deliverables. Summarise only provided duties. Supply an honest "
        "student explanation and 'uncertain' classification where evidence is insufficient. "
        "Choose only applicable competency names from the supplied SkillsFuture reference.",
        {
            "sources": [item.model_dump() for item in source],
            "competencies": SKILLS,
            "student_context": {
                "discipline": inputs.discipline or profile.get("academic_discipline"),
                "education_level": inputs.education_level or profile.get("education_level"),
            },
            "title_hint": inputs.title,
            "organisation_hint": inputs.organisation,
        },
        JobExtraction,
        source,
    )
    known = {skill for group in SKILLS.values() for skill in group}
    if any(set(item.competencies) - known for item in output.responsibilities):
        raise ApiError(
            422, "unsupported_competency", "The competency mapping could not be verified."
        )
    for value in (output.title, output.organisation):
        if value and not any(
            value.text.casefold() in ref.quote.casefold() for ref in value.evidence
        ):
            raise ApiError(422, "unsupported_posting_fact", "A role detail was not in the posting.")
    data = {
        "posted": inputs.model_dump(mode="json"),
        "analysis": output.model_dump(mode="json"),
        "responsibility_ids": [str(uuid4()) for _ in output.responsibilities],
        "framework": FRAMEWORK,
        "classification_notice": CLASSIFICATION_NOTICE,
    }
    row = await store.insert(
        "job_analyses",
        {
            "posting_text": inputs.posting_text,
            "analysis": data,
            "ai_trace": ai.events,
        },
    )
    return JobRecord(id=row["id"], **data)


async def extract_document(raw: bytes, media: str) -> list[Segment]:
    def run() -> dict:
        system_names = {"systemroot", "windir", "path", "temp", "tmp"}
        environment = {k: v for k, v in os.environ.items() if k.lower() in system_names}
        try:
            done = subprocess.run(
                [sys.executable, "-m", "app.services.documents", media],
                input=raw,
                capture_output=True,
                timeout=9,
                check=True,
                env=environment,
            )
            return json.loads(done.stdout)
        except (subprocess.SubprocessError, OSError, ValueError):
            return {"error": "document_invalid"}

    output = await anyio.to_thread.run_sync(run, limiter=EXTRACTION_WORKERS)
    if "error" in output:
        messages = {
            "document_no_text": "No usable text. For a scanned PDF, upload a text export.",
            "document_too_long": "Use a shorter excerpt of the document.",
        }
        code = output["error"]
        raise ApiError(422, code, messages.get(code, "The document could not be safely opened."))
    return [Segment.model_validate(item) for item in output["segments"]]


async def ingest(
    store: WorkflowStore, ai: AI, raw: bytes, media: str, title: str
) -> CourseworkRecord:
    if media not in MEDIA:
        raise ApiError(415, "document_unsupported", "Upload a PDF, DOCX or UTF-8 text file.")
    digest = sha256(raw).hexdigest()
    existing = await store.find("coursework", "id,extraction", content_hash=digest)
    if existing:
        return CourseworkRecord(id=existing["id"], **existing["extraction"])
    source = await extract_document(raw, media)
    context = await parse_cited(
        ai,
        "coursework_context",
        "Describe the actual coursework. Cite every observation, method, assumption, stated "
        "limitation and transferable idea. Use empty arrays or null where information is absent. "
        "Preserve values, denominators and units in quantitative observations. "
        "Use one sentence under 180 characters for each fact, including the objective, "
        "and cite only the most relevant supplied excerpt for each fact.",
        {"sources": [item.model_dump() for item in source]},
        AcademicContext,
        source,
    )
    data = {
        "title": title,
        "content_hash": digest,
        "status": "processed",
        "media_type": media,
        "segments": [item.model_dump() for item in source],
        "context": context.model_dump(mode="json"),
    }
    path = f"{store.owner}/{digest}.{MEDIA[media]}"
    await store.upload(path, raw, media)
    row = await store.insert(
        "coursework",
        {
            "title": title,
            "object_path": path,
            "media_type": media,
            "size_bytes": len(raw),
            "content_hash": digest,
            "extraction": data,
            "extraction_status": "processed",
            "ai_trace": ai.events,
        },
        conflict="user_id,content_hash",
    )
    if not row:
        row = await store.require("coursework", "id,extraction", content_hash=digest)
    return CourseworkRecord(id=row["id"], **row["extraction"])


async def get_job(store: WorkflowStore, record_id: UUID) -> JobRecord:
    row = await store.require("job_analyses", "id,analysis", id=record_id)
    if "posted" not in row["analysis"]:
        raise ApiError(409, "analysis_requires_refresh", "Analyse the posting again for Phase 2.")
    return JobRecord(id=row["id"], **row["analysis"])


async def get_course(store: WorkflowStore, record_id: UUID) -> CourseworkRecord:
    row = await store.require("coursework", "id,extraction", id=record_id)
    if not row["extraction"]:
        raise ApiError(
            409, "coursework_requires_refresh", "Ingest the coursework again for Phase 2."
        )
    return CourseworkRecord(id=row["id"], **row["extraction"])


async def match(store: WorkflowStore, ai: AI, job: JobRecord, course: CourseworkRecord) -> Matches:
    filters = {"job_id": str(job.id), "coursework_id": str(course.id)}
    row = await store.find("coursework_matches", "candidates", **filters)
    if row:
        return Matches.model_validate(row["candidates"])
    output = await parse_cited(
        ai,
        "matching",
        "Evaluate each responsibility once. Use strong only when the academic evidence transfers "
        "directly, partial when a self-contained task is still plausible with stated limitations, "
        "and insufficient for unrelated sources or task dependencies the student cannot meet. "
        "For insufficient matches use null task and deliverable, with an explanation and describe "
        "what better material is needed. Ground other matches in actual coursework citations.",
        {
            "responsibilities": [
                {"id": str(key), "detail": item.responsibility.text}
                for key, item in zip(
                    job.responsibility_ids, job.analysis.responsibilities, strict=True
                )
            ],
            "sources": [item.model_dump() for item in course.segments],
        },
        Matches,
        course.segments,
    )
    by_id = {item.responsibility_id for item in output.candidates}
    if len(output.candidates) != len(by_id) or by_id != set(job.responsibility_ids):
        raise ApiError(422, "invalid_matches", "The matching results could not be verified.")
    for item in output.candidates:
        if item.suitability == "insufficient":
            item.potential_task = None
            item.deliverable = None
        elif not (item.evidence and item.potential_task and item.deliverable):
            raise ApiError(422, "invalid_matches", "A candidate task omitted required evidence.")
    record = await store.insert(
        "coursework_matches",
        {
            **filters,
            "candidates": output.model_dump(mode="json"),
            "ai_trace": ai.events,
        },
        conflict="user_id,job_id,coursework_id",
    )
    if record:
        return output
    row = await store.require("coursework_matches", "candidates", **filters)
    return Matches.model_validate(row["candidates"])
