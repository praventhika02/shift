from hashlib import sha256
from secrets import token_urlsafe
from uuid import UUID

from fastapi import APIRouter, Request

from app.core.errors import ApiError
from app.routers.peer import ERRORS, Body, Short, TaskRef, Token, concise_coaching, operate
from app.routers.workflow import Provider, Store
from app.schemas.public import Contract
from app.services.workflow_store import WorkflowStore

router = APIRouter(prefix="/peer", tags=["portfolio and interview practice"])


class Share(TaskRef):
    include_pitch: bool = False
    include_coaching: bool = False


class LinkRef(Contract):
    id: UUID


class SharedToken(Contract):
    token: Token


class InterviewRef(Contract):
    pitch_id: UUID


class InterviewAnswer(InterviewRef):
    answer: Body


class InterviewFeedback(Contract):
    clear_point: Short
    evidence_to_strengthen: Short
    next_attempt: Short


async def portfolio(db: WorkflowStore, action: str, data: dict) -> dict:
    result = await db.rpc("peer_portfolio", p_action=action, p_data=data)
    if code := result.get("error"):
        status, message = ERRORS.get(code, ERRORS["conflict"])
        raise ApiError(status, code, message)
    return result


@router.post("/share-report")
async def share(data: Share, db: Store) -> dict:
    exchange = await operate(db, "exchange", {"exchange_id": str(data.exchange_id)})
    task = next(
        (item for item in exchange["tasks"] if item["mine"] and item["id"] == str(data.task_id)),
        None,
    )
    if not task or task["status"] != "submitted":
        raise ApiError(404, "not_found", "Submit your own work before creating a share link.")
    brief = task["brief"]
    sections = [
        ["AI-generated practical task", brief["title"]],
        ["Capability practised", brief["learning_objective"]],
        ["Student-authored work", task["revisions"][-1]["content"]],
    ]
    if task["pitches"]:
        pitch = task["pitches"][-1]
        if data.include_pitch:
            sections.append(["Student's written pitch", pitch["content"]])
        if data.include_coaching and pitch["coaching"]:
            sections.append(["AI written coaching", "\n".join(pitch["coaching"].values())])
    token = token_urlsafe(32)
    created = await portfolio(db, "share", {
        "task_id": str(data.task_id),
        "digest": sha256(token.encode()).hexdigest(),
        "sections": sections,
    })
    return {**created, "token": token}


@router.post("/report-links")
async def report_links(data: TaskRef, db: Store) -> dict:
    return await portfolio(db, "links", {"task_id": str(data.task_id)})


@router.post("/revoke-report")
async def revoke_report(data: LinkRef, db: Store) -> dict:
    return await portfolio(db, "revoke", data.model_dump(mode="json"))


@router.post("/shared-report")
async def shared_report(data: SharedToken, request: Request) -> dict:
    db = WorkflowStore(request.app.state.services, UUID(int=0), user_bearer="")
    return await portfolio(db, "open", {"digest": sha256(data.token.encode()).hexdigest()})


@router.post("/interview-history")
async def history(data: InterviewRef, db: Store) -> dict:
    return await portfolio(db, "history", data.model_dump(mode="json"))


@router.post("/interview")
async def interview(data: InterviewAnswer, db: Store, ai: Provider) -> dict:
    payload = data.model_dump(mode="json")
    claim = await portfolio(db, "claim", payload)
    if not claim["claimed"]:
        return {"id": claim["id"], "status": claim["status"]}
    finish = {"id": claim["id"], "lease": claim["lease"], "pitch_id": payload["pitch_id"]}
    try:
        feedback = await concise_coaching(
            ai,
            "peer_interview",
            "Coach this written interview answer about the student's actual work. Explain "
            "one clear point, a concrete detail or decision the answer could support better, "
            "and a next attempt. Recognise supported alternatives. Do not invent experiences, "
            "grade speaking ability or represent yourself as a human peer.",
            {key: claim[key] for key in ("question", "answer", "task", "work")},
            InterviewFeedback,
        )
        await portfolio(db, "finish", {**finish, "feedback": feedback.model_dump()})
    except Exception:
        await portfolio(db, "finish", finish)
        raise
    return {"id": claim["id"], "status": "ready"}
