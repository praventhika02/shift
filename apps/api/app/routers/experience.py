from typing import Literal
from uuid import UUID

from fastapi import APIRouter

from app.core.errors import ApiError
from app.routers.workflow import Provider, Store
from app.schemas.experience import (
    Experience,
    Report,
    ReviewCoaching,
    WorkspaceCursor,
    WorkspaceResume,
)
from app.schemas.public import Deliverable, ReviewDecision
from app.schemas.workflow import Brief, ChallengeStatus, DraftResult, Reasoning
from app.services.intelligence import get_course, get_job, source_segments
from app.services.judgement import assess, coach_locked_review
from app.services.workflow_store import WorkflowStore

router = APIRouter(tags=["student experience"])

STAGES = {
    "review_locked": "The review is locked or independent reasoning has not been submitted.",
    "unknown_statement": "That statement does not belong to this draft.",
    "review_incomplete": "Save a decision for every statement before submitting.",
    "stage_locked": "Complete the previous stage or continue to the next step.",
    "assessment_lease_expired": "The assessment request expired. Refresh and retry.",
}


async def progress(db: WorkflowStore, attempt: UUID, action: str, data: dict) -> dict:
    result = await db.rpc("progress", p_attempt=str(attempt), p_action=action, p_data=data)
    if result is None:
        raise ApiError(404, "workflow_not_found", "The attempt was not found.")
    if error := result.get("error"):
        raise ApiError(409, error, STAGES.get(error, "The request cannot be completed."))
    return result


async def snapshot(attempt_id: UUID, db: WorkflowStore) -> Experience:
    attempt = await db.require(
        "attempts",
        "id,challenge_id,state,review_submitted_at,handover_submitted_at",
        id=attempt_id,
    )
    challenge = await db.require(
        "challenges",
        "brief,coursework_id,job_analysis_id",
        id=attempt["challenge_id"],
    )
    if not challenge["brief"]:
        raise ApiError(409, "brief_unavailable", "This older challenge has no structured brief.")
    course = await get_course(db, challenge["coursework_id"])
    job = await get_job(db, challenge["job_analysis_id"])
    decisions = await db.request(
        "GET",
        "rest/v1/review_decisions",
        params={
            "user_id": f"eq.{db.owner}",
            "attempt_id": f"eq.{attempt_id}",
            "select": "statement_id,action,reasoning,confidence,correction",
        },
    )
    deliverable = await db.find("deliverables", "content", attempt_id=attempt_id)
    handover = await db.find("handovers", "written_summary", attempt_id=attempt_id)
    role = job.analysis.title.text if job.analysis.title else job.posted.title
    work = deliverable["content"] if deliverable else None
    followup = None
    if work and attempt["state"] in {"review_finalised", "completed"}:
        excerpt = " ".join(work.split())
        if len(excerpt) > 160:
            excerpt = excerpt[:160].rpartition(" ")[0] or excerpt[:160]
        followup = (
            f"Your work opens with “{excerpt}”. "
            "What source fact or constraint most affected this part of your work, "
            "and what new finding would make you revise it?"
        )
    return Experience(
        id=attempt_id,
        challenge_id=attempt["challenge_id"],
        state=attempt["state"],
        brief=Brief.model_validate(challenge["brief"]),
        coursework_title=course.title,
        role=role or challenge["brief"]["title"],
        evidence=[*course.segments, *source_segments(job.posted.posting_text)],
        review_submitted=attempt["review_submitted_at"] is not None,
        handover_submitted=attempt["handover_submitted_at"] is not None,
        decisions=decisions,
        deliverable=work,
        handover_followup=followup,
        handover=handover["written_summary"] if handover else None,
    )


@router.get("/attempts/{attempt_id}/experience")
async def experience(attempt_id: UUID, db: Store) -> Experience:
    return await snapshot(attempt_id, db)


@router.post("/attempts/{attempt_id}/review")
async def save_review(attempt_id: UUID, data: ReviewDecision, db: Store) -> dict:
    if len(data.reasoning) > 2500 or len(data.correction or "") > 2500:
        raise ApiError(
            422, "review_too_long", "Use at most 2,500 characters for each review field."
        )
    return await progress(db, attempt_id, "review_save", data.model_dump(mode="json"))


@router.post("/attempts/{attempt_id}/review/submit")
async def submit_review(attempt_id: UUID, db: Store) -> dict:
    return await progress(db, attempt_id, "review_submit", {})


@router.post("/attempts/{attempt_id}/deliverable/{mode}")
async def deliverable(
    attempt_id: UUID,
    mode: Literal["save", "submit"],
    data: Deliverable,
    db: Store,
) -> dict:
    if len(data.content) > 12000:
        raise ApiError(422, "deliverable_too_long", "Use at most 12,000 characters.")
    return await progress(db, attempt_id, f"deliverable_{mode}", data.model_dump(mode="json"))


