from types import SimpleNamespace
from uuid import UUID

import anyio
import pytest

from app.core.errors import ApiError
from app.schemas.public import ReviewDecision
from app.schemas.workflow import DraftResult, Reasoning
from app.services.judgement import assess, measure


def decision(number, action, confidence=80, correction=None):
    return ReviewDecision(
        statement_id=UUID(int=number),
        action=action,
        reasoning="Synthetic reasoning",
        confidence=confidence,
        correction=correction,
    )


def test_measures_detected_missed_and_false_alarm_separately_from_correction():
    review = [
        decision(1, "modify", 90, "A supported alternative"),
        decision(2, "accept", 70),
        decision(3, "reject", 60),
        decision(4, "accept", 80),
    ]
    result = measure(review, {item.statement_id for item in review}, {UUID(int=1), UUID(int=2)})
    assert (result.detected, result.missed, result.false_alarms, result.correct_accepted) == (
        1,
        1,
        1,
        1,
    )
    assert (result.detection_rate, result.false_alarm_rate, result.accuracy) == (0.5, 0.5, 0.5)
    assert result.mean_confidence == 75
    assert [item.decision_correct for item in result.judgments] == [True, False, False, True]


def test_handles_zero_denominators_and_preserves_individual_confidence():
    accepted = decision(1, "accept", 65)
    result = measure([accepted], {accepted.statement_id}, set())
    assert result.detection_rate is None
    assert result.false_alarm_rate == 0
    assert result.judgments[0].confidence == 65
    result = measure([], set(), set())
    assert result.detection_rate is result.false_alarm_rate is result.accuracy is None


def test_refuses_duplicate_or_missing_decisions():
    accepted = decision(1, "accept")
    with pytest.raises(ApiError, match="review_invalid"):
        measure([accepted, accepted], {UUID(int=1), UUID(int=2)}, {UUID(int=1)})


@pytest.mark.parametrize(
    ("code", "expected_calls"),
    [("ai_incomplete", 2), ("feedback_evidence_invalid", 2), ("ai_quota_exhausted", 1)],
)
def test_assessment_retries_only_repairable_responses(monkeypatch, code, expected_calls):
    reviewed = decision(1, "reject")
    current = SimpleNamespace(
        decisions=[reviewed],
        brief=SimpleNamespace(evidence=[], model_dump=lambda **_: {}),
        deliverable="Synthetic deliverable",
        handover="Synthetic handover",
        handover_followup="Which fact would change this decision?",
    )
    draft = DraftResult(
        statements=[
            {
                "id": reviewed.statement_id,
                "section": "Results",
                "text": "Synthetic statement",
                "evidence": [{"segment_id": "course-1", "quote": "Synthetic excerpt"}],
            }
        ]
        * 5
    )
    statements = [
        item.model_copy(update={"id": UUID(int=index)})
        for index, item in enumerate(
            draft.statements,
            1,
        )
    ]
    draft = DraftResult(statements=statements)
    current.decisions = [decision(index, "reject") for index in range(1, 6)]
    initial = Reasoning(
        understanding="Synthetic topic",
        approach="Check the text",
        evidence="Excerpt",
        risks="Limited scope",
        confidence=90,
    )
    key = {"errors": [{"statement_id": str(reviewed.statement_id), "expected_correction": "Text"}]}
    rounds = []

    async def response(_ai, instruction, *_args):
        rounds.append(instruction)
        raise ApiError(422, code, "Synthetic provider failure")

    monkeypatch.setattr("app.services.judgement.generate_coaching", response)
    ai = SimpleNamespace(settings=SimpleNamespace(ai_provider="gemini"))
    with pytest.raises(ApiError) as raised:
        anyio.run(assess, ai, current, draft, key, initial, [])
    assert raised.value.code == code
    assert len(rounds) == expected_calls
    if expected_calls == 2:
        assert "Correct the previous invalid response" in rounds[1]
