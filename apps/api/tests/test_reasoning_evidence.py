from app.schemas.workflow import Citation
from app.services.judgement import has_reasoning_evidence


def test_grounded_reasoning_is_separate_from_a_model_citation():
    source = Citation(segment_id="course-1", quote="One campus provided 60 survey responses.")
    generic = "I made this synthetic decision without further evidence."
    grounded = "The 60 responses came from one campus, so the finding has a narrow scope."
    assert not has_reasoning_evidence(generic, generic, [source])
    assert not has_reasoning_evidence(generic, "One campus provided 60 survey responses", [source])
    assert has_reasoning_evidence(grounded, grounded, [source])
