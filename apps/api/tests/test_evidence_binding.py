import pytest

from app.schemas.workflow import Segment
from app.services.evidence import QualityError, bind_excerpts, source_excerpts, verify_references


def test_selected_excerpt_resolves_to_an_exact_stored_citation():
    source = Segment(
        id="course-1", location="coursework", text="24 people responded. No trial ran."
    )
    excerpts = source_excerpts([source])
    reference = {"segment_id": "course-1:excerpt-1", "quote": "TWENTY-FOUR people responded."}
    resolved = bind_excerpts(reference, excerpts)
    assert resolved == {"segment_id": "course-1", "quote": "24 people responded."}
    verify_references(resolved, [source])


def test_unrecognised_excerpt_cannot_be_bound():
    source = Segment(id="course-1", location="coursework", text="24 people responded.")
    reference = {"segment_id": "course-1:excerpt-2", "quote": "24 people responded."}
    with pytest.raises(QualityError, match="unknown_source_segment"):
        verify_references(bind_excerpts(reference, source_excerpts([source])), [source])
