from typing import Literal
from uuid import UUID

from pydantic import Field

from app.schemas.public import Contract, LongText, ShortText


class SourceReference(Contract):
    source_id: UUID
    source_type: Literal["job_posting", "coursework"]
    location: ShortText
    excerpt: LongText


class PlantedError(Contract):
    statement_id: UUID
    correction: LongText
    explanation: LongText
    sources: list[SourceReference] = Field(min_length=1)


class PrivateAnswerKey(Contract):
    challenge_id: UUID
    planted_errors: list[PlantedError] = Field(min_length=1)
