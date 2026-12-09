import re
from uuid import UUID

from app.core.errors import ApiError
from app.schemas.experience import (
    Coaching,
    Experience,
    Judgment,
    Metrics,
    ModelCoaching,
    ReviewCoaching,
    ReviewCoachingItem,
)
from app.schemas.public import ReviewDecision
from app.schemas.workflow import Citation, DraftResult, Reasoning, Segment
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


def assessment_metrics(experience: Experience, draft: DraftResult, key: dict) -> Metrics:
    planted = key.get("errors", [])
    errors = {UUID(item["statement_id"]) for item in planted}
    if not errors or len(errors) != len(planted):
        raise ApiError(409, "assessment_unavailable", "The verified exercise key is incomplete.")
    return measure(experience.decisions, {item.id for item in draft.statements}, errors)


REVIEW_ACTIONS = {
    "generalisation": "Name the group or conditions covered before making a wider recommendation.",
    "numerical": "Show which quantities you compared and how you calculated the result.",
    "contradiction": "Compare the draft with the excerpt and restate the supported fact.",
    "unit_conversion": "Write both units and check the conversion before using the figure.",
    "causation": "State what the evidence links and what would establish a cause.",
    "constraint": "Show how the stated constraint changes the decision your audience can make.",
    "limitation": "Make the limitation explicit and explain which conclusion it narrows.",
    "certainty": "Qualify your conclusion and identify a check that would reduce uncertainty.",
    "comparison": "Check that the options use the same baseline and conditions.",
    "omission": "Restore the missing qualification and explain when it affects the decision.",
}


def coach_locked_review(experience: Experience, draft: DraftResult, key: dict) -> ReviewCoaching:
    metrics = assessment_metrics(experience, draft, key)
    judgments = {item.statement_id: item for item in metrics.judgments}
    decisions = {item.statement_id: item for item in experience.decisions}
    errors = {UUID(item["statement_id"]): item for item in key["errors"]}
    items = []
    for statement in draft.statements:
        judgment = judgments[statement.id]
        decision = decisions[statement.id]
        error = errors.get(statement.id)
        if judgment.mistaken and judgment.flagged:
            consequence = "You caught a claim that would give the audience the wrong basis to act."
        elif judgment.mistaken:
            consequence = "This claim would carry an unsupported conclusion into your final work."
        elif judgment.flagged:
            consequence = "Setting aside this supported point would remove useful information."
        else:
            consequence = "You retained a point the audience can trace to the source."
        evidence = (
            [Citation.model_validate(ref) for ref in error["evidence"]]
            if error
            else statement.evidence
        )
        items.append(
            ReviewCoachingItem(
                statement_id=statement.id,
                statement=statement.text,
                decision=decision,
                judgment=judgment,
                consequence=consequence,
                reasoning_anchor=has_reasoning_evidence(
                    decision.reasoning, decision.reasoning, evidence
                ),
                evidence=evidence,
                next_action=(
                    REVIEW_ACTIONS.get(error.get("category"), "Check the source.")
                    if error
                    else "Keep the point and explain what supports it."
                ),
            )
        )
    return ReviewCoaching(metrics=metrics, items=items)


TOKEN = re.compile(r"\d+(?:\.\d+)?|[^\W\d_]+")
GENERIC = set(
    (
        "about after against alone because been checking claim conclusion could data decision does "
        "evidence explanation findings further have indicates information made make more notes "
        "only "
        "reason report results review said should source statement student support supported "
        "survey "
        "synthetic that their them there these they this those using were what when which with "
        "without would shows show shown observed based result says fact facts must within into"
    ).split()
)


def evidence_anchors(text: str) -> set[str]:
    return {
        word
        for word in TOKEN.findall(text.casefold())
        if word[0].isdigit() or len(word) >= 4 and word not in GENERIC
    }


