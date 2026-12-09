from types import SimpleNamespace
from uuid import UUID, uuid5

import anyio
import pytest
from pydantic import ValidationError

from app.core.errors import ApiError
from app.schemas.generation import ChallengeCandidate, ErrorProposal, Verification
from app.schemas.workflow import DraftResult, ResponsibilityEstimate, Segment
from app.services.challenge import generate, verify_calculation
from app.services.evidence import QualityError

CHALLENGE = UUID("00000000-0000-4000-8000-000000000001")
IDS = [uuid5(CHALLENGE, str(i)) for i in range(5)]
QUOTE = "24 of 60 respondents chose email."
SOURCE = [Segment(id="course-1", location="Paragraph 1", text=QUOTE)]
CITE = {"segment_id": "course-1", "quote": QUOTE}
BRIEF = {
    "title": "Summarise a survey",
    "scenario": "Marketing coursework",
    "supervisor_brief": "Summarise results.",
    "objective": "Explain audience preference",
    "audience": "Supervisor",
    "deliverable": "Brief",
    "constraints": ["Use the survey only"],
    "evidence": [CITE],
    "reasoning_questions": ["What did the survey ask?", "What was the sample?"],
    "completion_criteria": ["Describe email preference", "Identify the limits"],
}
FIRST_ERROR = {
    "statement_id": IDS[0],
    "category": "numerical",
    "replacement": "50% chose email.",
    "evidence": [CITE],
    "explanation": "24 divided by 60 is 40%.",
    "expected_correction": "40% chose email.",
    "alternatives": [],
    "calculation": {
        "operation": "percentage",
        "first": "24",
        "second": "60",
        "correct_value": "40",
        "wrong_value": "50",
    },
}


class FixtureAI:
    def __init__(self, defect=None):
        self.settings = SimpleNamespace(challenge_rounds=2)
        self.events = []
        self.calls = []
        self.defect = defect

    async def parse(self, stage, instruction, payload, schema, *, verifier=False):
        self.calls.append(stage)
        if schema is ChallengeCandidate:
            statements = [
                "40% chose email.",
                "60 answered.",
                "24 chose email.",
                "The figures concern survey respondents.",
                "Email was a survey option.",
            ]
            first = {
                name: FIRST_ERROR[name]
                for name in ("category", "replacement", "explanation", "calculation")
            }
            first["position"] = 1
            second = {
                "position": 1 if self.defect == "duplicate" else 2,
                "category": "numerical" if self.defect == "discard" else "contradiction",
                "replacement": "70 answered.",
                "explanation": "The sample is 60.",
                "calculation": None,
            }
            citation = (
                {"segment_id": "missing", "quote": QUOTE} if self.defect == "citation" else CITE
            )
            return ChallengeCandidate(
                responsibility_id=None
                if self.defect == "wrong_responsibility"
                else payload["task_selection"].get("responsibility_id"),
                brief={**BRIEF, "deliverable": "Unrelated report"}
                if self.defect == "wrong_output"
                else BRIEF,
                statements=[
                    {"section": "Results", "text": item, "evidence": [citation]}
                    for item in statements
                ],
                mutations=[] if self.defect == "empty" else [first, second],
            )
        assert verifier and schema is Verification
        altered = 1 if self.defect == "discard" else 2
        return Verification(
            errors=[
                {
                    "statement_id": key,
                    "incorrect": True,
                    "evidence_supports_correction": True,
                    "unambiguous": self.defect != "ambiguous",
                }
                for key in IDS[:altered]
            ],
            valid_statement_ids=IDS[altered:],
            unsupported_statement_ids=IDS[3:4] if self.defect == "unsupported" else [],
            achievable=True,
            coherent=True,
            discipline_appropriate=True,
            safe_educational_task=True,
            matches_selected_assignment=self.defect != "wrong_scope",
        )


def test_valid_challenge_keeps_originals_and_answer_key_private():
    ai = FixtureAI()
    _, draft, key = anyio.run(generate, ai, CHALLENGE, {}, SOURCE)
    assert ai.calls == ["grounding", "verification"]
    assert len(draft) == 5 and len(key["errors"]) == 2
    assert draft[0]["text"] == "50% chose email."
    assert key["grounded_draft"][0]["text"] == "40% chose email."
    assert all("verification_status" not in item for item in draft)
    DraftResult(statements=draft)
    with pytest.raises(ValidationError):
        DraftResult(statements=[{**draft[0], "expected_correction": "Private"}, *draft[1:]])


def test_invalid_mutation_is_discarded_without_altering_the_clean_statement():
    ai = FixtureAI("discard")
    _, draft, key = anyio.run(generate, ai, CHALLENGE, {}, SOURCE)
    assert len(key["errors"]) == 1
    assert draft[1]["text"] == "60 answered."
    assert ai.events[-1]["discarded"] == [{"position": 2, "reason": "missing_calculation"}]


@pytest.mark.parametrize("defect", ["duplicate", "citation", "ambiguous", "unsupported", "empty"])
def test_fails_closed_after_two_generation_rounds(defect):
    ai = FixtureAI(defect)
    with pytest.raises(ApiError, match="422") as error:
        anyio.run(generate, ai, CHALLENGE, {}, SOURCE)
    assert error.value.code == "challenge_unverified"
    assert ai.calls.count("grounding") == 2


def test_deterministic_calculation_requires_actual_operands_and_correction():
    verify_calculation(ErrorProposal.model_validate(FIRST_ERROR), "40% chose email.")
    error = ErrorProposal.model_validate(
        {
            **FIRST_ERROR,
            "calculation": {**FIRST_ERROR["calculation"], "second": "80"},
        }
    )
    with pytest.raises(QualityError):
        verify_calculation(error, "40% chose email.")


def test_job_classification_is_schema_constrained():
    with pytest.raises(ValidationError) as error:
        ResponsibilityEstimate.model_validate({"classification": "replace_worker"})
    assert "classification" in str(error.value)


@pytest.mark.parametrize("defect", ["wrong_responsibility", "wrong_output", "wrong_scope"])
def test_wrong_assignment_never_publishes(defect):
    ai = FixtureAI(defect)
    context = {"responsibility_id": str(IDS[0]), "deliverable": BRIEF["deliverable"]}
    with pytest.raises(ApiError) as error:
        anyio.run(generate, ai, CHALLENGE, context, SOURCE)
    assert error.value.code == "challenge_unverified"
    assert ai.calls.count("grounding") == 2
    if defect != "wrong_scope":
        assert "verification" not in ai.calls
    else:
        assert ai.events[-1]["rejections"] == [{"reason": "assignment_mismatch"}]
