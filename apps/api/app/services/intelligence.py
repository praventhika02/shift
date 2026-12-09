import json
import os
import subprocess
import sys
from hashlib import sha256
from pathlib import Path
from uuid import NAMESPACE_URL, UUID, uuid4, uuid5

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
    context = {
        "discipline": inputs.discipline or profile.get("academic_discipline"),
        "education_level": inputs.education_level or profile.get("education_level"),
    }
    fingerprint = sha256(
        json.dumps(
            {"inputs": inputs.model_dump(mode="json"), "context": context, "role_version": 2},
            sort_keys=True,
        ).encode()
    ).hexdigest()
    record_id = uuid5(NAMESPACE_URL, f"shift/job-analysis/{store.owner}/{fingerprint}")
    existing = await store.find("job_analyses", "id,analysis", id=record_id)
    if existing:
        return JobRecord(id=existing["id"], **existing["analysis"])
    output = await parse_cited(
        ai,
        "job_analysis",
        "Extract stated facts separately from classification estimates and industry inference. "
        "Use null when the title or company name is not explicit in the posting. Use empty lists "
        "for absent skills and deliverables. Summarise only provided duties. Supply an honest "
        "student explanation and 'uncertain' classification where evidence is insufficient. "
        "Use a 35–50 word summary and a distinct 3–8 word display_title per responsibility. "
        "Split lists of distinct duties into separately selectable responsibilities, even when "
        "the source lists them in a single sentence. "
        "Use student_explanation for a 15–30 word work summary, rationale for how AI can assist, "
        "human_judgement for what the person owns, and limitations for one practical risk. "
        "Add one clearly illustrative workplace_example showing an action and its outcome. "
        "Do not imply that the employer actually did this. Explain a human decision and "
        "a concrete AI use without restating the responsibility. Place formal education only in "
        "education_requirements; keep preferred qualifications distinct from required skills. "
        "Choose only applicable competency names from the supplied SkillsFuture reference.",
        {
            "sources": [item.model_dump() for item in source],
            "competencies": SKILLS,
            "student_context": context,
            "title_hint": inputs.title,
            "organisation_hint": inputs.organisation,
        },
        JobExtraction,
        source,
    )
    if any(
        not item.display_title
        or len(item.display_title.split()) > 8
        or item.display_title.casefold().strip(" .")
        == item.responsibility.text.casefold().strip(" .")
        or not item.workplace_example
        for item in output.responsibilities
    ):
        raise ApiError(422, "role_examples_incomplete", "The role insights need clearer examples.")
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
            "id": str(record_id),
            "posting_text": inputs.posting_text,
            "analysis": data,
            "ai_trace": ai.events,
        },
        conflict="id",
    )
    if row is None:
        return await get_job(store, record_id)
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
                cwd=Path(__file__).resolve().parents[2],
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
        "Summarise up to eight project_claims, four individual contributions and five evidence "
        "gaps. Keep arrays short and avoid repeating a fact in multiple categories. "
        "Preserve values, denominators and units in quantitative observations. "
        "Use one sentence under 180 characters for each fact, including the objective, "
        "and cite only the most relevant supplied excerpt for each fact. "
        "Summarise the project in project_overview. Put proposed or advertised features in "
        "project_claims and reserve findings for explicitly established results or artefacts. "
        "Only attribute individual_contribution when authorship is explicit. Use evidence_gaps "
        "for implementation, validation or ownership details the excerpt does not establish. "
        "A feature description alone never proves training, deployment or performance.",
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


async def match(
    store: WorkflowStore, ai: AI, job: JobRecord, course: CourseworkRecord, *, refresh: bool = False
) -> Matches:
    filters = {"job_id": str(job.id), "coursework_id": str(course.id)}
    row = await store.find("coursework_matches", "candidates", **filters)
    if row:
        cached = Matches.model_validate(row["candidates"])
        if not refresh or cached.version == 3:
            return cached
        # Preserve the assignment contract for existing attempts and retries.
        if await store.find("challenge_generations", "id", **filters):
            return cached
    output = await parse_cited(
        ai,
        "matching",
        "Return every responsibility ID exactly once. Independently state what existing_evidence "
        "establishes and whether practice_feasibility is feasible, feasible_with_limits or "
        "unavailable. The student need not have performed the responsibility. For example, "
        "documenting supplied feature descriptions is feasible with limitations even if no "
        "technical spec exists. An evaluation plan may be feasible without previous results. "
        "Do not claim that a student implemented, trained or measured something without evidence. "
        "For feasible tasks give a distinct action-oriented assignment_title and a concrete "
        "proposed task. "
        "Use potential_task for the simulated situation. Add decision as an explicit question "
        "with a real trade-off, learning_goal as the judgement the student will practise, and "
        "knowledge_transfer as how a specific supported course method can inform the decision. "
        "Keep each under 220 characters. Supply a "
        "professional deliverable, a practical decision the student will learn to make in "
        "explanation, and transferable knowledge. For overlapping roles, pick different "
        "situations, decisions or outputs, otherwise mark the redundant opportunity unavailable "
        "and explain the overlap. "
        "State a concrete choice, comparison, test or planning decision and who will use it. "
        "A summary may support that decision but cannot be the sole task. Avoid "
        "assignments that merely describe the project. Where results are missing, ask the "
        "student to design a check and decision rule rather than imply any test happened. "
        "Identify missing information and make it an assumption, constraint or open question. "
        "Keep potential_task below 320 characters, existing_evidence below 240 characters and "
        "deliverable and assignment_title below 90 characters. Include at most four short "
        "missing_information phrases and cite no more than two supporting excerpts per match. "
        "Use unavailable only for unrelated sources or unmet essential dependencies; explain "
        "what material is needed. Cite only source evidence. Set version to null.",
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
        if not item.can_practice:
            item.potential_task = None
            item.deliverable = None
        elif not (item.evidence and item.potential_task and item.deliverable):
            raise ApiError(422, "invalid_matches", "A candidate task omitted required evidence.")
    if any(
        not item.practice_feasibility
        or not item.existing_evidence
        or (item.can_practice and not item.assignment_title)
        for item in output.candidates
    ):
        raise ApiError(422, "invalid_matches", "A candidate omitted its rationale or feasibility.")
    runnable = [item for item in output.candidates if item.can_practice]
    decisions = [item.decision.casefold().strip(" .?!") for item in runnable if item.decision]
    if len(decisions) != len(runnable) or len(set(decisions)) != len(decisions) or any(
        not item.learning_goal or not item.knowledge_transfer for item in runnable
    ):
        raise ApiError(422, "invalid_matches", "Mission choices need distinct decisions and goals.")
    output.version = 3
    if row:
        replaced = await store.request(
            "PATCH",
            "rest/v1/coursework_matches",
            params={
                **{key: f"eq.{value}" for key, value in filters.items()},
                "user_id": f"eq.{store.owner}",
                "candidates->>version": f"eq.{cached.version}" if cached.version else "is.null",
            },
            headers={"Prefer": "return=representation"},
            json={"candidates": output.model_dump(mode="json"), "ai_trace": ai.events},
        )
        if replaced:
            return output
        latest = await store.require("coursework_matches", "candidates", **filters)
        return Matches.model_validate(latest["candidates"])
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
