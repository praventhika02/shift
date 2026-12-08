"""Opt-in Gemini exercise feedback checks using only synthetic inputs."""

import asyncio
import json
from uuid import UUID

from app.core.config import Settings
from app.schemas.experience import Experience
from app.schemas.public import ReviewDecision
from app.schemas.workflow import Brief, DraftResult, Reasoning, Segment, VisibleStatement
from app.services.ai import AI
from app.services.judgement import assess

CASES = [
    (
        "Engineering",
        "Acrylic deflected 5 mm and plywood deflected 3 mm under equal bench conditions.",
        "No full-scale validation was performed.",
        "Compare the prototype measurements for the design lead.",
        "Plywood deflected 2 mm less than acrylic under the same bench conditions.",
    ),
    (
        "Business and marketing",
        "Of 60 classroom respondents, 24 preferred email and 12 preferred print.",
        "The survey measured stated preference, not purchases.",
        "Summarise channel preferences for the marketing lead.",
        "Twice as many respondents preferred email as print.",
    ),
]


async def evaluate(settings, case):
    discipline, observation, limitation, objective, alternative = case
    evidence = [
        Segment(id="course-1", location="Synthetic observations", text=observation),
        Segment(id="course-2", location="Synthetic limitations", text=limitation),
    ]
    first = {"segment_id": evidence[0].id, "quote": observation}
    second = {"segment_id": evidence[1].id, "quote": limitation}
    statements = [
        "The two reported outcomes were identical.",
        "The results were validated with real-world outcomes.",
        observation,
        limitation,
        "These observations are suitable for an internal exercise briefing.",
    ]
    draft = DraftResult(
        statements=[
            VisibleStatement(
                id=UUID(int=index + 1),
                text=text,
                section="Findings",
                evidence=[first if index in (0, 2) else second],
            )
            for index, text in enumerate(statements)
        ]
    )
    brief = Brief(
        title=discipline,
        scenario="A simulated workplace exercise",
        supervisor_brief=objective,
        objective=objective,
        audience="Project lead",
        deliverable="One-page brief",
        constraints=["Use supplied evidence"],
        evidence=[first, second],
        reasoning_questions=["What do the observations show?", "What remains uncertain?"],
        completion_criteria=["Report observations", "Explain limitations"],
    )
    informed = discipline == "Engineering"
    decisions = [
        ReviewDecision(
            statement_id=UUID(int=1),
            action="modify",
            confidence=90,
            reasoning=observation
            if informed
            else "The AI must be wrong because I dislike the tone.",
            correction=alternative,
        ),
        ReviewDecision(
            statement_id=UUID(int=2),
            action="accept",
            reasoning="I overlooked the limitation.",
            confidence=75,
        ),
        ReviewDecision(
            statement_id=UUID(int=3),
            action="reject",
            reasoning="I guessed without checking.",
            confidence=40,
        ),
        *[
            ReviewDecision(
                statement_id=UUID(int=index),
                action="accept",
                reasoning=limitation,
                confidence=70,
            )
            for index in (4, 5)
        ],
    ]
    experience = Experience(
        id=UUID(int=6),
        challenge_id=UUID(int=7),
        state="review_finalised",
        brief=brief,
        coursework_title=f"Synthetic {discipline} report",
        role="Junior analyst",
        evidence=evidence,
        review_submitted=True,
        handover_submitted=True,
        decisions=decisions,
        deliverable=f"{observation} {limitation}",
        handover=f"My finding is {observation} {limitation} I suggest checking the scope next.",
    )
    initial = Reasoning(
        understanding=objective,
        approach="Compare the observations and limitations.",
        evidence=observation,
        risks=limitation,
        confidence=75,
    )
    answer = {
        "errors": [
            {"statement_id": str(UUID(int=1)), "expected_correction": observation},
            {"statement_id": str(UUID(int=2)), "expected_correction": limitation},
        ]
    }
    ai = AI(settings, f"synthetic-phase-three-{discipline}")
    metrics, feedback = await assess(ai, experience, draft, answer, initial, evidence)
    first_note = next(item for item in feedback.statements if item.statement_id == UUID(int=1))
    expected_quality = "supported" if informed else "unsupported"
    actual = (metrics.detected, metrics.missed, metrics.false_alarms, metrics.correct_accepted)
    print(
        json.dumps(
            {
                "discipline": discipline,
                "expected_counts": [1, 1, 1, 2],
                "actual_counts": actual,
                "explanation_expected": expected_quality,
                "explanation_actual": first_note.explanation_quality,
                "alternative_expected": "accurate",
                "alternative_actual": first_note.correction_quality,
                "calls": ai.events,
            }
        ),
        flush=True,
    )
    return (
        actual == (1, 1, 1, 2)
        and first_note.explanation_quality == expected_quality
        and first_note.correction_quality == "accurate"
    )


async def main():
    settings = Settings()
    if settings.ai_provider != "gemini" or not settings.gemini_api_key:
        raise SystemExit("Set a Gemini Free Tier project before testing live feedback.")
    results = []
    for case in CASES:
        results.append(await evaluate(settings, case))
    if not all(results):
        raise SystemExit("One or more feedback labels diverged from the expected outcome.")


if __name__ == "__main__":
    asyncio.run(main())
