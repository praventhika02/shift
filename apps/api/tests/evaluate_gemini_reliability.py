"""Run real Gemini workflow calls with synthetic sources and temporary local test storage."""

import argparse
import asyncio
import json
import re
from pathlib import Path
from time import perf_counter
from uuid import uuid4

from app.core.config import Settings
from app.core.errors import ApiError
from app.schemas.generation import ChallengeCandidate
from app.schemas.workflow import JobInput
from app.services.ai import AI
from app.services.ai_providers import configured_models, configured_provider
from app.services.challenge import generate
from app.services.documents import TXT
from app.services.evidence import verify_references
from app.services.intelligence import analyse_job, ingest, match, source_segments


class EvaluationStore:
    owner = "synthetic-evaluation"

    async def profile(self):
        return {}

    async def find(self, *_args, **_filters):
        return None

    async def insert(self, _table, data, **_options):
        return {"id": str(uuid4()), **data}

    async def upload(self, *_args):
        pass


class EvaluationAI(AI):
    task: str | None = None

    async def parse(self, *args, **kwargs):
        result = await super().parse(*args, **kwargs)
        if isinstance(result, ChallengeCandidate):
            self.task = result.brief.objective
        return result


async def evaluate(settings, sample):
    ai = EvaluationAI(settings, str(uuid4()))
    store = EvaluationStore()
    report = {"discipline": sample["discipline"]}
    start = perf_counter()
    try:
        job = await analyse_job(
            store,
            ai,
            JobInput(
                posting_text=sample["job"],
                discipline=sample["discipline"],
            ),
        )
        report["job"] = {
            "title": job.analysis.title.text if job.analysis.title else None,
            "responsibilities": [
                item.responsibility.text for item in job.analysis.responsibilities
            ],
        }
        course = await ingest(store, ai, sample["course"].encode(), TXT, sample["discipline"])
        report["coursework_topic"] = course.context.topic
        matches = await match(store, ai, job, course)
        report["matches"] = [
            {
                "task": item.potential_task,
                "suitability": item.suitability,
                "practice_feasibility": item.practice_feasibility,
                "existing_evidence": item.existing_evidence,
            }
            for item in matches.candidates
        ]
        preferred = sample.get("preferred_responsibility")
        eligible = [item for item in matches.candidates if item.can_practice]
        if preferred:
            eligible = [
                item
                for item in eligible
                if re.search(
                    preferred,
                    job.analysis.responsibilities[
                        job.responsibility_ids.index(item.responsibility_id)
                    ].responsibility.text,
                    re.IGNORECASE,
                )
            ]
        candidate = next(
            (item for item in eligible if item.practice_feasibility == "feasible"),
            eligible[0] if eligible else None,
        )
        if candidate is None:
            report["result"] = "insufficient_match"
            return report
        responsibility = job.analysis.responsibilities[
            job.responsibility_ids.index(candidate.responsibility_id)
        ]
        wanted = {
            ref.segment_id
            for ref in [
                *candidate.evidence,
                *responsibility.responsibility.evidence,
            ]
        }
        sources = [
            item
            for item in [*course.segments, *source_segments(job.posted.posting_text)]
            if item.id in wanted
        ]
        brief, draft, key = await generate(
            ai,
            uuid4(),
            {
                "responsibility_id": str(candidate.responsibility_id),
                "responsibility": responsibility.responsibility.text,
                "assignment_title": candidate.assignment_title,
                "evidence_limits": candidate.missing_information,
                "task": candidate.potential_task,
                "deliverable": candidate.deliverable,
                "discipline": sample["discipline"],
            },
            sources,
        )
        verify_references(key, sources)
        report.update(
            result="verified",
            task=brief["objective"],
            draft_statements=len(draft),
            verified_mistakes=len(key["errors"]),
            exact_key_citations_checked=True,
        )
    except ApiError as exc:
        report.update(result=exc.code, task=ai.task)
    finally:
        calls = [event for event in ai.events if "stage" in event]
        report.update(
            total_ms=round((perf_counter() - start) * 1000),
            requests=len(calls),
            input_tokens=sum(event.get("input_tokens") or 0 for event in calls),
            output_tokens=sum(event.get("output_tokens") or 0 for event in calls),
            generation_ms=sum(
                event["latency_ms"] for event in calls if event["stage"] == "grounding"
            ),
            verification_ms=sum(
                event["latency_ms"] for event in calls if event["stage"] == "verification"
            ),
            trace=[
                {key: value for key, value in event.items() if key != "request_id"}
                for event in ai.events
            ],
        )
    return report


async def main():
    args = argparse.ArgumentParser()
    args.add_argument("--only", type=int, choices=range(1, 6), action="append")
    options = args.parse_args()
    settings = Settings()
    provider = configured_provider(settings)
    if settings.ai_provider != "gemini" or provider is None:
        raise SystemExit("Configure a Gemini Free Tier project before running the evaluation.")
    if not await provider.available(set(configured_models(settings))):
        raise SystemExit("The configured models do not support generateContent.")
    fixture = Path(__file__).parent / "fixtures" / "gemini_reliability.json"
    samples = json.loads(fixture.read_text(encoding="utf-8"))
    fridge = fixture.with_name("fridge_wizard_practice.json")
    samples.append(json.loads(fridge.read_text(encoding="utf-8")))
    all_verified = True
    for number, sample in enumerate(samples, 1):
        if options.only is not None and number not in options.only:
            continue
        report = await evaluate(settings, sample)
        print(json.dumps(report, ensure_ascii=True), flush=True)
        all_verified = all_verified and report["result"] == "verified"
        if report["result"] in {"ai_quota_exhausted", "ai_rate_limit"}:
            raise SystemExit("Gemini quota or rate limit stopped evaluation.")
    if not all_verified:
        raise SystemExit("At least one synthetic challenge did not verify.")


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except Exception as exc:
        raise SystemExit(f"Evaluation failed: {type(exc).__name__}.") from None
