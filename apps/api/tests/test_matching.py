from types import SimpleNamespace
from uuid import uuid4

import anyio

from app.schemas.workflow import Matches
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
