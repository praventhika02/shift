"""Run a small live evaluation with a dedicated test account and synthetic source samples."""

import json
import os
from pathlib import Path
from time import perf_counter
from uuid import uuid4

import httpx

from app.core.config import Settings
from app.services.ai_providers import configured_provider


def main() -> None:
    config = Settings()
    token = os.getenv("SHIFT_EVAL_ACCESS_TOKEN")
    provider = configured_provider(config)
    if not (token and config.supabase_url and config.supabase_secret_key and provider):
        raise SystemExit("Configure the API .env and set SHIFT_EVAL_ACCESS_TOKEN for a test user.")
    secret = config.supabase_secret_key.get_secret_value()
    database_headers = {"apikey": secret}
    if secret.startswith("eyJ"):
        database_headers["Authorization"] = f"Bearer {secret}"
    samples = json.loads(Path("tests/fixtures/discipline_samples.json").read_text(encoding="utf-8"))
    origin = os.getenv("SHIFT_EVAL_API", "http://localhost:8000").rstrip("/")
    with (
        httpx.Client(
            base_url=f"{origin}/api/v1/",
            headers={"Authorization": f"Bearer {token}"},
            timeout=780,
        ) as api,
        httpx.Client(
            base_url=f"{str(config.supabase_url).rstrip('/')}/rest/v1/",
            headers=database_headers,
            timeout=10,
        ) as database,
    ):
        owner = call(api, "GET", "me")["id"]
        call(api, "GET", "readiness")
        for sample in samples[:2]:
            start = perf_counter()
            job = call(
                api,
                "POST",
                "job-analyses",
                {
                    "posting_text": sample["job"],
                    "discipline": sample["discipline"],
                },
            )
            course = call(
                api,
                "POST",
                "coursework/text",
                {
                    "title": f"Synthetic evaluation - {sample['discipline']}",
                    "text": sample["course"],
                },
            )
            matches = call(
                api, "POST", "matches", {"job_id": job["id"], "coursework_id": course["id"]}
            )
            suitable = next(
                (
                    item
                    for item in matches["candidates"]
                    if item["suitability"] in {"strong", "partial"}
                ),
                None,
            )
            if suitable is None:
                print(json.dumps({"discipline": sample["discipline"], "result": "insufficient"}))
                continue
            status = call(
                api,
                "POST",
                "challenges",
                {
                    "job_id": job["id"],
                    "coursework_id": course["id"],
                    "responsibility_id": suitable["responsibility_id"],
                    "idempotency_key": str(uuid4()),
                },
            )
            challenge_id = status["id"]
            summary = {
                "discipline": sample["discipline"],
                "challenge_id": challenge_id,
                "input_characters": {
                    "job": len(sample["job"]),
                    "coursework": len(sample["course"]),
                },
                "result": status["state"],
                "failure_code": status["error_code"],
            }
            traces = []
            for table, filters in (
                ("job_analyses", {"id": f"eq.{job['id']}"}),
                ("coursework", {"id": f"eq.{course['id']}"}),
                (
                    "coursework_matches",
                    {"job_id": f"eq.{job['id']}", "coursework_id": f"eq.{course['id']}"},
                ),
                ("challenge_generations", {"id": f"eq.{challenge_id}"}),
            ):
                field = "diagnostics" if table == "challenge_generations" else "ai_trace"
                traces += call(
                    database,
                    "GET",
                    table,
                    params={
                        "select": field,
                        "user_id": f"eq.{owner}",
                        **filters,
                    },
                )[0][field]
            summary["model_calls"] = traces
            summary["generation_rounds"] = sum("quality_gate" in trace for trace in traces)
            if status["state"] == "verified":
                brief = call(api, "GET", f"challenges/{challenge_id}/brief")
                attempt = call(api, "POST", f"challenges/{challenge_id}/attempts")
                before = api.get(f"attempts/{attempt['id']}/draft")
                assert before.status_code == 409, "Draft gate failed"
                call(
                    api,
                    "POST",
                    f"attempts/{attempt['id']}/reasoning",
                    {
                        "understanding": "Summarise evidence for the intended audience.",
                        "approach": "Compare the source records and preserve qualifications.",
                        "evidence": "Read the cited observations and verify the denominators.",
                        "risks": "The sample might not represent a larger population.",
                        "confidence": 50,
                    },
                )
                shown = call(api, "GET", f"attempts/{attempt['id']}/draft")
                private = call(
                    database,
                    "GET",
                    "challenge_keys",
                    params={
                        "select": "answer_key",
                        "user_id": f"eq.{owner}",
                        "challenge_id": f"eq.{challenge_id}",
                    },
                )[0]["answer_key"]
                summary.update(
                    task=brief["objective"],
                    planted_errors=len(private["errors"]),
                    valid_statements=len(shown["statements"]) - len(private["errors"]),
                    verification=private["verification"],
                )
            summary["elapsed_seconds"] = round(perf_counter() - start, 2)
            print(json.dumps(summary, ensure_ascii=True))


def call(client: httpx.Client, method: str, path: str, body: dict | None = None, **kwargs):
    response = client.request(method, path, json=body, **kwargs)
    if not response.is_success:
        raise SystemExit(f"{method} {path} returned HTTP {response.status_code}.")
    return response.json()


if __name__ == "__main__":
    main()
