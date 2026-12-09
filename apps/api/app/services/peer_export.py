from html import escape
from io import BytesIO

from pymupdf import DocumentWriter, Rect, Story


def growth_pdf(sections: list[tuple[str, str]]) -> bytes:
    content = "<h1>SHIFT Professional Growth Report</h1><p>Unproctored workplace practice.</p>"
    for label, body in sections:
        if body:
            rendered = escape(body).replace("\n", "<br>")
            content += f"<h2>{escape(label)}</h2><p>{rendered}</p>"
    story = Story(html=content, user_css="body{font-size:11pt} h2{font-size:15pt;color:#24143f}")
    output = BytesIO()
    writer = DocumentWriter(output)
    page = Rect(0, 0, 595, 842)
    story.write(writer, lambda _index, _filled: (page, page + (40, 40, -40, -40), None))
    writer.close()
    return output.getvalue()
