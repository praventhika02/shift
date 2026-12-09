from typing import Literal
from uuid import UUID

from pydantic import Field

from app.schemas.public import Contract, LongText, ReviewDecision
from app.schemas.workflow import (
    Brief,
    ChallengeInput,
    ChallengeStatus,
    Citation,
    Reasoning,
    Segment,
    VisibleStatement,
)


class Judgment(Contract):
    statement_id: UUID
    mistaken: bool
    flagged: bool
    confidence: int
    decision_correct: bool


class Metrics(Contract):
    mistakes: int
    detected: int
    missed: int
    false_alarms: int
    correct_accepted: int
    detection_rate: float | None
    false_alarm_rate: float | None
    mean_confidence: float | None
    accuracy: float | None
    judgments: list[Judgment]


class StatementFeedback(Contract):
    statement_id: UUID
    explanation_quality: Literal["supported", "partial", "unsupported", "uncertain"]
    correction_quality: Literal["accurate", "partial", "inaccurate", "not_provided"]
    feedback: LongText
    evidence: list[Citation] = Field(min_length=1, max_length=3)


class ModelStatementFeedback(StatementFeedback):
    reasoning_excerpt: LongText | None = None


class ReviewCoachingItem(Contract):
    statement_id: UUID
    statement: LongText
    decision: ReviewDecision
    judgment: Judgment
    consequence: str
    reasoning_anchor: bool | None = None
    next_action: str
    evidence: list[Citation]


class ReviewCoaching(Contract):
    metrics: Metrics
    items: list[ReviewCoachingItem]


class DeliverableFeedback(Contract):
    factual_accuracy: LongText
    completeness: LongText
    applied_coaching: LongText | None = None
    unsupported_claims: LongText
    limitations: LongText
    audience: LongText
    evidence: list[Citation] = Field(min_length=1, max_length=4)


class HandoverFeedback(Contract):
    professional_understanding: LongText | None = None
    clarity: LongText
    structure: LongText
    conciseness: LongText
    evidence_use: LongText
    professional_relevance: LongText
    limitations: LongText
    evidence: list[Citation] = Field(max_length=4)


class Coaching(Contract):
    statements: list[StatementFeedback]
    independent_reasoning: LongText
    deliverable: DeliverableFeedback
    handover: HandoverFeedback
    improvements: list[LongText] = Field(min_length=1, max_length=4)
    practice: list[LongText] = Field(min_length=1, max_length=3)


class ModelCoaching(Coaching):
    statements: list[ModelStatementFeedback]


class Experience(Contract):
    id: UUID
    challenge_id: UUID
    state: Literal["briefed", "reviewing", "review_finalised", "completed"]
    brief: Brief
    coursework_title: str
    role: str
    evidence: list[Segment]
    review_submitted: bool
    handover_submitted: bool
    decisions: list[ReviewDecision]
    deliverable: str | None
    handover: str | None
    handover_followup: str | None = None


class Report(Contract):
    experience: Experience
    initial_reasoning: Reasoning
    draft: list[VisibleStatement]
    metrics: Metrics
    feedback: Coaching


class WorkspaceCursor(Contract):
    job: UUID | None = None
    course: UUID | None = None
    selection: ChallengeInput | None = None
    contribution: str | None = Field(default=None, max_length=1000)


class WorkspaceResume(WorkspaceCursor):
    challenge: ChallengeStatus | None = None
    attempt: UUID | None = None
