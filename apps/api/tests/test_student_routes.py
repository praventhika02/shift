from uuid import UUID

import httpx
import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app

ATTEMPT = UUID(int=1)
USER = UUID(int=2)


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("GET", "experience"),
        ("GET", "report"),
        ("GET", "review-coaching"),
        ("POST", "review/submit"),
        ("POST", "assessment"),
    ],
)
def test_student_routes_require_a_verified_session(method, path):
    with TestClient(create_app(Settings(_env_file=None))) as api:
        response = api.request(method, f"/api/v1/attempts/{ATTEMPT}/{path}")
        assert response.status_code == 401
        assert response.json()["error"]["code"] == "authentication_required"


@pytest.mark.parametrize(
    ("path", "rows", "expected"),
    [
        ("report", [], 404),
        ("report", [{"state": "reviewing"}], 409),
        ("review-coaching", [], 404),
        ("review-coaching", [{"review_submitted_at": None}], 409),
    ],
)
def test_feedback_checks_owner_and_lifecycle_before_private_reads(path, rows, expected):
    def upstream(request):
        if request.url.path == "/auth/v1/user":
            assert request.headers["authorization"] == "Bearer fixture-student"
            return httpx.Response(200, json={"id": str(USER)})
        assert request.url.path == "/rest/v1/attempts"
        assert request.url.params["user_id"] == f"eq.{USER}"
        assert request.url.params["id"] == f"eq.{ATTEMPT}"
        return httpx.Response(200, json=rows)

    settings = Settings(
        _env_file=None,
        supabase_url="https://fixture.example",
        supabase_publishable_key="fixture-public",
        supabase_secret_key="fixture-server",
    )
    app = create_app(settings)
    with TestClient(app) as api:
        mock = httpx.AsyncClient(transport=httpx.MockTransport(upstream))
        app.state.services.http = mock
        try:
            response = api.get(
                f"/api/v1/attempts/{ATTEMPT}/{path}",
                headers={"Authorization": "Bearer fixture-student"},
            )
            assert response.status_code == expected
            assert set(response.json()) == {"error"}
        finally:
            api.portal.call(mock.aclose)


def test_saved_setup_and_cached_matches_resume_without_generation_or_private_fields():
    job, course, responsibility, key, generation = (str(UUID(int=i)) for i in range(3, 8))

    def upstream(request):
        assert request.method == "GET"
        if request.url.path == "/auth/v1/user":
            return httpx.Response(200, json={"id": str(USER)})
        assert request.url.params["user_id"] == f"eq.{USER}"
        table = request.url.path.split("/")[-1]
        assert "trace" not in request.url.params["select"]
        if table == "student_workspaces":
            return httpx.Response(
                200,
                json=[
                    {
                        "cursor_data": {
                            "job": job,
                            "course": course,
                            "contribution": "Synthetic self-report",
                            "selection": {
                                "job_id": job,
                                "coursework_id": course,
                                "responsibility_id": responsibility,
                                "idempotency_key": key,
                            },
                        }
                    }
                ],
            )
        if table == "challenge_generations":
            assert request.url.params["idempotency_key"] == f"eq.{key}"
            return httpx.Response(
                200,
                json=[
                    {
                        "id": generation,
                        "state": "verified",
                        "failure_code": None,
                    }
                ],
            )
        if table == "attempts":
            assert request.url.params["challenge_id"] == f"eq.{generation}"
            return httpx.Response(200, json=[{"id": str(ATTEMPT)}])
        assert table == "coursework_matches"
        assert request.url.params["job_id"] == f"eq.{job}"
        assert request.url.params["coursework_id"] == f"eq.{course}"
        return httpx.Response(200, json=[])

    settings = Settings(
        _env_file=None,
        supabase_url="https://fixture.example",
        supabase_publishable_key="fixture-public",
        supabase_secret_key="fixture-server",
    )
    app = create_app(settings)
    with TestClient(app) as api:
        mock = httpx.AsyncClient(transport=httpx.MockTransport(upstream))
        app.state.services.http = mock
        auth = {"Authorization": "Bearer fixture-student"}
        try:
            resume = api.get("/api/v1/experience-cursor", headers=auth)
            assert resume.status_code == 200
            assert resume.json()["challenge"] == {
                "id": generation,
                "state": "verified",
                "error_code": None,
            }
            assert resume.json()["attempt"] == str(ATTEMPT)
            assert resume.json()["contribution"] == "Synthetic self-report"
            cache = api.get(
                "/api/v1/matches",
                params={"job_id": job, "coursework_id": course},
                headers=auth,
            )
            assert cache.status_code == 200 and cache.json() is None
        finally:
            api.portal.call(mock.aclose)
