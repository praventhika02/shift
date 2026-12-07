from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

Confidence = Annotated[int, Field(strict=True, ge=0, le=100)]
ShortText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=250)]
LongText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=12000)]
CourseworkMedia = Literal[
    "application/pdf",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "text/plain",
]
AttemptState = Literal["briefed", "reviewing", "review_finalised", "completed"]


class Contract(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Profile(Contract):
    id: UUID
    display_name: Annotated[ShortText, Field(max_length=100)]
    education_level: Annotated[ShortText, Field(max_length=100)]
    academic_discipline: Annotated[ShortText, Field(max_length=120)]
    career_interests: Annotated[LongText, Field(max_length=500)]


class Responsibility(Contract):
    description: LongText
    classification: Literal["potentially_ai_capable", "ai_assisted", "human_led"]
    rationale: LongText


class JobAnalysis(Contract):
    id: UUID
    responsibilities: list[Responsibility]
    requirements: list[LongText]
    workplace_expectations: list[LongText]
    classification_basis: Literal["ai_generated_estimate"] = "ai_generated_estimate"


class Coursework(Contract):
    id: UUID
    title: ShortText
    media_type: CourseworkMedia
    size_bytes: int = Field(gt=0, le=10_485_760)
    created_at: datetime


class WorkplaceChallenge(Contract):
    id: UUID
    job_analysis_id: UUID
    coursework_id: UUID
    title: ShortText
    supervisor_brief: LongText
    state: Literal["pending_verification", "ready", "rejected"]


class DraftStatement(Contract):
    id: UUID
    text: LongText


class WorkplaceDraft(Contract):
    challenge_id: UUID
    statements: list[DraftStatement] = Field(min_length=1)


class Attempt(Contract):
    id: UUID
    challenge_id: UUID
    state: AttemptState
    created_at: datetime


class InitialReasoning(Contract):
    reasoning: LongText
    confidence: Confidence


class ReviewDecision(Contract):
    statement_id: UUID
    action: Literal["accept", "modify", "reject"]
    reasoning: LongText
    confidence: Confidence
    correction: LongText | None = None

    @model_validator(mode="after")
    def validate_correction(self) -> "ReviewDecision":
        if (self.action == "modify") != (self.correction is not None):
            raise ValueError("A correction is required for a modify decision only")
        return self


class Deliverable(Contract):
    content: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40000)
    ]


class Handover(Contract):
    written_summary: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=20000)
    ]
    transcript: str | None = Field(default=None, max_length=40000)


class AssessmentMetrics(Contract):
    planted_errors: int = Field(ge=0)
    detected_errors: int = Field(ge=0)
    correct_statements: int = Field(ge=0)
    false_alarms: int = Field(ge=0)
    calibration_loss: float | None = Field(ge=0, le=1)


class Feedback(Contract):
    understanding: LongText
    factual_accuracy: LongText
    evidence_use: LongText
    reasoning: LongText
    communication: LongText
    recommendations: list[LongText]


class Assessment(Contract):
    attempt_id: UUID
    metrics: AssessmentMetrics
    feedback: Feedback
