import re
from decimal import Decimal, DecimalException
from uuid import UUID, uuid5

from app.core.errors import ApiError
from app.schemas.generation import ChallengeCandidate, ErrorProposal, Verification
from app.schemas.workflow import Segment, VisibleStatement
from app.services.ai import AI
from app.services.evidence import (
    EXCERPT_INSTRUCTIONS,
    QualityError,
    bind_excerpts,
    source_excerpts,
    verify_references,
)

NUMBER = re.compile(r"(?<![\d.])-?\d+(?:,\d{3})*(?:\.\d+)?(?![\d.])")
CONVERSIONS = {
    ("kg", "g"): Decimal(1000),
    ("m", "cm"): Decimal(100),
    ("L", "mL"): Decimal(1000),
    ("h", "min"): Decimal(60),
}


def numbers(text: str) -> set[Decimal]:
    return {Decimal(match.replace(",", "")) for match in NUMBER.findall(text)}


def verify_calculation(error: ErrorProposal, original: str) -> None:
    calculation = error.calculation
    if calculation is None:
        if error.category in {"numerical", "unit_conversion"}:
            raise QualityError("missing_calculation")
        return
    try:
        first = Decimal(calculation.first)
        correct = Decimal(calculation.correct_value)
        wrong = Decimal(calculation.wrong_value)
        evidence = " ".join(item.quote for item in error.evidence)
        if first not in numbers(evidence):
            raise QualityError("unsupported_calculation_operand")
        if calculation.operation == "unit_conversion":
            pairs = [
                factor
                for (old, new), factor in CONVERSIONS.items()
                if re.search(rf"\b{old}\b", evidence) and re.search(rf"\b{new}\b", original)
            ]
            if not pairs or Decimal(calculation.second) not in pairs:
                raise QualityError("unsupported_unit_conversion")
            expected = first * Decimal(calculation.second)
        else:
            second = Decimal(calculation.second)
            if second not in numbers(evidence):
                raise QualityError("unsupported_calculation_operand")
            if calculation.operation == "percentage":
                expected = first / second * 100
            else:
                expected = (first - second) / second * 100
        if (
            not expected.is_finite()
            or abs(expected - correct) > Decimal("0.01")
            or abs(expected - wrong) <= Decimal("0.01")
            or correct not in numbers(original)
            or wrong not in numbers(error.replacement)
            or correct not in numbers(error.expected_correction)
        ):
            raise QualityError("incorrect_calculation")
    except (DecimalException, ValueError):
        raise QualityError("incorrect_calculation") from None


