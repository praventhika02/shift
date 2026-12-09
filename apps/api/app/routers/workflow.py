from datetime import UTC, datetime
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request

from app.core.errors import ApiError
from app.routers.account import authenticated_identity
from app.schemas.workflow import (
    AttemptResult,
    Brief,
    ChallengeInput,
    ChallengeStatus,
    CourseworkRecord,
    DraftResult,
    JobInput,
    JobRecord,
    Matches,
    MatchInput,
    Reasoning,
    TextCoursework,
)
from app.services.ai import AI
from app.services.challenge import generate
from app.services.documents import TXT
from app.services.identity import Identity
from app.services.intelligence import (
    MEDIA,
    analyse_job,
    get_course,
    get_job,
    ingest,
    match,
    source_segments,
)
from app.services.workflow_store import WorkflowStore

router = APIRouter(tags=["workplace workflow"])
User = Annotated[Identity, Depends(authenticated_identity)]


def store(request: Request, user: User) -> WorkflowStore:
    return WorkflowStore(
        request.app.state.services,
        user.id,
        user_bearer=request.headers["authorization"],
    )


Store = Annotated[WorkflowStore, Depends(store)]


def provider(request: Request) -> AI:
    return AI(request.app.state.services.settings, request.state.request_id)


Provider = Annotated[AI, Depends(provider)]


@router.post("/job-analyses", status_code=201)
async def analyse(inputs: JobInput, db: Store, ai: Provider) -> JobRecord:
    return await analyse_job(db, ai, inputs)


@router.get("/job-analyses/{job_id}")
async def read_job(job_id: UUID, db: Store) -> JobRecord:
    return await get_job(db, job_id)


@router.post("/coursework/text", status_code=201)
async def paste_coursework(inputs: TextCoursework, db: Store, ai: Provider) -> CourseworkRecord:
    raw = inputs.text.encode()
    if len(raw) > db.services.settings.max_upload_bytes:
        raise ApiError(413, "upload_limit", "The coursework exceeds the upload limit.")
    return await ingest(db, ai, raw, TXT, inputs.title)


@router.post(
    "/coursework/upload",
    status_code=201,
    openapi_extra={
        "requestBody": {
            "required": True,
            "content": {
                media: {"schema": {"type": "string", "format": "binary"}} for media in MEDIA
            },
        }
    },
)
async def upload_coursework(
    request: Request,
    db: Store,
    ai: Provider,
    title: Annotated[str, Query(min_length=1, max_length=250)],
) -> CourseworkRecord:
    media = request.headers.get("content-type", "").split(";", 1)[0].strip().lower()
    if media not in MEDIA:
        raise ApiError(415, "document_unsupported", "Upload a PDF, DOCX or UTF-8 text file.")
    limit = db.services.settings.max_upload_bytes
    body = bytearray()
    async for chunk in request.stream():
        if len(body) + len(chunk) > limit:
            raise ApiError(413, "upload_limit", "The coursework exceeds the upload limit.")
        body.extend(chunk)
    if not body or not title.strip():
        raise ApiError(422, "document_invalid", "Provide a title and a nonempty file.")
    return await ingest(db, ai, bytes(body), media, title.strip())


@router.get("/coursework/{coursework_id}")
async def read_coursework(coursework_id: UUID, db: Store) -> CourseworkRecord:
    return await get_course(db, coursework_id)


@router.post("/matches")
async def create_matches(
    inputs: MatchInput, db: Store, ai: Provider, refresh: bool = False
) -> Matches:
    job = await get_job(db, inputs.job_id)
    course = await get_course(db, inputs.coursework_id)
    return await match(db, ai, job, course, refresh=refresh)


@router.get("/matches")
async def read_matches(job_id: UUID, coursework_id: UUID, db: Store) -> Matches | None:
    row = await db.find(
        "coursework_matches", "candidates", job_id=job_id, coursework_id=coursework_id
    )
    return Matches.model_validate(row["candidates"]) if row else None


def conflict() -> ApiError:
    return ApiError(409, "workflow_conflict", "The request conflicts with saved workflow data.")


