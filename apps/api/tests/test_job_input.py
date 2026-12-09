import json

import httpx
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app

OWNER = "00000000-0000-4000-8000-000000000001"


def test_job_field_errors_and_duplicate_retries(monkeypatch):
    posting = "Junior analyst: review campaign survey findings and prepare a concise brief."
    calls = []
    records = {}

    async def parse(_self, stage, _instructions, _payload, schema, **_options):
        calls.append(stage)
        return schema(
            title=None,
            organisation=None,
            industry_estimate=None,
            summary="Review survey results.",
            required_skills=[],
            preferred_skills=[],
            stated_deliverables=[],
            responsibilities=[
                {
                    "responsibility": {
                        "text": "Review campaign survey findings",
                        "evidence": [{"segment_id": "job-1", "quote": posting}],
                    },
                    "classification": "ai_assisted",
                    "rationale": "Summarise survey evidence.",
                    "limitations": "Scope may be limited.",
                    "human_judgement": "Check the sample.",
                    "student_explanation": "Present findings clearly.",
                    "display_title": "Explain the findings",
                    "workplace_example": "In a practice meeting, explain one result and its limit.",
                    "competencies": [],
                }
            ],
        )

    def upstream(request):
        path = request.url.path
        if path == "/auth/v1/user":
            return httpx.Response(200, json={"id": OWNER})
        if path == "/rest/v1/profiles":
            return httpx.Response(200, json=[])
        assert path == "/rest/v1/job_analyses"
        if request.method == "GET":
            assert request.url.params["user_id"] == f"eq.{OWNER}"
            hit = records.get(request.url.params["id"].removeprefix("eq."))
            return httpx.Response(200, json=[hit] if hit else [])
        data = json.loads(request.content)
        assert request.url.params["on_conflict"] == "id"
        assert data["user_id"] == OWNER
        records[data["id"]] = data
        return httpx.Response(201, json=[data])

    monkeypatch.setattr("app.services.ai.AI.parse", parse)
    settings = Settings(
        _env_file=None,
        supabase_url="https://fixture.example",
        supabase_publishable_key="fixture-public",
        supabase_secret_key="fixture-server",
    )
    app = create_app(settings)
    auth = {"Authorization": "Bearer fixture-student"}
    with TestClient(app) as api:
        mock = httpx.AsyncClient(transport=httpx.MockTransport(upstream))
        app.state.services.http = mock
        try:
            malformed = api.post(
                "/api/v1/job-analyses",
                json={"posting_text": "short", "source_url": "ftp://x.test"},
                headers=auth,
            )
            assert malformed.status_code == 422
            assert set(malformed.json()["error"]["fields"]) == {"posting_text", "source_url"}
            assert "ftp://x.test" not in malformed.text
            assert not calls and not records
            inputs = {"posting_text": posting, "source_url": "https://example.test/job"}
            first = api.post("/api/v1/job-analyses", json=inputs, headers=auth)
            retry = api.post("/api/v1/job-analyses", json=inputs, headers=auth)
            assert first.status_code == retry.status_code == 201
            assert first.json() == retry.json()
            assert calls == ["job_analysis"] and len(records) == 1
        finally:
            api.portal.call(mock.aclose)