@router.post("/attempts/{attempt_id}/handover/{mode}")
async def handover(
    attempt_id: UUID,
    mode: Literal["save", "submit"],
    data: Deliverable,
    db: Store,
) -> dict:
    if len(data.content) > 8000:
        raise ApiError(422, "handover_too_long", "Use at most 8,000 characters.")
    return await progress(db, attempt_id, f"handover_{mode}", {"written_summary": data.content})


async def assessment_inputs(db: WorkflowStore, attempt_id: UUID) -> tuple[DraftResult, Reasoning]:
    draft = await db.rpc("get_draft", p_attempt=str(attempt_id))
    initial = await db.require("initial_reasoning", "submission", attempt_id=attempt_id)
    if not draft or not initial["submission"]:
        raise ApiError(409, "assessment_unavailable", "The saved draft or reasoning is incomplete.")
    return DraftResult.model_validate(draft), Reasoning.model_validate(initial["submission"])


@router.get("/attempts/{attempt_id}/review-coaching")
async def review_coaching(attempt_id: UUID, db: Store) -> ReviewCoaching:
    attempt = await db.require("attempts", "review_submitted_at", id=attempt_id)
    if not attempt["review_submitted_at"]:
        raise ApiError(409, "review_required", "Submit your review to see supervisor coaching.")
    current = await snapshot(attempt_id, db)
    draft = await db.rpc("get_draft", p_attempt=str(attempt_id))
    if not draft:
        raise ApiError(409, "assessment_unavailable", "The saved draft is incomplete.")
    key = await db.require("challenge_keys", "answer_key", challenge_id=current.challenge_id)
    return coach_locked_review(current, DraftResult.model_validate(draft), key["answer_key"])


@router.post("/attempts/{attempt_id}/assessment")
async def generate_assessment(attempt_id: UUID, db: Store, ai: Provider) -> dict:
    if ai.settings.ai_provider != "gemini":
        raise ApiError(503, "gemini_required", "Select Gemini to generate exercise feedback.")
    claim = await progress(db, attempt_id, "assessment_claim", {})
    if claim["status"] != "claimed":
        return claim
    lease = {"lease": claim["lease"]}
    try:
        current = await snapshot(attempt_id, db)
        draft, initial = await assessment_inputs(db, attempt_id)
        key = await db.require("challenge_keys", "answer_key", challenge_id=current.challenge_id)
        metrics, feedback = await assess(
            ai,
            current,
            draft,
            key["answer_key"],
            initial,
            current.evidence,
        )
        await progress(
            db,
            attempt_id,
            "assessment_finish",
            {
                **lease,
                "metrics": metrics.model_dump(mode="json"),
                "feedback": feedback.model_dump(mode="json"),
                "trace": ai.events,
            },
        )
    except Exception:
        try:
            await progress(db, attempt_id, "assessment_release", lease)
        except ApiError:
            # A lost connection or stale lease can be recovered after its expiry.
            pass
        raise
    return {"status": "completed"}


@router.get("/attempts/{attempt_id}/report")
async def report(attempt_id: UUID, db: Store) -> Report:
    attempt = await db.require("attempts", "state", id=attempt_id)
    if attempt["state"] != "completed":
        raise ApiError(409, "report_not_ready", "Complete the handover and assessment first.")
    current = await snapshot(attempt_id, db)
    assessment = await db.require("assessments", "metrics,feedback", attempt_id=attempt_id)
    draft, initial = await assessment_inputs(db, attempt_id)
    return Report(
        experience=current,
        initial_reasoning=initial,
        draft=draft.statements,
        metrics=assessment["metrics"],
        feedback=assessment["feedback"],
    )


@router.get("/experience-cursor")
async def read_cursor(db: Store) -> WorkspaceResume:
    row = await db.find("student_workspaces", "cursor_data")
    saved = WorkspaceCursor.model_validate(row["cursor_data"]) if row else WorkspaceCursor()
    resume = WorkspaceResume(**saved.model_dump())
    if selection := saved.selection:
        generation = await db.find(
            "challenge_generations",
            "id,state,failure_code",
            idempotency_key=selection.idempotency_key,
            job_id=saved.job,
            coursework_id=saved.course,
            responsibility_id=selection.responsibility_id,
        )
        if generation:
            resume.challenge = ChallengeStatus(
                id=generation["id"],
                state=generation["state"],
                error_code=generation["failure_code"],
            )
            attempt = await db.find("attempts", "id", challenge_id=generation["id"])
            resume.attempt = UUID(attempt["id"]) if attempt else None
    return resume


@router.post("/experience-cursor")
async def save_cursor(data: WorkspaceCursor, db: Store) -> WorkspaceCursor:
    if data.job:
        await db.require("job_analyses", "id", id=data.job)
    if data.course:
        await db.require("coursework", "id", id=data.course)
    if data.selection and (
        data.selection.job_id != data.job or data.selection.coursework_id != data.course
    ):
        raise ApiError(422, "cursor_invalid", "The saved selection does not match the sources.")
    await db.request(
        "POST",
        "rest/v1/student_workspaces",
        headers={"Prefer": "resolution=merge-duplicates,return=minimal"},
        json={"user_id": db.owner, "cursor_data": data.model_dump(mode="json")},
    )
    return data