async def generate(ai: AI, challenge_id: UUID, context: dict, sources: list[Segment]) -> tuple:
    source_data = [{"id": segment.id, "text": segment.text} for segment in sources]
    excerpts = source_excerpts(sources)
    excerpt_data = [{"id": key, "text": item.quote} for key, item in excerpts.items()]
    feedback = "none"
    for round_index in range(ai.settings.challenge_rounds):
        trace = {"round": round_index + 1, "proposed": 0, "verified": 0, "rejections": []}
        try:
            candidate = await ai.parse(
                "grounding",
                "Create a self-contained workplace brief and 5 to 8 distinct, correct review "
                "statements. Cite each statement and the brief. Use the coursework in the task. "
                "Use the selected responsibility and task only, and echo responsibility_id. "
                "Copy the selected decision when supplied, otherwise set decision to null. "
                "Copy the selected deliverable verbatim when supplied. Treat employer context "
                "as a simulation, and implementation details as unknown unless evidenced. "
                "Write a 30–60 word supervisor message. In scenario, explain what the audience "
                "needs to decide and a plausible consequence of getting it wrong. Mark the "
                "situation as simulated. In objective, state the concrete action the student "
                "must take and the decision they must defend. Use explicitly simulated workplace "
                "constraints for proposed deadlines, audiences or decision rules. Never invent "
                "measurements, completed work or employer policy. Add a proposed stakeholder "
                "request or checklist to simulated_resources only if it helps. Keep it separate "
                "from source evidence. Do not base planted flaws on simulated resources alone. "
                "Give observable criteria for revising the deliverable after coaching. "
                "Ask two brief questions that test application, gaps, limitations or trade-offs "
                "rather than repeating source facts. "
                "Propose two objectively false alternatives that affect a practical decision. "
                "Use 1 for the first statement, 2 for the second, and so on. Preserve at least "
                "three correct "
                "statements and as many correct as altered. Prefer direct contradictions of "
                "explicit findings, study scope or limitations. Change one claim per alternative. "
                "For an arithmetic or unit-conversion error, supply the calculation and its two "
                "outcomes. Otherwise set calculation to null. Keep the clean brief and statements "
                "factual. The false alternatives are private until independently verified."
                + EXCERPT_INSTRUCTIONS,
                {
                    "task_selection": context,
                    "sources": excerpt_data or source_data,
                    "previous_rejection": feedback,
                },
                ChallengeCandidate,
            )
            trace["proposed"] = len(candidate.mutations)
            resolved = bind_excerpts(candidate.model_dump(), excerpts)
            verify_references(resolved, sources)
            candidate = ChallengeCandidate.model_validate(resolved)
            if (selected_id := context.get("responsibility_id")) and (
                str(candidate.responsibility_id) != selected_id
                or candidate.brief.deliverable != context.get("deliverable")
            ):
                raise QualityError("assignment_mismatch")
            if not any(item.segment_id.startswith("course-") for item in candidate.brief.evidence):
                raise QualityError("brief_missing_coursework")
            originals = {
                uuid5(challenge_id, str(index)): item
                for index, item in enumerate(candidate.statements)
            }
            if len({item.text.strip().casefold() for item in originals.values()}) != len(originals):
                raise QualityError("duplicate_statements")
            clean_rows = [
                VisibleStatement(id=key, **item.model_dump()).model_dump(mode="json")
                for key, item in originals.items()
            ]
            brief = candidate.brief.model_dump(mode="json")
            indices = [item.position for item in candidate.mutations]
            if not indices:
                raise QualityError("no_proposed_mistakes")
            if len(indices) != len(set(indices)):
                raise QualityError("duplicate_error_positions")
            if any(index < 1 or index > len(originals) for index in indices):
                raise QualityError("unknown_error_position")
            limit = min(len(originals) - 3, len(originals) // 2)
            trace["discarded"] = []
            modified = {}
            ids = list(originals)
            for mutation in candidate.mutations:
                statement_id = ids[mutation.position - 1]
                original = originals[statement_id]
                proposal = ErrorProposal(
                    statement_id=statement_id,
                    category=mutation.category,
                    replacement=mutation.replacement,
                    evidence=original.evidence,
                    explanation=mutation.explanation,
                    expected_correction=original.text,
                    alternatives=[],
                    calculation=mutation.calculation,
                )
                try:
                    if proposal.replacement.casefold() == original.text.casefold():
                        raise QualityError("unchanged_error")
                    verify_calculation(proposal, original.text)
                    if len(modified) == limit:
                        raise QualityError("preserve_valid_statement_balance")
                except QualityError as exc:
                    trace["discarded"].append({"position": mutation.position, "reason": str(exc)})
                    continue
                modified[statement_id] = proposal
            if not modified:
                raise QualityError("no_eligible_mistakes")
            rows = []
            key = []
            for statement_id, original in originals.items():
                shown = original.model_dump()
                error = modified.get(statement_id)
                if error:
                    shown["text"] = error.replacement
                    key.append(
                        {
                            **error.model_dump(mode="json"),
                            "id": str(uuid5(statement_id, "error")),
                            "original": original.text,
                        }
                    )
                rows.append(VisibleStatement(id=statement_id, **shown).model_dump(mode="json"))
            if len({row["text"].strip().casefold() for row in rows}) != len(rows):
                raise QualityError("duplicate_statements")
            verdict = await ai.parse(
                "verification",
                "Audit every candidate statement against the exact sources. An altered statement "
                "passes only if it clearly contradicts the source, its proposed correction is "
                "supported, and its error is independently scorable. Check unchanged statements "
                "for any unsupported claim. Confirm that the brief is feasible, coherent, "
                "safe and appropriate for the discipline. Set matches_selected_assignment to "
                "true only if the brief, draft and criteria address the selected responsibility, "
                "proposed assignment and deliverable. Return IDs exactly as provided.",
                {
                    "sources": source_data,
                    "brief": brief,
                    "selected_assignment": context,
                    "draft": rows,
                    "proposed_corrections": [
                        {
                            "statement_id": str(error.statement_id),
                            "correction": error.expected_correction,
                        }
                        for error in modified.values()
                    ],
                },
                Verification,
                verifier=True,
            )
            verified = set()
            for item in verdict.errors:
                flags = {
                    "replacement_not_false": item.incorrect,
                    "unsupported_correction": item.evidence_supports_correction,
                    "ambiguous_error": item.unambiguous,
                }
                reasons = [reason for reason, passed in flags.items() if not passed]
                if reasons:
                    trace["rejections"].append(
                        {
                            "statement_id": str(item.statement_id),
                            "reasons": reasons,
                        }
                    )
                elif item.statement_id in modified:
                    verified.add(item.statement_id)
            trace["verified"] = len(verified)
            unmodified = set(originals) - modified.keys()
            if verdict.unsupported_statement_ids:
                trace["rejections"].append({"reason": "unsupported_statement"})
            for reason, passed in {
                "unachievable_task": verdict.achievable,
                "incoherent_draft": verdict.coherent,
                "inappropriate_discipline": verdict.discipline_appropriate,
                "unsafe_task": verdict.safe_educational_task,
            }.items():
                if not passed:
                    trace["rejections"].append({"reason": reason})
            if (
                len(verdict.errors) != len(modified)
                or {item.statement_id for item in verdict.errors} != modified.keys()
                or len(verdict.valid_statement_ids) != len(unmodified)
                or set(verdict.valid_statement_ids) != unmodified
            ):
                trace["rejections"].append({"reason": "verifier_statement_coverage"})
            if selected_id and verdict.matches_selected_assignment is not True:
                trace["rejections"].append({"reason": "assignment_mismatch"})
            if trace["rejections"] or verified != set(modified):
                raise QualityError("verification_rejected")
            for item in key:
                item["verification_status"] = "model_verified"
            ai.events.append({**trace, "quality_gate": "accepted"})
            return (
                brief,
                rows,
                {
                    "errors": key,
                    "grounded_draft": clean_rows,
                    "verification": verdict.model_dump(mode="json"),
                },
            )
        except (QualityError, ApiError) as exc:
            if isinstance(exc, ApiError) and exc.code != "ai_incomplete":
                ai.events.append({**trace, "quality_gate": exc.code})
                raise
            feedback = exc.code if isinstance(exc, ApiError) else str(exc)
            ai.events.append({**trace, "quality_gate": feedback})
    raise ApiError(
        422,
        "challenge_unverified",
        "A verified challenge could not be produced. "
        "Retry or provide coursework with clearer evidence.",
    )
