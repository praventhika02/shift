import io
import json
import re
import sys
import unicodedata
from pathlib import PurePosixPath
from xml.etree import ElementTree
from zipfile import ZipFile

PDF = "application/pdf"
DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
TXT = "text/plain"
MAX_CHARS = 50000


def segments(parts: list[tuple[str, str]], prefix: str) -> list[dict[str, str]]:
    result = []
    total = 0
    for location, raw in parts:
        text = unicodedata.normalize("NFC", raw.replace("\r\n", "\n").replace("\r", "\n"))
        text = re.sub(r"[^\S\n]+", " ", text).strip()
        for block in re.split(r"\n\s*\n", text):
            remaining = block.strip()
            while remaining:
                end = len(remaining)
                if end > 1800:
                    end = remaining.rfind(" ", 0, 1800)
                    end = end if end >= 1000 else 1800
                chunk, remaining = remaining[:end].strip(), remaining[end:].strip()
                total += len(chunk)
                if total > MAX_CHARS or len(result) >= 300:
                    raise ValueError("document_too_long")
                result.append(
                    {"id": f"{prefix}-{len(result) + 1}", "location": location, "text": chunk}
                )
    if total < 30:
        raise ValueError("document_no_text")
    return result


def docx_parts(raw: bytes) -> list[tuple[str, str]]:
    if not raw.startswith(b"PK\x03\x04"):
        raise ValueError("document_invalid")
    with ZipFile(io.BytesIO(raw)) as archive:
        entries = archive.infolist()
        names = {entry.filename for entry in entries}
        if (
            len(entries) > 400
            or len(names) != len(entries)
            or sum(item.file_size for item in entries) > 30_000_000
            or not {"word/document.xml", "[Content_Types].xml"} <= names
            or any(
                item.file_size > 8_000_000
                or item.file_size > 200 * max(item.compress_size, 1)
                or ".." in PurePosixPath(item.filename).parts
                or "\\" in item.filename
                or PurePosixPath(item.filename).is_absolute()
                or ":" in item.filename
                or item.flag_bits & 1
                for item in entries
            )
        ):
            raise ValueError("document_invalid")
        try:
            from docx import Document
            from docx.table import Table
            from docx.text.paragraph import Paragraph
        except ImportError:
            return docx_xml_parts(archive.read("word/document.xml"))
    document = Document(io.BytesIO(raw))
    result = []
    for index, block in enumerate(document.iter_inner_content(), 1):
        if index > 700:
            raise ValueError("document_too_long")
        if isinstance(block, Paragraph):
            result.append((f"Paragraph {index}", block.text))
        elif isinstance(block, Table):
            rows = [" | ".join(cell.text for cell in row.cells) for row in block.rows]
            result.append((f"Table {index}", "\n".join(rows)))
    return result


def docx_xml_parts(xml: bytes) -> list[tuple[str, str]]:
    # Use basic WordprocessingML when the native python-docx dependency cannot load.
    text = xml.decode("utf-8-sig")
    if "\0" in text or re.search(r"<!\s*(DOCTYPE|ENTITY)", text, flags=re.IGNORECASE):
        raise ValueError("document_invalid")
    namespace = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
    root = ElementTree.fromstring(text)
    body = root.find(f"{namespace}body")
    if root.tag != f"{namespace}document" or body is None or len(body) > 700:
        raise ValueError("document_invalid")
    result = []
    for index, block in enumerate(body, 1):
        if block.tag == f"{namespace}p":
            value = "".join(node.text or "" for node in block.iter(f"{namespace}t"))
            result.append((f"Paragraph {index}", value))
        elif block.tag == f"{namespace}tbl":
            rows = []
            for row in block.findall(f"{namespace}tr"):
                cells = [
                    " ".join(node.text or "" for node in cell.iter(f"{namespace}t"))
                    for cell in row.findall(f"{namespace}tc")
                ]
                rows.append(" | ".join(cells))
            result.append((f"Table {index}", "\n".join(rows)))
    return result


def extract(raw: bytes, media: str) -> list[dict[str, str]]:
    if media == TXT:
        text = raw.decode("utf-8-sig")
        if any(ord(ch) < 32 and ch not in "\n\r\t" for ch in text):
            raise ValueError("document_invalid")
        parts = [
            (f"Paragraph {index}", block)
            for index, block in enumerate(re.split(r"\n\s*\n", text), 1)
        ]
    elif media == PDF:
        import pymupdf

        if not raw.startswith(b"%PDF-"):
            raise ValueError("document_invalid")
        with pymupdf.open(stream=raw, filetype="pdf") as document:
            if document.needs_pass:
                raise ValueError("document_invalid")
            if len(document) > 80:
                raise ValueError("document_too_long")
            parts = []
            total = 0
            for page in document:
                text = page.get_text(sort=True)
                total += len(text)
                if total > 100000:
                    raise ValueError("document_too_long")
                parts.append((f"Page {page.number + 1}", text))
    elif media == DOCX:
        parts = docx_parts(raw)
    else:
        raise ValueError("document_unsupported")
    return segments(parts, "course")


def main() -> None:
    try:
        result = extract(sys.stdin.buffer.read(10_485_761), sys.argv[1])
        output = {"segments": result}
    except Exception as exc:
        known = {"document_no_text", "document_invalid", "document_too_long"}
        code = str(exc) if isinstance(exc, ValueError) and str(exc) in known else "document_invalid"
        output = {"error": code}
    print(json.dumps(output, ensure_ascii=True))


if __name__ == "__main__":
    main()
