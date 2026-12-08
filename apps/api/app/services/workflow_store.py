from typing import Any
from uuid import UUID

import httpx

from app.core.errors import ApiError
from app.services.dependencies import Services


class WorkflowStore:
    def __init__(self, services: Services, owner: UUID, *, user_bearer: str):
        self.services = services
        self.owner = str(owner)
        self.user_bearer = user_bearer
        key = services.settings.supabase_secret_key
        if not key:
            raise ApiError(
                503, "database_unconfigured", "Workflow persistence requires configuration."
            )
        value = key.get_secret_value()
        self.headers = {"apikey": value}
        if value.startswith("eyJ"):
            self.headers["Authorization"] = f"Bearer {value}"

    async def request(self, method: str, path: str, *, headers=None, **kwargs) -> Any:
        try:
            result = await self.services.http.request(
                method,
                self.services.supabase_endpoint(path),
                headers={**self.headers, **(headers or {})},
                **kwargs,
            )
            result.raise_for_status()
            return result.json() if result.content else None
        except (httpx.HTTPError, ValueError):
            raise ApiError(
                503, "database_unavailable", "Could not access workflow storage."
            ) from None

    async def find(self, table: str, fields: str, **filters) -> dict | None:
        params = {"select": fields, "user_id": f"eq.{self.owner}", "limit": "1"}
        params.update({key: f"eq.{value}" for key, value in filters.items()})
        rows = await self.request("GET", f"rest/v1/{table}", params=params)
        return rows[0] if rows else None

    async def require(self, table: str, fields: str, **filters) -> dict:
        row = await self.find(table, fields, **filters)
        if not row:
            raise ApiError(
                404, "workflow_not_found", "The requested workflow record was not found."
            )
        return row

    async def profile(self) -> dict:
        rows = await self.request(
            "GET",
            "rest/v1/profiles",
            headers={
                "apikey": self.services.settings.supabase_publishable_key.get_secret_value(),
                "Authorization": self.user_bearer,
            },
            params={
                "id": f"eq.{self.owner}",
                "select": "academic_discipline,education_level",
                "limit": "1",
            },
        )
        return rows[0] if rows else {}

    async def insert(self, table: str, record: dict, *, conflict: str | None = None) -> dict | None:
        return_data = "return=representation"
        if conflict:
            return_data += ",resolution=ignore-duplicates"
        rows = await self.request(
            "POST",
            f"rest/v1/{table}",
            headers={"Prefer": return_data},
            params={"on_conflict": conflict} if conflict else None,
            json={**record, "user_id": self.owner},
        )
        return rows[0] if rows else None

    async def rpc(self, operation: str, **params) -> Any:
        return await self.request(
            "POST",
            f"rest/v1/rpc/shift_{operation}",
            json={**params, "p_owner": self.owner},
        )

    async def upload(self, object_path: str, raw: bytes, media: str) -> None:
        if not object_path.startswith(f"{self.owner}/"):
            raise ValueError("Unexpected object owner")
        await self.request(
            "POST",
            f"storage/v1/object/coursework/{object_path}",
            headers={"Content-Type": media, "x-upsert": "true"},
            content=raw,
            timeout=20,
        )