@router.post("/challenges")
async def create_challenge(
    inputs: ChallengeInput,
    db: Store,
    ai: Provider,
    retry: bool = False,
) -> ChallengeStatus:
    row = await db.require(
        "coursework_matches", "candidates", job_id=inputs.job_id, coursework_id=inputs.coursework_id
    )
    candidates = Matches.model_validate(row["candidates"]).candidates
    selected = next(
        (item for item in candidates if item.responsibility_id == inputs.responsibility_id),
        None,
    )
    if not selected or not selected.can_practice:
        raise ApiError(
            422, "match_insufficient", "Select a responsibility with supported coursework."
        )
    job = await get_job(db, inputs.job_id)
    if inputs.responsibility_id not in job.responsibility_ids:
        raise ApiError(422, "invalid_selection", "The responsibility does not belong to this role.")
    course = await get_course(db, inputs.coursework_id)
    profile = await db.profile()
    responsibility = job.analysis.responsibilities[
        job.responsibility_ids.index(inputs.responsibility_id)
    ]
    claim = await db.rpc(
        "claim_generation",
        p_job=str(job.id),
        p_coursework=str(course.id),
        p_responsibility=str(inputs.responsibility_id),
        p_key=str(inputs.idempotency_key),
        p_override=inputs.classification_override,
        p_retry=retry,
    )
    if claim.get("conflict"):
        raise conflict()
    if claim.get("quota"):
        raise ApiError(429, "challenge_quota", "Daily challenge generation limit reached.")
    if not claim["claimed"]:
        return ChallengeStatus(
            id=claim["id"], state=claim["state"], error_code=claim["failure_code"]
        )
    wanted = {
        ref.segment_id for ref in [*selected.evidence, *responsibility.responsibility.evidence]
    }
    sources = [
        item
        for item in [*course.segments, *source_segments(job.posted.posting_text)]
        if item.id in wanted
    ]
    parameters = {"p_id": claim["id"], "p_lease": claim["lease"]}
    try:
        brief, draft, key = await generate(
            ai,
            UUID(claim["id"]),
            {
                "responsibility_id": str(inputs.responsibility_id),
                "responsibility": responsibility.responsibility.text,
                "assignment_title": selected.assignment_title,
                "evidence_limits": selected.missing_information,
                "classification_estimate": responsibility.classification,
                "student_override": inputs.classification_override,
                "task": selected.potential_task,
                "decision": selected.decision,
                "learning_goal": selected.learning_goal,
                "knowledge_transfer": selected.knowledge_transfer,
                "deliverable": selected.deliverable,
                "discipline": job.posted.discipline or profile.get("academic_discipline"),
                "education_level": job.posted.education_level or profile.get("education_level"),
            },
            sources,
        )
    except ApiError as exc:
        await db.rpc(
            "finish_generation",
            **parameters,
            p_brief=None,
            p_draft=None,
            p_key=None,
            p_trace=ai.events,
            p_failure=exc.code,
        )
        return ChallengeStatus(id=claim["id"], state="failed", error_code=exc.code)
    persisted = await db.rpc(
        "finish_generation",
        **parameters,
        p_brief={**brief, "decision": selected.decision},
        p_draft=draft,
        p_key=key,
        p_trace=ai.events,
        p_failure=None,
    )
    if not persisted:
        raise conflict()
    return ChallengeStatus(id=claim["id"], state="verified")


@router.get("/challenges/{challenge_id}/status")
async def challenge_status(challenge_id: UUID, db: Store) -> ChallengeStatus:
    row = await db.require(
        "challenge_generations", "id,state,failure_code,lease_expires", id=challenge_id
    )
    if row["state"] == "generating" and datetime.fromisoformat(
        row["lease_expires"]
    ) <= datetime.now(UTC):
        return ChallengeStatus(id=challenge_id, state="failed", error_code="generation_interrupted")
    return ChallengeStatus(id=challenge_id, state=row["state"], error_code=row["failure_code"])


@router.get("/challenges/{challenge_id}/brief")
async def read_brief(challenge_id: UUID, db: Store) -> Brief:
    row = await db.require("challenges", "brief", id=challenge_id, state="ready")
    if not row["brief"]:
        raise ApiError(409, "brief_unavailable", "This challenge has no Phase 2 brief.")
    return Brief.model_validate(row["brief"])


@router.post("/challenges/{challenge_id}/attempts")
async def start_attempt(challenge_id: UUID, db: Store) -> AttemptResult:
    result = await db.rpc("start_attempt", p_challenge=str(challenge_id))
    if not result:
        raise ApiError(404, "workflow_not_found", "The verified challenge was not found.")
    return AttemptResult.model_validate(result)


@router.post("/attempts/{attempt_id}/reasoning")
async def reasoning(attempt_id: UUID, inputs: Reasoning, db: Store) -> AttemptResult:
    result = await db.rpc(
        "submit_reasoning",
        p_attempt=str(attempt_id),
        p_submission=inputs.model_dump(mode="json"),
        p_confidence=inputs.confidence,
    )
    if not result:
        raise ApiError(404, "workflow_not_found", "The attempt was not found.")
    if result.get("conflict"):
        raise conflict()
    return AttemptResult.model_validate(result)


@router.get("/attempts/{attempt_id}/draft")
async def draft(attempt_id: UUID, db: Store) -> DraftResult:
    await db.require("attempts", "id", id=attempt_id)
    result = await db.rpc("get_draft", p_attempt=str(attempt_id))
    if not result:
        raise ApiError(
            409, "reasoning_required", "Submit independent reasoning before opening the draft."
        )
    return DraftResult.model_validate(result)
