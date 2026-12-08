from uuid import UUID

from app.core.errors import ApiError
from app.schemas.experience import Coaching, Experience, Judgment, Metrics
from app.schemas.public import ReviewDecision
from app.schemas.workflow import DraftResult, Reasoning, Segment
from app.services.ai import AI
from app.services.evidence import (
    EXCERPT_INSTRUCTIONS,
    QualityError,
    bind_excerpts,
    source_excerpts,
    verify_references,
)


def measure(
    decisions: list[ReviewDecision], statement_ids: set[UUID], errors: set[UUID]
) -> Metrics:
    if (
        not errors <= statement_ids
        or len(decisions) != len(statement_ids)
        or {decision.statement_id for decision in decisions} != statement_ids
    ):
        raise ApiError(409, "review_invalid", "The saved review does not cover the draft.")
    judgments = []
    for decision in decisions:
        mistaken = decision.statement_id in errors
        flagged = decision.action != "accept"
        judgments.append(
            Judgment(
                statement_id=decision.statement_id,
                mistaken=mistaken,
                flagged=flagged,
                confidence=decision.confidence,
                decision_correct=mistaken == flagged,
            )
        )
    detected = sum(item.mistaken and item.flagged for item in judgments)
    false_alarms = sum(not item.mistaken and item.flagged for item in judgments)
    count = len(judgments)
    correct = count - len(errors)
    return Metrics(
        mistakes=len(errors),
        detected=detected,
        missed=len(errors) - detected,
        false_alarms=false_alarms,
        correct_accepted=correct - false_alarms,
        detection_rate=detected / len(errors) if errors else None,
        false_alarm_rate=false_alarms / correct if correct else None,
        mean_confidence=sum(item.confidence for item in judgments) / count if count else None,
        accuracy=(detected + correct - false_alarms) / count if count else None,
        judgments=judgments,
    )


async def assess(
    ai: AI,
    experience: Experience,
    draft: DraftResult,
    key: dict,
    initial: Reasoning,
    sources: list[Segment],
) -> tuple[Metrics, Coaching]:
    if ai.settings.ai_provider != "gemini":
        raise ApiError(503, "gemini_required", "Select Gemini to generate exercise feedback.")
    planted = key.get("errors", [])
    errors = {UUID(item["statement_id"]) for item in planted}
    if not errors or len(errors) != len(planted):
        raise ApiError(409, "assessment_unavailable", "The verified exercise key is incomplete.")
    metrics = measure(experience.decisions, {item.id for item in draft.statements}, errors)
    decisions = {item.statement_id: item for item in experience.decisions}
    referenced = {ref.segment_id for statement in draft.statements for ref in statement.evidence}
    referenced.update(ref.segment_id for ref in experience.brief.evidence)
    evidence = [item for item in sources if item.id.startswith("course-") or item.id in referenced]
    excerpts = source_excerpts(evidence)
    instruction = (
        "Coach the student's actual work in this simulated workplace exercise. The key was "
        "verified. Independently evaluate each explanation and correction against the sources. "
        "Detection, explanation and correction are separate. A rejection alone earns no "
        "explanation credit. Accept supported alternative corrections. If no correction was "
        "submitted, use not_provided. Include one response per statement ID. Cite evidence "
        "verbatim using supplied IDs. Evaluate the final deliverable against the audience, brief, "
        "requirements, claims and limitations. Assess the written handover for clarity, structure, "
        "brevity, evidence, professional relevance and limitations. Offer specific practice next "
        "steps. Never score professional competence or employability. Keep feedback concise."
        " Include at least one citation in every statement's evidence list and in the deliverable"
        " evidence list. Include at least one improvement and one practice suggestion."
        + EXCERPT_INSTRUCTIONS
    )
    payload = {
        "brief": experience.brief.model_dump(mode="json"),
        "sources": [{"id": key, "text": item.quote} for key, item in excerpts.items()],
        "initial_reasoning": initial.model_dump(),
        "draft": [{"id": str(item.id), "text": item.text} for item in draft.statements],
        "decisions": [item.model_dump(mode="json") for item in experience.decisions],
        "verified_corrections": [
            {"statement_id": item["statement_id"], "correction": item["expected_correction"]}
            for item in planted
        ],
        "deliverable": experience.deliverable,
        "handover": experience.handover,
    }
    for attempt in range(2):
        try:
            return metrics, await generate_coaching(
                ai, instruction, payload, decisions, evidence, excerpts
            )
        except ApiError as exc:
            if attempt or exc.code not in {
                "ai_incomplete",
                "feedback_incomplete",
                "feedback_evidence_invalid",
            }:
                raise
            instruction += (
                " Correct the previous invalid response. Supply one judgment per statement ID. "
                "Use a nonempty source citation list for each statement and the deliverable, "
                "and complete both recommendation lists."
            )
    raise AssertionError("Coaching retry loop did not return")


async def generate_coaching(ai, instruction, payload, decisions, evidence, excerpts) -> Coaching:
    result = await ai.parse("student_feedback", instruction, payload, Coaching)
    if (
        len(result.statements) != len(decisions)
        or {item.statement_id for item in result.statements} != decisions.keys()
    ):
        raise ApiError(422, "feedback_incomplete", "Feedback did not cover every statement. Retry.")
    try:
        bound = bind_excerpts(result.model_dump(), excerpts)
        verify_references(bound, evidence)
        result = Coaching.model_validate(bound)
    except QualityError:
        raise ApiError(
            422, "feedback_evidence_invalid", "Feedback evidence could not be verified."
        ) from None
    for item in result.statements:
        if decisions[item.statement_id].correction is None:
            item.correction_quality = "not_provided"
        elif item.correction_quality == "not_provided":
            raise ApiError(422, "feedback_incomplete", "Feedback omitted a correction. Retry.")
    return result
