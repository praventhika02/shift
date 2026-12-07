import io
import json
from pathlib import Path
from zipfile import ZipFile

import pymupdf
import pytest

from app.services.documents import DOCX, PDF, TXT, extract

SAMPLES = json.loads((Path(__file__).parent / "fixtures" / "discipline_samples.json").read_text())


@pytest.mark.parametrize("sample", SAMPLES, ids=[item["discipline"] for item in SAMPLES])
def test_synthetic_coursework_retains_source_content(sample):
    result = extract(sample["course"].encode(), TXT)
    assert result[0]["id"] == "course-1"
    assert result[0]["location"] == "Paragraph 1"
    assert result[0]["text"] == sample["course"]


def test_extracts_pdf_and_retains_units():
    with pymupdf.open() as document:
        page = document.new_page()
        page.insert_text((50, 50), "Observed displacement was 5.25 mm under 120 N.")
        result = extract(document.tobytes(), PDF)
    assert result[0]["location"] == "Page 1"
    assert "5.25 mm under 120 N" in result[0]["text"]


def test_image_only_or_empty_pdf_is_rejected():
    with pymupdf.open() as document:
        document.new_page()
        with pytest.raises(ValueError, match="document_no_text"):
            extract(document.tobytes(), PDF)


def test_extracts_contact_free_docx_table():
    raw = io.BytesIO()
    with ZipFile(raw, "w") as archive:
        archive.writestr(
            "[Content_Types].xml",
            """
          <Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
            <Default Extension="rels"
              ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
            <Override PartName="/word/document.xml"
              ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
          </Types>
        """.strip(),
        )
        archive.writestr(
            "_rels/.rels",
            """
          <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
            <Relationship Id="rId1" Target="word/document.xml"
              Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument"/>
          </Relationships>
        """.strip(),
        )
        archive.writestr(
            "word/document.xml",
            """
          <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
            <w:body><w:p><w:r><w:t>This classroom report describes observations.</w:t></w:r></w:p>
            <w:tbl><w:tblPr/><w:tblGrid><w:gridCol/><w:gridCol/></w:tblGrid><w:tr>
              <w:tc><w:p><w:r><w:t>Measured displacement</w:t></w:r></w:p></w:tc>
              <w:tc><w:p><w:r><w:t>5.25 mm</w:t></w:r></w:p></w:tc>
            </w:tr></w:tbl></w:body>
          </w:document>
        """.strip(),
        )
    evidence = extract(raw.getvalue(), DOCX)
    assert evidence[1]["location"] == "Table 2"
    assert evidence[1]["text"] == "Measured displacement | 5.25 mm"


@pytest.mark.parametrize(
    "raw,media",
    [
        (b"garbage", PDF),
        (b"%PDF-1.7 malformed", PDF),
        (b"fake DOCX", DOCX),
        (b"", TXT),
        (b"\xff\xff\xff", TXT),
    ],
)
def test_rejects_malformed_or_empty_documents(raw, media):
    with pytest.raises((RuntimeError, ValueError)):
        extract(raw, media)
