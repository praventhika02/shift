from collections.abc import Iterator

from app.schemas.workflow import Citation, Segment


class QualityError(Exception):
    pass


def citations(value: dict | list) -> Iterator[Citation]:
    if isinstance(value, dict):
        if "segment_id" in value and "quote" in value:
            yield Citation.model_validate(value)
        else:
            for child in value.values():
                if isinstance(child, (dict, list)):
                    yield from citations(child)
    elif isinstance(value, list):
        for child in value:
            if isinstance(child, (dict, list)):
                yield from citations(child)


def verify_references(data: dict, sources: list[Segment]) -> None:
    texts = {source.id: source.text for source in sources}
    for ref in citations(data):
        if not ref.quote.strip() or ref.quote not in texts.get(ref.segment_id, ""):
            raise QualityError("invalid_source_reference")
