from typing import Annotated, Literal
from uuid import UUID

from pydantic import Field, HttpUrl, StringConstraints

from app.schemas.public import AttemptState, Confidence, Contract, LongText, ShortText

Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=30, max_length=50000)]
AssignmentText = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=360)
]
Classification = Literal["ai_capable", "ai_assisted", "human_led", "uncertain"]


class Segment(Contract):
    id: str
    location: str
    text: str


class Citation(Contract):
    segment_id: str
    quote: str = Field(min_length=8, max_length=600)


class JobInput(Contract):
    posting_text: Text
    source_url: HttpUrl | None = None
    title: ShortText | None = None
    organisation: ShortText | None = None
    discipline: ShortText | None = None
    education_level: ShortText | None = None


class CitedFact(Contract):
    text: ShortText
    evidence: list[Citation] = Field(min_length=1, max_length=4)


class ResponsibilityEstimate(Contract):
    responsibility: CitedFact
    classification: Classification
    rationale: LongText
    limitations: LongText
    human_judgement: LongText
    student_explanation: LongText
    competencies: list[ShortText] = Field(max_length=5)
    display_title: ShortText | None = None
    workplace_example: AssignmentText | None = None


class JobExtraction(Contract):
    title: CitedFact | None
    organisation: CitedFact | None
    industry_estimate: ShortText | None
    summary: LongText
    required_skills: list[CitedFact] = Field(max_length=20)
    preferred_skills: list[CitedFact] = Field(max_length=20)
    stated_deliverables: list[CitedFact] = Field(max_length=20)
    education_requirements: list[CitedFact] = Field(default_factory=list, max_length=8)
    responsibilities: list[ResponsibilityEstimate] = Field(min_length=1, max_length=12)


class JobRecord(Contract):
    id: UUID
    posted: JobInput
    analysis: JobExtraction
    responsibility_ids: list[UUID]
    framework: str
    classification_notice: str


class TextCoursework(Contract):
    title: ShortText
    text: Text


class AcademicContext(Contract):
    topic: ShortText
    discipline_estimate: ShortText | None
    objective: CitedFact | None
    methodology: list[CitedFact] = Field(max_length=12)
    findings: list[CitedFact] = Field(max_length=20)
    quantitative_observations: list[CitedFact] = Field(max_length=20)
    assumptions: list[CitedFact] = Field(max_length=12)
    limitations: list[CitedFact] = Field(max_length=12)
    transferable_knowledge: list[CitedFact] = Field(max_length=12)
    project_overview: ShortText | None = None
    project_claims: list[CitedFact] = Field(default_factory=list, max_length=8)
    individual_contribution: list[CitedFact] = Field(default_factory=list, max_length=4)
    evidence_gaps: list[ShortText] = Field(default_factory=list, max_length=5)


class CourseworkRecord(Contract):
    id: UUID
    title: ShortText
    content_hash: str
    status: Literal["processed"]
    media_type: str
    segments: list[Segment]
    context: AcademicContext


class MatchInput(Contract):
    job_id: UUID
    coursework_id: UUID


class Candidate(Contract):
    responsibility_id: UUID
    suitability: Literal["strong", "partial", "insufficient"]
    evidence: list[Citation] = Field(max_length=6)
    transferable_knowledge: list[ShortText] = Field(max_length=8)
    potential_task: AssignmentText | None
    deliverable: ShortText | None
    missing_information: list[ShortText] = Field(max_length=8)
    explanation: LongText
    assignment_title: ShortText | None = None
    existing_evidence: AssignmentText | None = None
    decision: AssignmentText | None = None
    learning_goal: AssignmentText | None = None
    knowledge_transfer: AssignmentText | None = None
    practice_feasibility: Literal["feasible", "feasible_with_limits", "unavailable"] | None = None

    @property
    def can_practice(self) -> bool:
        return (
            self.practice_feasibility != "unavailable"
            if self.practice_feasibility
            else self.suitability != "insufficient"
        )


class Matches(Contract):
    version: Literal[2, 3] | None = None
    candidates: list[Candidate] = Field(min_length=1, max_length=12)


class ChallengeInput(MatchInput):
    responsibility_id: UUID
    idempotency_key: UUID
    classification_override: Classification | None = None


class Brief(Contract):
    title: ShortText
    scenario: LongText
    supervisor_brief: LongText
    decision: AssignmentText | None = None
    objective: LongText
    audience: ShortText
    deliverable: ShortText
    constraints: list[ShortText] = Field(min_length=1, max_length=10)
    evidence: list[Citation] = Field(min_length=1, max_length=12)
    reasoning_questions: list[ShortText] = Field(min_length=2, max_length=8)
    completion_criteria: list[ShortText] = Field(min_length=2, max_length=8)
    simulated_resources: list[ShortText] = Field(default_factory=list, max_length=4)


class ChallengeStatus(Contract):
    id: UUID
    state: Literal["generating", "verified", "failed"]
    error_code: str | None = None


class Reasoning(Contract):
    understanding: LongText
    approach: LongText
    evidence: LongText
    risks: LongText
    confidence: Confidence


class AttemptResult(Contract):
    id: UUID
    challenge_id: UUID
    state: AttemptState


class Statement(Contract):
    section: ShortText
    text: LongText
    evidence: list[Citation] = Field(min_length=1, max_length=4)


class VisibleStatement(Statement):
    id: UUID


class DraftResult(Contract):
    statements: list[VisibleStatement] = Field(min_length=5, max_length=12)
