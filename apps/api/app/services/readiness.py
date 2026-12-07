import asyncio
from dataclasses import dataclass
from typing import Literal

import httpx
from openai import APIError, AsyncOpenAI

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

    async def openai(self) -> DependencyState:
        settings = self.services.settings
        if not settings.openai_api_key:
            return "unconfigured"
        try:
            async with AsyncOpenAI(
                api_key=settings.openai_api_key.get_secret_value(), timeout=4, max_retries=0
            ) as client:
                for model in {settings.openai_model, settings.openai_verifier_model}:
                    await client.models.retrieve(model)
        except APIError:
            return "unavailable"
        return "verified"

    async def check(self) -> dict[str, DependencyState]:
        supabase, openai = await asyncio.gather(self.supabase(), self.openai())
        return {"supabase_auth": supabase, "openai_model": openai}
