import re
from collections.abc import Iterator

from app.schemas.workflow import Citation, Segment


class QualityError(Exception):
    pass


def citation_nodes(value: dict | list) -> Iterator[dict]:
    if isinstance(value, dict):
        if "segment_id" in value and "quote" in value:
            yield value
        else:
            for child in value.values():
                if isinstance(child, (dict, list)):
                    yield from citation_nodes(child)
    elif isinstance(value, list):
        for child in value:
            if isinstance(child, (dict, list)):
                yield from citation_nodes(child)


def verify_references(data: dict, sources: list[Segment]) -> None:
    texts = {source.id: source.text for source in sources}
    for node in citation_nodes(data):
        ref = Citation.model_validate(node)
        if ref.segment_id not in texts:
            raise QualityError("unknown_source_segment")
        if not ref.quote.strip() or ref.quote not in texts[ref.segment_id]:
            raise QualityError("non_verbatim_source_quote")


def source_excerpts(sources: list[Segment]) -> dict[str, Citation]:
    excerpts = {}
    for source in sources:
        parts = re.split(r"(?<=[.!?])\s+|\n+", source.text)
        count = 0
        for part in parts:
            part = part.strip()
            while part:
                stop = len(part)
                if stop > 500:
                    stop = part.rfind(" ", 0, 500)
                    if stop < 8:
                        stop = 500
                excerpt, part = part[:stop].strip(), part[stop:].strip()
                if len(excerpt) >= 8:
                    count += 1
                    excerpts[f"{source.id}:excerpt-{count}"] = Citation(
                        segment_id=source.id,
                        quote=excerpt,
                    )
    return excerpts


def bind_excerpts(data: dict, excerpts: dict[str, Citation]) -> dict:
    for node in citation_nodes(data):
        excerpt = excerpts.get(node["segment_id"])
        if excerpt:
            node.update(excerpt.model_dump())
    return data


EXCERPT_INSTRUCTIONS = (
    " For every citation choose the exact ID of an excerpt that supports the claim and copy its "
    "text. Substantive facts must be grounded in the selected excerpt."
)
