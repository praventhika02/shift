import json
from pathlib import Path
from types import SimpleNamespace
from uuid import uuid4

import anyio
import pytest

from app.schemas.workflow import Matches, Segment
from app.services.intelligence import match


def test_unrelated_coursework_keeps_explanation_and_drops_artificial_task():
    responsibility = uuid4()
    job = SimpleNamespace(
        id=uuid4(),
        responsibility_ids=[responsibility],
        analysis=SimpleNamespace(
            responsibilities=[
                SimpleNamespace(
                    responsibility=SimpleNamespace(text="Prepare monthly sales reports.")
                )
            ]
        ),
    )
    course = SimpleNamespace(id=uuid4(), segments=[])

    class Store:
        async def find(self, _table, _fields, **_filters):
            return None

        async def insert(self, table, record, *, conflict):
            assert table == "coursework_matches"
            assert conflict == "user_id,job_id,coursework_id"
            assert record["candidates"]["candidates"][0]["potential_task"] is None
            return record

    class FixtureAI:
        events = []

        async def parse(self, *_args):
            return Matches(
                candidates=[
                    {
                        "responsibility_id": responsibility,
                        "suitability": "insufficient",
                        "practice_feasibility": "unavailable",
                        "existing_evidence": "An archive study.",
                        "evidence": [],
                        "transferable_knowledge": [],
                        "potential_task": "Force a match",
                        "deliverable": "Report",
                        "missing_information": ["Coursework using numerical data"],
                        "explanation": "The archive study does not support sales reporting.",
                    }
                ]
            )

    matches = anyio.run(match, Store(), FixtureAI(), job, course)
    candidate = matches.candidates[0]
    assert candidate.suitability == "insufficient"
    assert candidate.deliverable is None
    assert candidate.missing_information


@pytest.mark.parametrize(
    ("responsibility_text", "source", "assignment", "deliverable"),
    [
        (
            "Write technical design documentation",
            json.loads(
                (Path(__file__).parent / "fixtures/fridge_wizard_practice.json").read_text(
                    encoding="utf-8"
                )
            )["course"],
            "Specify how two described features should interact",
            "Technical specification with open questions",
        ),
        (
            "Write manufacturing inspection guidance",
            "A coursework prototype was examined under three different loads. "
            "Calibration details were not recorded.",
            "Propose checks and state what calibration details are needed",
            "Draft quality checklist",
        ),
        (
            "Prepare client recommendations",
            "A student compared buyer preferences from one local sample. "
            "No broader survey results were available.",
            "Write a provisional recommendation using the local survey",
            "Client memo with sampling caveat",
        ),
    ],
)
def test_coursework_can_support_practice_without_proving_prior_performance(
    responsibility_text, source, assignment, deliverable
):
    responsibility_id = uuid4()
    job = SimpleNamespace(
        id=uuid4(),
        responsibility_ids=[responsibility_id],
        analysis=SimpleNamespace(
            responsibilities=[
                SimpleNamespace(responsibility=SimpleNamespace(text=responsibility_text)),
            ]
        ),
    )
    course = SimpleNamespace(
        id=uuid4(),
        segments=[Segment(id="course-1", location="Synthetic excerpt", text=source)],
    )

    class Store:
        async def find(self, *_args, **_kwargs):
            return None

        async def insert(self, _table, record, **_kwargs):
            return record

    class FixtureAI:
        events = []

        async def parse(self, _stage, instructions, _context, schema):
            assert "need not have performed" in instructions
            return schema(
                candidates=[
                    {
                        "responsibility_id": responsibility_id,
                        "suitability": "insufficient",
                        "practice_feasibility": "feasible_with_limits",
                        "assignment_title": assignment,
                        "decision": "Which recommendation is supported by the supplied source?",
                        "learning_goal": "Distinguish an observation from a recommendation.",
                        "knowledge_transfer": "Use the documented observation as a starting point.",
                        "existing_evidence": "Source evidence supports planning.",
                        "potential_task": assignment,
                        "deliverable": deliverable,
                        "explanation": "Communicate clear evidence limits.",
                        "transferable_knowledge": ["Interpreting source material"],
                        "missing_information": ["Implementation or validation not shown"],
                        "evidence": [{"segment_id": "course-1", "quote": source.split(". ")[0]}],
                    }
                ]
            )

    output = anyio.run(match, Store(), FixtureAI(), job, course)
    assert output.version == 3
    assert output.candidates[0].can_practice
    assert output.candidates[0].deliverable == deliverable
