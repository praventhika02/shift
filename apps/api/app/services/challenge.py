import re
from decimal import Decimal, DecimalException
from uuid import UUID, uuid5

from app.core.errors import ApiError
from app.schemas.generation import ErrorBatch, ErrorProposal, GroundedDraft, Verification
from app.schemas.workflow import Segment, VisibleStatement
from app.services.ai import AI
from app.services.evidence import QualityError, verify_references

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
    source_data = [segment.model_dump() for segment in sources]
    for round_index in range(ai.settings.challenge_rounds):
        try:
            clean = await ai.parse(
                "grounding",
                "Create a realistic self-contained training brief and 5 to 12 distinct, supported "
                "review statements forming a usable draft. Separate scenario framing "
                "from source facts. Produce a useful task even without employer data. Keep draft "
                "answers out of the brief and questions.",
                {"task_selection": context, "sources": source_data},
                GroundedDraft,
            )
            verify_references(clean.model_dump(), sources)
            if not any(item.segment_id.startswith("course-") for item in clean.brief.evidence):
                raise QualityError("brief_missing_coursework")
            originals = {
                uuid5(challenge_id, str(index)): item for index, item in enumerate(clean.statements)
            }
            if len({item.text.strip().casefold() for item in originals.values()}) != len(originals):
                raise QualityError("duplicate_statements")
            clean_rows = [
                VisibleStatement(id=key, **item.model_dump()).model_dump(mode="json")
                for key, item in originals.items()
            ]
            brief = clean.brief.model_dump(mode="json")
            batch = await ai.parse(
                "error_injection",
                "Select 2 to 4 statements to replace only when there is conclusive evidence. "
                "Return fewer if warranted; leave at least three valid and at least as many valid "
                "as modified. Choose independently scorable factual errors, never unsafe advice. "
                "Leave wording coherent. Numerical and unit-conversion categories require a "
                "calculation with source operands and outcomes. Use percentage (first/second), "
                "percent_change (first relative to second), or unit_conversion (second is factor).",
                {"brief": brief, "sources": source_data, "clean_draft": clean_rows},
                ErrorBatch,
            )
            verify_references(batch.model_dump(), sources)
            modified = {error.statement_id: error for error in batch.errors}
            unmodified = set(originals) - modified.keys()
            if (
                not batch.errors
                or len(modified) != len(batch.errors)
                or not modified.keys() <= originals.keys()
                or len(unmodified) < max(3, len(modified))
            ):
                raise QualityError("invalid_error_selection")
            rows = []
            key = []
            for statement_id, original in originals.items():
                error = modified.get(statement_id)
                shown = original.model_dump()
                if error:
                    if error.replacement.strip().casefold() == original.text.strip().casefold():
                        raise QualityError("unchanged_error")
                    verify_calculation(error, original.text)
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
                "Independently audit this workplace task and candidate draft against the supplied "
                "sources. Check every statement, including all unchanged statements. Verify each "
                "proposed error is wrong, each correction and alternative is supported, "
                "and the errors are independent. Report unsupported or unsafe content. Assess "
                "whether the brief is achievable from the sources and fits the discipline.",
                {
                    "selection": context,
                    "sources": source_data,
                    "brief": brief,
                    "draft": rows,
                    "proposed_key": key,
                },
                Verification,
                verifier=True,
            )
            if (
                len(verdict.errors) != len(modified)
                or {item.statement_id for item in verdict.errors} != modified.keys()
                or len(verdict.valid_statement_ids) != len(unmodified)
                or set(verdict.valid_statement_ids) != unmodified
                or verdict.unsupported_statement_ids
                or not all(
                    item.incorrect and item.evidence_supports_correction and item.unambiguous
                    for item in verdict.errors
                )
                or not (
                    verdict.achievable
                    and verdict.coherent
                    and verdict.discipline_appropriate
                    and verdict.safe_educational_task
                )
            ):
                raise QualityError("verification_rejected")
            for item in key:
                item["verification_status"] = "model_verified"
            ai.events.append({"round": round_index + 1, "quality_gate": "accepted"})
            return (
                brief,
                rows,
                {
                    "errors": key,
                    "grounded_draft": clean_rows,
                    "verification": verdict.model_dump(mode="json"),
                },
            )
        except QualityError as exc:
            ai.events.append({"round": round_index + 1, "quality_gate": str(exc)})
        except ApiError as exc:
            if exc.code != "ai_incomplete":
                raise
            ai.events.append({"round": round_index + 1, "quality_gate": exc.code})
    raise ApiError(
        422,
        "challenge_unverified",
        "A verified challenge could not be produced. "
        "Retry or provide coursework with clearer evidence.",
    )
