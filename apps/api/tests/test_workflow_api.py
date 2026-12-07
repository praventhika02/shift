import httpx
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app

OWNER = "00000000-0000-4000-8000-000000000001"
RECORD = "00000000-0000-4000-8000-000000000002"


def test_workflow_auth_and_body_limits():
    with TestClient(create_app(Settings(_env_file=None))) as client:
        result = client.post("/api/v1/job-analyses", json={"posting_text": "x" * 40})
        assert result.status_code == 401
        result = client.post("/api/v1/job-analyses", content=b"x" * 262145)
        assert result.status_code == 413


def test_attempt_access_uses_verified_owner_and_database_draft_gate():
    seen = []

    def provider(request: httpx.Request):
        seen.append(request)
        if request.url.path == "/auth/v1/user":
            assert request.headers["Authorization"] == "Bearer fixture-user"
            return httpx.Response(200, json={"id": OWNER})
        if request.url.path == "/rest/v1/attempts":
            assert request.url.params["user_id"] == f"eq.{OWNER}"
            return httpx.Response(200, json=[{"id": RECORD}])
        if request.url.path == "/rest/v1/rpc/shift_get_draft":
            assert request.headers["apikey"] == "fixture-server"
            return httpx.Response(200, json=None)
        raise AssertionError("Unexpected external request")

    config = Settings(
        _env_file=None,
        supabase_url="https://test.example",
        supabase_publishable_key="fixture-publishable",
        supabase_secret_key="fixture-server",
    )
    app = create_app(config)
    with TestClient(app) as client:
        mock = httpx.AsyncClient(transport=httpx.MockTransport(provider))
        app.state.services.http = mock
        try:
            result = client.get(
                f"/api/v1/attempts/{RECORD}/draft", headers={"Authorization": "Bearer fixture-user"}
            )
            assert result.status_code == 409
            assert result.json()["error"]["code"] == "reasoning_required"
            assert len(seen) == 3
        finally:
            client.portal.call(mock.aclose)
