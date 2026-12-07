import json

import httpx
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app

OWNER = "00000000-0000-4000-8000-000000000001"
OTHER = "00000000-0000-4000-8000-000000000002"
RECORD = "00000000-0000-4000-8000-000000000003"
SOURCE = "An archived class survey received 60 responses."
DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"


def test_upload_extracts_stores_and_retrieves_only_for_verified_owner(monkeypatch):
    records = {}
    originals = {}

    async def parse(_self, stage, _instruction, payload, schema, **_kwargs):
        assert stage == "coursework_context"
        assert payload["sources"][0]["text"] == SOURCE
        fact = {
            "text": "The survey received 60 responses.",
            "evidence": [{"segment_id": "course-1", "quote": SOURCE}],
        }
        return schema(
            topic="Class survey",
            discipline_estimate=None,
            objective=None,
            methodology=[],
            findings=[fact],
            quantitative_observations=[fact],
            assumptions=[],
            limitations=[],
            transferable_knowledge=[],
        )

    monkeypatch.setattr("app.services.ai.AI.parse", parse)

    def fixture_transport(request):
        path = request.url.path
        if path == "/auth/v1/user":
            owner = OWNER if request.headers["Authorization"] == "Bearer fixture-A" else OTHER
            return httpx.Response(200, json={"id": owner})
        if path.startswith("/storage/v1/object/coursework/"):
            assert f"/{OWNER}/" in path
            originals[path] = request.content
            return httpx.Response(200, json={"Key": path})
        if path == "/rest/v1/coursework":
            if request.method == "POST":
                record = {"id": RECORD, **json.loads(request.content)}
                records[RECORD] = record
                return httpx.Response(201, json=[record])
            owner = request.url.params["user_id"]
            return httpx.Response(
                200, json=[value for value in records.values() if f"eq.{value['user_id']}" == owner]
            )
        raise AssertionError("Unexpected fixture request")

    config = Settings(
        _env_file=None,
        supabase_url="https://fixture.example",
        supabase_publishable_key="fixture-publishable",
        supabase_secret_key="fixture-server",
    )
    app = create_app(config)
    headers = {"Authorization": "Bearer fixture-A", "Content-Type": "text/plain"}
    upload = "/api/v1/coursework/upload?title=Fixture"
    with TestClient(app) as client:
        mock = httpx.AsyncClient(transport=httpx.MockTransport(fixture_transport))
        app.state.services.http = mock
        try:
            invalid = client.post(upload, content=b"bad", headers={**headers, "Content-Type": DOCX})
            assert invalid.status_code == 422
            assert not originals and not records

            response = client.post(upload, content=SOURCE.encode(), headers=headers)
            assert response.status_code == 201, response.json()
            assert response.json()["segments"][0]["text"] == SOURCE
            assert list(originals.values()) == [SOURCE.encode()]
            assert records[RECORD]["extraction_status"] == "processed"

            path = f"/api/v1/coursework/{RECORD}"
            assert client.get(path, headers=headers).json() == response.json()
            other = client.get(path, headers={"Authorization": "Bearer fixture-B"})
            assert other.status_code == 404
        finally:
            client.portal.call(mock.aclose)
