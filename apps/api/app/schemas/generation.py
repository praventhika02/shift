from typing import Literal
from uuid import UUID

from pydantic import Field

from app.schemas.public import Contract, LongText, ShortText
from app.schemas.workflow import Brief, Citation, Statement


class GroundedDraft(Contract):
    brief: Brief
    statements: list[Statement] = Field(min_length=5, max_length=12)


class Calculation(Contract):
    operation: Literal["percentage", "percent_change", "unit_conversion"]
    first: str
    second: str
    correct_value: str
    wrong_value: str


class ErrorProposal(Contract):
    statement_id: UUID
    category: Literal[
        "generalisation",
        "numerical",
        "contradiction",
        "unit_conversion",
        "causation",
        "constraint",
        "limitation",
        "certainty",
        "comparison",
        "omission",
    ]
    replacement: LongText
    evidence: list[Citation] = Field(min_length=1, max_length=4)
    explanation: LongText
    expected_correction: LongText
    alternatives: list[ShortText] = Field(max_length=4)
    calculation: Calculation | None


class ErrorBatch(Contract):
    errors: list[ErrorProposal] = Field(max_length=4)


class ErrorVerdict(Contract):
    statement_id: UUID
    incorrect: bool
    evidence_supports_correction: bool
    unambiguous: bool


class Verification(Contract):
    errors: list[ErrorVerdict]
    valid_statement_ids: list[UUID]
    unsupported_statement_ids: list[UUID]
    achievable: bool
    coherent: bool
    discipline_appropriate: bool
    safe_educational_task: bool
