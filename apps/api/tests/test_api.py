from uuid import UUID

import httpx
import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.core.config import Settings
from app.main import create_app


@pytest.fixture
def client():
    app = create_app(Settings(_env_file=None, environment="test"))
    with TestClient(app) as test_client:
        yield test_client


@pytest.mark.parametrize("path", ["/health", "/api/v1/health"])
def test_process_health(client, path):
    response = client.get(path)
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "service": "shift-api"}
    UUID(response.headers["x-request-id"])


def test_readiness_does_not_claim_unconfigured_services(client):
    response = client.get("/api/v1/readiness")
    assert response.status_code == 503
    assert response.json() == {
        "status": "not_ready",
        "dependencies": {"supabase_auth": "unconfigured", "openai_model": "unconfigured"},
    }


def test_request_id_and_cors_survive_sanitised_server_error(client):
    @client.app.get("/test-error")
    def fail():
        raise RuntimeError("test sensitive contents")

    response = client.get("/test-error", headers={"Origin": "http://localhost:3000"})
    assert response.status_code == 500
    assert "test sensitive contents" not in response.text
    assert response.json()["error"]["request_id"] == response.headers["x-request-id"]
    assert response.headers["access-control-allow-origin"] == "http://localhost:3000"


def test_not_found_uses_error_envelope(client):
    response = client.get("/missing")
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "http_error"


@pytest.mark.parametrize("headers", [{}, {"Authorization": "Basic test"}])
def test_identity_rejects_missing_bearer(client, headers):
    response = client.get("/api/v1/me", headers=headers)
    assert response.status_code == 401
    assert response.headers["www-authenticate"] == "Bearer"


def test_identity_fails_closed_without_config(client):
    response = client.get("/api/v1/me", headers={"Authorization": "Bearer test"})
    assert response.status_code == 503
    assert response.json()["error"]["code"] == "auth_unconfigured"


@pytest.mark.parametrize("upstream_status,expected", [(200, 200), (401, 401), (500, 503)])
def test_identity_uses_supabase_verification(upstream_status, expected):
    test_id = "d0bf4b79-4555-4a15-82a5-5acdd663cfe1"

    def supabase(request: httpx.Request) -> httpx.Response:
        assert request.url == "https://test-project.example/auth/v1/user"
        assert request.headers["authorization"] == "Bearer fixture-token"
        assert request.headers["apikey"] == "fixture-publishable-key"
        return httpx.Response(upstream_status, json={"id": test_id, "email": "test@example.com"})

    settings = Settings(
        _env_file=None, environment="test",
        supabase_url="https://test-project.example",
        supabase_publishable_key="fixture-publishable-key",
    )
    app = create_app(settings)
    with TestClient(app) as api:
        original = app.state.services.http
        verification_client = httpx.AsyncClient(transport=httpx.MockTransport(supabase))
        app.state.services.http = verification_client
        try:
            response = api.get("/api/v1/me", headers={"Authorization": "Bearer fixture-token"})
            assert response.status_code == expected
            if expected == 200:
                assert response.json()["id"] == test_id
            else:
                assert test_id not in response.text
        finally:
            app.state.services.http = original
            api.portal.call(verification_client.aclose)


@pytest.mark.parametrize("overrides", [
    {"allowed_origins": ["*"]},
    {"allowed_origins": ["https://example.com/"]},
    {"supabase_url": "https://test-project.example"},
    {"environment": "production", "allowed_origins": ["http://example.com"]},
    {"max_upload_bytes": 0},
])
def test_settings_validation(overrides):
    with pytest.raises(ValidationError):
        Settings(_env_file=None, **overrides)
