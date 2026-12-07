from typing import Literal

from fastapi import APIRouter, Request, Response
from pydantic import BaseModel

from app.services.readiness import DependencyState, Readiness

router = APIRouter()


class Health(BaseModel):
    status: Literal["ok"] = "ok"
    service: Literal["shift-api"] = "shift-api"


class ReadinessResult(BaseModel):
    status: Literal["ready", "not_ready"]
    dependencies: dict[str, DependencyState]


@router.get("/health")
async def health() -> Health:
    return Health()


@router.get("/readiness", responses={503: {"model": ReadinessResult}})
async def readiness(request: Request, response: Response) -> ReadinessResult:
    dependencies = await Readiness(request.app.state.services).check()
    ready = all(value == "verified" for value in dependencies.values())
    response.status_code = 200 if ready else 503
    return ReadinessResult(status="ready" if ready else "not_ready", dependencies=dependencies)
