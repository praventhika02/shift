from uuid import uuid4

import pytest
from pydantic import ValidationError

from app.schemas.private import PrivateAnswerKey
from app.schemas.public import Attempt, DraftStatement, WorkplaceChallenge


def test_draft_statement_rejects_private_payload():
    with pytest.raises(ValidationError):
        DraftStatement(id=uuid4(), text="Fixture statement", explanation="Fixture answer")


def test_public_schema_has_no_embedded_draft_or_key():
    for schema in (WorkplaceChallenge, Attempt):
        assert not {"draft", "answer_key", "planted_errors"} & schema.model_fields.keys()


def test_key_requires_planted_errors_with_evidence():
    with pytest.raises(ValidationError):
        PrivateAnswerKey(challenge_id=uuid4(), planted_errors=[{
            "statement_id": uuid4(), "correction": "Test", "explanation": "Test", "sources": [],
        }])
