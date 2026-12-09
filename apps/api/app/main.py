import json
import logging
from contextlib import asynccontextmanager
from time import perf_counter
from uuid import uuid4

import httpx
from fastapi import FastAPI, Request
from starlette.middleware.cors import CORSMiddleware

from app.core.config import Settings
from app.core.errors import error_response, register_error_handlers
from app.core.request_limits import WorkflowRequestLimit
from app.routers import (
    account,
    experience,
    peer,
    peer_assets,
    peer_discovery,
    peer_portfolio,
    system,
    workflow,
)
from app.services.dependencies import Services

logger = logging.getLogger("uvicorn.error.shift")


def create_app(settings: Settings | None = None) -> FastAPI:
    config = settings or Settings()
    logger.setLevel(config.log_level)
    logging.getLogger("uvicorn.access").disabled = True

    @asynccontextmanager
    async def lifespan(api: FastAPI):
        async with httpx.AsyncClient(timeout=4, follow_redirects=False) as http:
            api.state.services = Services(config, http)
            yield

    api = FastAPI(title="SHIFT API", version="0.1.0", lifespan=lifespan)
    register_error_handlers(api)
    api.add_middleware(WorkflowRequestLimit)

    @api.middleware("http")
    async def request_context(request: Request, call_next):
        request_id = str(uuid4())
        request.state.request_id = request_id
        start = perf_counter()
        try:
            response = await call_next(request)
        except Exception:
            response = error_response(
                request, 500, "internal_error", "An unexpected error occurred."
            )
        response.headers["X-Request-ID"] = request_id
        response.headers["Cache-Control"] = "no-store"
        logger.info(json.dumps({
            "event": "http_request",
            "request_id": request_id,
            "route": getattr(request.scope.get("route"), "path", None),
            "status": response.status_code,
            "duration_ms": round((perf_counter() - start) * 1000, 2),
        }))
        return response

    api.add_middleware(
        CORSMiddleware,
        allow_origins=config.allowed_origins,
        allow_methods=["GET", "POST"],
        allow_headers=["Authorization", "Content-Type"],
        expose_headers=["X-Request-ID"],
    )
    api.add_api_route("/health", system.health, tags=["system"])
    api.include_router(system.router, prefix="/api/v1", tags=["system"])
    api.include_router(account.router, prefix="/api/v1")
    api.include_router(workflow.router, prefix="/api/v1")
    api.include_router(experience.router, prefix="/api/v1")
    api.include_router(peer.router, prefix="/api/v1")
    api.include_router(peer_assets.router, prefix="/api/v1")
    api.include_router(peer_portfolio.router, prefix="/api/v1")
    api.include_router(peer_discovery.router, prefix="/api/v1")
    return api
