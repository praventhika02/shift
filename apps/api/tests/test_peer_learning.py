from uuid import UUID

import pymupdf
import pytest

from app.core.errors import ApiError
from app.routers.peer import Brief, Feedback, generate_task, is_grounded
from app.services.peer_export import growth_pdf


def test_mission_requires_source_evidence_and_practical_decision():
    brief = Brief(
        title="Select a stock-order strategy",
        decision="Which order size best balances shortages and holding costs?",
        feedback_excerpt="Which order size would control costs?",
        project_excerpt="The forecast was 120 units.",
        learning_objective="Interpret a forecast as an operational input",
        capability="Trade-off reasoning",
        context="The simulated store manager needs an order recommendation.",
        instructions=["Compare two order quantities.", "Explain what would change your choice."],
        inputs=["Forecast", "Current stock"],
        constraints=[],
        deliverable="A short decision memo",
        criteria=["State the recommendation.", "Explain one risk with a source figure."],
        assumptions=[],
        practice_data=[],
        effort_minutes=30,
    )
    project = {"description": "The forecast was 120 units. Stock on hand was 40."}
    human = "Which order size would control costs? Explain the risks as well."
    assert is_grounded(brief, project, human)
    assert not is_grounded(
        brief.model_copy(update={"decision": "Summarise the project"}), project, human
    )
    assert not is_grounded(brief, project, "An unrelated response")
    assert not is_grounded(brief, {"description": "The forecast was not recorded."}, human)


def test_pdf_contains_authored_text_and_provenance():
    data = growth_pdf(
        [
            ("Human peer feedback", "Compare the costs."),
            ("Student-authored work", "Check stock < 120 before ordering."),
        ]
    )
    with pymupdf.open(stream=data, filetype="pdf") as document:
        content = "\n".join(page.get_text() for page in document)
    assert "Human peer feedback" in content
    assert "Check stock < 120 before ordering." in content


@pytest.mark.anyio
async def test_feedback_task_retries_a_schema_failure_in_the_same_lease():
    class Store:
        writes = []

        async def rpc(self, operation, *, p_action, p_data):
            assert operation == "peer"
            self.writes.append((p_action, p_data))
            if p_action == "task_claim":
                return {
                    "id": "task",
                    "lease": "lease",
                    "claimed": True,
                    "project_id": "project",
                    "feedback_id": "feedback",
                    "project": {"description": "The forecast was 120 units."},
                    "feedback": "Which order size would control costs?",
                }
            return {"ok": True}

    class Provider:
        calls = 0

        async def parse(self, stage, instruction, payload, schema):
            self.calls += 1
            if self.calls == 1:
                raise ApiError(422, "ai_incomplete", "Schema rejected a field.")
            assert "shorter fields" in instruction
            return schema(
                title="Choose an order size",
                decision="Which order size is most suitable?",
                feedback_excerpt="Which order size would control costs?",
                project_excerpt="The forecast was 120 units.",
                learning_objective="Weigh ordering trade-offs",
                capability="Stock planning",
                context="Decide which order size to recommend.",
                instructions=["Compare costs.", "Justify the trade-off."],
                inputs=["Demand forecast"],
                constraints=[],
                deliverable="A decision memo",
                criteria=["State a decision.", "Explain relevant evidence."],
                assumptions=[],
                practice_data=[],
                effort_minutes=25,
            )

    store, ai = Store(), Provider()
    result = await generate_task(
        Feedback(exchange_id=UUID(int=1), message_id=UUID(int=2)), store, ai
    )
    assert result["status"] == "ready"
    assert ai.calls == 2
    assert [action for action, _ in store.writes] == ["task_claim", "task_finish"]
    assert store.writes[-1][1]["lease"] == "lease"