def has_reasoning_evidence(reasoning: str, excerpt: str | None, citations: list[Citation]) -> bool:
    def clean(text: str) -> str:
        return " ".join(text.casefold().split())

    if not excerpt or clean(excerpt) not in clean(reasoning):
        return False
    tokens = evidence_anchors(excerpt)
    return any(len(tokens & evidence_anchors(ref.quote)) >= 2 for ref in citations)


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
    metrics = assessment_metrics(experience, draft, key)
    decisions = {item.statement_id: item for item in experience.decisions}
    referenced = {ref.segment_id for statement in draft.statements for ref in statement.evidence}
    referenced.update(ref.segment_id for ref in experience.brief.evidence)
    evidence = [item for item in sources if item.id.startswith("course-") or item.id in referenced]
    excerpts = source_excerpts(evidence)
    instruction = (
        "Coach the student's actual work in this simulated workplace exercise. The key was "
        "verified. Independently evaluate each explanation and correction against the sources. "
        "Detection, explanation and correction are separate. A rejection alone earns no "
        "explanation credit. For supported use a verbatim reasoning_excerpt from that student's "
        "decision explaining how a specific fact, number or limit connects to their judgement. "
        "A correct draft, reference to evidence without the fact, a guess, or an admission of "
        "not checking cannot make the student's reasoning supported. Set uncertain when the "
        "connection cannot be established, and say what check would help the student. "
        "Accept supported alternative corrections independently. If no correction was "
        "submitted, use not_provided. Do not describe the key correction as student work. "
        "Include one response per statement ID. Cite evidence "
        "verbatim using supplied IDs. Evaluate the final deliverable against the audience, brief, "
        "requirements, claims and limitations. In applied_coaching identify a specific check the "
        "student applied in the delivered text, or what they still need to apply. Do not imply "
        "they acted on a suggestion unless their work shows it. Evaluate the follow-up answer "
        "as part of professional_understanding. Assess communication separately for clarity, "
        "structure, "
        "brevity, evidence, professional relevance and limitations. Offer specific practice next "
        "steps. Tie each action to an actual decision, omission or audience need. Avoid "
        "repeating the same observation across sections or giving generic praise. "
        "Never score professional competence or employability. Keep feedback concise."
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
        "handover_followup": experience.handover_followup,
        "coaching_actions": [
            REVIEW_ACTIONS.get(item.get("category"), "Check the source.") for item in planted
        ],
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
    result = await ai.parse("student_feedback", instruction, payload, ModelCoaching)
    if (
        len(result.statements) != len(decisions)
        or {item.statement_id for item in result.statements} != decisions.keys()
    ):
        raise ApiError(422, "feedback_incomplete", "Feedback did not cover every statement. Retry.")
    try:
        bound = bind_excerpts(result.model_dump(), excerpts)
        verify_references(bound, evidence)
        result = ModelCoaching.model_validate(bound)
    except QualityError:
        raise ApiError(
            422, "feedback_evidence_invalid", "Feedback evidence could not be verified."
        ) from None
    for item in result.statements:
        decision = decisions[item.statement_id]
        if item.explanation_quality == "supported" and not has_reasoning_evidence(
            decision.reasoning, item.reasoning_excerpt, item.evidence
        ):
            item.explanation_quality = "uncertain"
            item.feedback = (
                "We could not verify the link between this explanation and the source. "
                "Name a specific fact or limitation and explain its effect on your decision."
            )
        if decision.correction is None:
            item.correction_quality = "not_provided"
            if item.explanation_quality in {"uncertain", "unsupported"}:
                item.feedback = (
                    "Use a specific fact or limitation from the excerpt and explain how it "
                    "supports your decision."
                )
        elif item.correction_quality == "not_provided":
            raise ApiError(422, "feedback_incomplete", "Feedback omitted a correction. Retry.")
    return Coaching.model_validate(
        result.model_dump(exclude={"statements": {"__all__": {"reasoning_excerpt"}}})
    )
