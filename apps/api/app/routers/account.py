from typing import Annotated

from fastapi import APIRouter, Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.core.errors import ApiError, ErrorResponse
from app.services.identity import Identity, verify_access_token

router = APIRouter(tags=["account"])
bearer = HTTPBearer(auto_error=False)


async def authenticated_identity(
    request: Request, credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)]
) -> Identity:
    if credentials is None or len(credentials.credentials) > 8192:
        raise ApiError(401, "authentication_required", "A valid bearer token is required.")
    return await verify_access_token(request.app.state.services, credentials.credentials)


@router.get("/me", responses={401: {"model": ErrorResponse}, 503: {"model": ErrorResponse}})
async def who_am_i(identity: Annotated[Identity, Depends(authenticated_identity)]) -> Identity:
    return identity
