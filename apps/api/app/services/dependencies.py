from dataclasses import dataclass

import httpx

from app.core.config import Settings


@dataclass
class Services:
    settings: Settings
    http: httpx.AsyncClient

    def supabase_endpoint(self, path: str) -> str:
        return f"{str(self.settings.supabase_url).rstrip('/')}/{path}"
