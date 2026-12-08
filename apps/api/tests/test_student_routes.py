from uuid import UUID

import httpx
import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app

ATTEMPT = UUID(int=1)
USER = UUID(int=2)


@pytest.mark.parametrize(("method", "path"), [
    ("GET", "experience"), ("GET", "report"),
    ("POST", "review/submit"), ("POST", "assessment"),
])
def test_student_routes_require_a_verified_session(method, path):
    with TestClient(create_app(Settings(_env_file=None))) as api:
        response = api.request(method, f"/api/v1/attempts/{ATTEMPT}/{path}")
        assert response.status_code == 401
        assert response.json()["error"]["code"] == "authentication_required"


@pytest.mark.parametrize(("rows", "expected"), [([], 404), ([{"state": "reviewing"}], 409)])
def test_report_checks_owner_and_completion_before_private_reads(rows, expected):
    def upstream(request):
        if request.url.path == "/auth/v1/user":
            assert request.headers["authorization"] == "Bearer fixture-student"
            return httpx.Response(200, json={"id": str(USER)})
        assert request.url.path == "/rest/v1/attempts"
        assert request.url.params["user_id"] == f"eq.{USER}"
        assert request.url.params["id"] == f"eq.{ATTEMPT}"
        return httpx.Response(200, json=rows)

    settings = Settings(
        _env_file=None, supabase_url="https://fixture.example",
        supabase_publishable_key="fixture-public", supabase_secret_key="fixture-server",
    )
    app = create_app(settings)
    with TestClient(app) as api:
        mock = httpx.AsyncClient(transport=httpx.MockTransport(upstream))
        app.state.services.http = mock
        try:
            response = api.get(
                f"/api/v1/attempts/{ATTEMPT}/report",
                headers={"Authorization": "Bearer fixture-student"},
            )
            assert response.status_code == expected
            assert set(response.json()) == {"error"}
        finally:
            api.portal.call(mock.aclose)
