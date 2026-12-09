from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter
from pydantic import Field

from app.core.errors import ApiError
from app.routers.peer import ERRORS
from app.routers.workflow import Store
from app.schemas.public import Contract

router = APIRouter(prefix="/peer/discovery", tags=["peer discovery"])


class Preferences(Contract):
    enabled: bool


class Browse(Contract):
    query: str = Field(default="", max_length=160)
    discipline: str = Field(default="", max_length=160)


class Preview(Preferences):
    project_id: UUID
    summary: str = Field(default="", max_length=280)


class Request(Contract):
    sender_project: UUID
    recipient_project: UUID
    message: str = Field(min_length=1, max_length=500)


class Decision(Contract):
    id: UUID
    action: Literal["accept", "decline", "cancel", "block"]


class Report(Contract):
    id: UUID
    reason: Annotated[str, Field(min_length=1, max_length=500)]


async def operate(db: Store, action: str, data: Contract | None = None) -> dict:
    result = await db.rpc(
        "peer_discovery", p_action=action, p_data=data.model_dump(mode="json") if data else {}
    )
    if code := result.get("error"):
        status, detail = {
            **ERRORS,
            "discovery_ineligible": (
                409, "Identifiable discovery requires opt-in and an eligible project preview."
            ),
        }.get(code, ERRORS["conflict"])
        raise ApiError(status, code, detail)
    return result


@router.get("/status")
async def status(db: Store) -> dict:
    return await operate(db, "status")


@router.post("/preferences")
async def preferences(data: Preferences, db: Store) -> dict:
    return await operate(db, "preferences", data)


@router.post("/browse")
async def browse(data: Browse, db: Store) -> dict:
    return await operate(db, "browse", data)


@router.post("/preview")
async def preview(data: Preview, db: Store) -> dict:
    return await operate(db, "preview", data)


@router.post("/send")
async def send(data: Request, db: Store) -> dict:
    return await operate(db, "send", data)


@router.post("/decision")
async def decision(data: Decision, db: Store) -> dict:
    return await operate(db, data.action, data)


@router.post("/report")
async def report(data: Report, db: Store) -> dict:
    return await operate(db, "report", data)
