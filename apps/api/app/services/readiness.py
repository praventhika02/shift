import asyncio
from dataclasses import dataclass
from typing import Literal

import httpx

from app.services.ai_providers import configured_models, configured_provider
from app.services.dependencies import Services

DependencyState = Literal["verified", "unconfigured", "unavailable"]


@dataclass
class Readiness:
    services: Services

    async def supabase(self) -> DependencyState:
        key = self.services.settings.supabase_publishable_key
        if not key:
            return "unconfigured"
        try:
            result = await self.services.http.get(
                self.services.supabase_endpoint("auth/v1/settings"),
                headers={"apikey": key.get_secret_value()},
            )
            result.raise_for_status()
            if not isinstance(result.json().get("external"), dict):
                return "unavailable"
        except (httpx.HTTPError, ValueError, AttributeError):
            return "unavailable"
        return "verified"

    async def ai(self) -> DependencyState:
        settings = self.services.settings
        provider = configured_provider(settings)
        if not provider:
            return "unconfigured"
        try:
            available = await asyncio.wait_for(
                provider.available(set(configured_models(settings))),
                timeout=9,
            )
        except Exception:
            # Provider details can include response bodies and credentials. Report state only.
            return "unavailable"
        return "verified" if available else "unavailable"

    async def check(self) -> dict[str, DependencyState]:
        supabase, ai = await asyncio.gather(self.supabase(), self.ai())
        return {"supabase_auth": supabase, "ai_model": ai}
