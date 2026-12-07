from uuid import UUID

import httpx
from pydantic import BaseModel

from app.core.errors import ApiError
from app.services.dependencies import Services


class Identity(BaseModel):
    id: UUID
    email: str | None = None


async def verify_access_token(services: Services, token: str) -> Identity:
    key = services.settings.supabase_publishable_key
    if not key:
        raise ApiError(503, "auth_unconfigured", "Authentication is not configured.")
    try:
        result = await services.http.get(
            services.supabase_endpoint("auth/v1/user"),
            headers={"apikey": key.get_secret_value(), "Authorization": f"Bearer {token}"},
        )
        if result.status_code in {401, 403}:
            raise ApiError(401, "invalid_session", "Sign in again to continue.")
        result.raise_for_status()
        return Identity.model_validate(result.json())
    except (httpx.HTTPError, ValueError):
        raise ApiError(
            503, "auth_unavailable", "Authentication is temporarily unavailable."
        ) from None
