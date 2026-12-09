import json
import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from starlette.exceptions import HTTPException

logger = logging.getLogger("uvicorn.error.shift")
VALIDATION_FIELDS = {
    "posting_text": "Paste between 30 and 50,000 characters from the job posting.",
    "source_url": "Enter a full http:// or https:// address, or leave this blank.",
    "title": "Use a title no longer than 250 characters.",
    "organisation": "Use an organisation name no longer than 250 characters.",
    "job": "The saved role reference is invalid.",
    "course": "The saved coursework reference is invalid.",
    "selection": "The saved assignment reference is invalid.",
    "contribution": "Keep your contribution under 1,000 characters.",
}


class ErrorDetail(BaseModel):
    code: str
    message: str
    request_id: str
    fields: dict[str, str] | None = None


class ErrorResponse(BaseModel):
    error: ErrorDetail


class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str):
        self.status = status
        self.code = code
        self.message = message


def error_response(
    request: Request,
    status: int,
    code: str,
    message: str,
    headers: dict | None = None,
    *,
    fields: dict[str, str] | None = None,
) -> JSONResponse:
    request_id = request.state.request_id
    error = ErrorResponse(
        error=ErrorDetail(code=code, message=message, request_id=request_id, fields=fields)
    )
    return JSONResponse(
        status_code=status,
        content=error.model_dump(exclude_none=True),
        headers={**(headers or {}), "X-Request-ID": request_id},
    )


def register_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(ApiError)
    async def api_error(request: Request, exc: ApiError) -> JSONResponse:
        headers = {"WWW-Authenticate": "Bearer"} if exc.status == 401 else None
        return error_response(request, exc.status, exc.code, exc.message, headers)

    @app.exception_handler(RequestValidationError)
    async def validation_error(request: Request, exc: RequestValidationError) -> JSONResponse:
        fields = {}
        for error in exc.errors():
            field = error["loc"][1] if len(error["loc"]) > 1 else None
            if field in VALIDATION_FIELDS:
                fields[field] = VALIDATION_FIELDS[field]
        logger.info(
            json.dumps(
                {
                    "event": "request_validation",
                    "request_id": request.state.request_id,
                    "fields": sorted(fields),
                }
            )
        )
        return error_response(
            request, 422, "invalid_request", "Request validation failed.", fields=fields or None
        )

    @app.exception_handler(HTTPException)
    async def http_error(request: Request, exc: HTTPException) -> JSONResponse:
        message = (
            "Route not found." if exc.status_code == 404 else "Request could not be completed."
        )
        return error_response(request, exc.status_code, "http_error", message, exc.headers)
