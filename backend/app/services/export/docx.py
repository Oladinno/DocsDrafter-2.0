"""DOCX generation.

Two rendering paths, chosen per template (the rendering implementation stays
behind this module so the API layer never cares):

* **Templated** - when a template ships a ``.docx`` skeleton, ``docxtpl``
  renders its ``{{placeholders}}`` with the document's source values and the
  generated body is appended. This keeps documents editable in Word.
* **Plain** - a fresh ``python-docx`` document built from the block content.

Formatting parity matters for PDF exports, so the DOCX produced here can also
be converted by LibreOffice (see ``app.services.export.pdf``).
"""

from __future__ import annotations

import io
from pathlib import Path
from typing import Any

from docx import Document as DocxDocument
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor

from app.services.content import (
    Block,
    BlockquoteNode,
    BulletListNode,
    CodeBlockNode,
    DocContent,
    DocContent as _Doc,
    HeadingNode,
    HorizontalRuleNode,
    Inline,
    OrderedListNode,
    ParagraphNode,
    HardBreakNode,
    ListItemNode,
    TextNode,
    text_of,
)

INDIGO = RGBColor(0x30, 0x2C, 0x7A)
SLATE = RGBColor(0x47, 0x45, 0x54)
CODE_FONT = "Consolas"


def _rgb(value: Any, fallback: RGBColor) -> RGBColor:
    """Parse a '#RRGGBB' (or 'RRGGBB') brand color, falling back safely."""
    if not isinstance(value, str):
        return fallback
    hexpart = value.strip().lstrip("#")
    if len(hexpart) != 6:
        return fallback
    try:
        return RGBColor(
            int(hexpart[0:2], 16), int(hexpart[2:4], 16), int(hexpart[4:6], 16)
        )
    except ValueError:
        return fallback


def _apply_marks(run, marks) -> None:
    for mark in marks or []:
        if mark.type == "bold":
            run.bold = True
        elif mark.type == "italic":
            run.italic = True
        elif mark.type == "strike":
            run.font.strike = True
        elif mark.type == "code":
            run.font.name = CODE_FONT
            run.font.size = Pt(9.5)
            shading = OxmlElement("w:shd")
            shading.set(qn("w:val"), "clear")
            shading.set(qn("w:fill"), "F3F2FF")
            run._element.get_or_add_rPr().append(shading)
        elif mark.type == "link":
            run.font.color.rgb = INDIGO
            run.font.underline = True


def _add_runs(paragraph, nodes: list[Inline]) -> None:
    for node in nodes:
        if isinstance(node, HardBreakNode):
            paragraph.add_run().add_break()
            continue
        if not isinstance(node, TextNode):
            continue
        if node.text == "":
            continue
        run = paragraph.add_run(node.text)
        _apply_marks(run, node.marks)


def _shade(paragraph, fill: str) -> None:
    p_pr = paragraph._p.get_or_add_pPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), fill)
    p_pr.append(shd)


def _bottom_border(paragraph, color: str = "E6E8EF") -> None:
    p_pr = paragraph._p.get_or_add_pPr()
    p_bdr = OxmlElement("w:pBdr")
    bottom = OxmlElement("w:bottom")
    bottom.set(qn("w:val"), "single")
    bottom.set(qn("w:sz"), "6")
    bottom.set(qn("w:space"), "1")
    bottom.set(qn("w:color"), color)
    p_bdr.append(bottom)
    p_pr.append(p_bdr)


LIST_STYLES = {0: "List Bullet", 1: "List Bullet 2"}
ORDERED_STYLES = {0: "List Number", 1: "List Number 2"}


def _style_or_fallback(document, preferred: str, fallback: str) -> str:
    styles = document.styles
    try:
        styles[preferred]
        return preferred
    except KeyError:
        return fallback


def append_blocks(
    document, blocks: list[Block], depth: int = 0, accent: RGBColor = INDIGO
) -> None:
    style_key = min(depth, 1)
    for block in blocks:
        if isinstance(block, ParagraphNode):
            if not block.content:
                document.add_paragraph()
                continue
            paragraph = document.add_paragraph()
            _add_runs(paragraph, block.content)
        elif isinstance(block, HeadingNode):
            level = block.level
            paragraph = document.add_paragraph()
            paragraph.style = document.styles[
                _style_or_fallback(document, f"Heading {level}", "Heading 1")
            ]
            _add_runs(paragraph, block.content)
            for run in paragraph.runs:
                run.font.color.rgb = accent if level > 1 else RGBColor(0x17, 0x19, 0x23)
        elif isinstance(block, CodeBlockNode):
            paragraph = document.add_paragraph()
            run = paragraph.add_run(text_of(block) or " ")
            run.font.name = CODE_FONT
            run.font.size = Pt(9.5)
            _shade(paragraph, "F3F2FF")
            paragraph.paragraph_format.space_after = Pt(8)
        elif isinstance(block, BlockquoteNode):
            for inner in block.content:
                if isinstance(inner, list):
                    continue
                paragraph = document.add_paragraph()
                paragraph.paragraph_format.left_indent = Pt(18)
                _add_runs(paragraph, inner.content if isinstance(inner, (ParagraphNode, HeadingNode)) else [])
                for run in paragraph.runs:
                    run.italic = True
                    run.font.color.rgb = SLATE
        elif isinstance(block, (BulletListNode, OrderedListNode)):
            styles = LIST_STYLES if isinstance(block, BulletListNode) else ORDERED_STYLES
            fallback = _style_or_fallback(
                document, styles[style_key], "List Bullet" if isinstance(block, BulletListNode) else "List Number"
            )
            for item in block.content:
                first = True
                for inner in item.content:
                    if isinstance(inner, list):
                        continue
                    if isinstance(inner, (BulletListNode, OrderedListNode)):
                        append_blocks(document, [inner], depth + 1)
                        continue
                    paragraph = document.add_paragraph()
                    paragraph.style = document.styles[fallback]
                    if isinstance(inner, (ParagraphNode, HeadingNode, CodeBlockNode)):
                        if isinstance(inner, CodeBlockNode):
                            run = paragraph.add_run(text_of(inner))
                            run.font.name = CODE_FONT
                        else:
                            _add_runs(paragraph, inner.content)
                    if not first:
                        paragraph.paragraph_format.space_before = Pt(0)
                    first = False
        elif isinstance(block, HorizontalRuleNode):
            paragraph = document.add_paragraph()
            _bottom_border(paragraph)
        else:  # pragma: no cover - defensive
            continue


def _clear_paragraph(paragraph) -> None:
    for child in list(paragraph._p):
        if child.tag != qn("w:pPr"):
            paragraph._p.remove(child)


def _add_page_number(paragraph) -> None:
    run = paragraph.add_run()
    begin = OxmlElement("w:fldChar")
    begin.set(qn("w:fldCharType"), "begin")
    instr = OxmlElement("w:instrText")
    instr.set(qn("xml:space"), "preserve")
    instr.text = "PAGE"
    end = OxmlElement("w:fldChar")
    end.set(qn("w:fldCharType"), "end")
    run._r.append(begin)
    run._r.append(instr)
    run._r.append(end)


def _apply_letterhead(document, letterhead: dict[str, Any]) -> None:
    align_map = {
        "left": WD_ALIGN_PARAGRAPH.LEFT,
        "center": WD_ALIGN_PARAGRAPH.CENTER,
        "right": WD_ALIGN_PARAGRAPH.RIGHT,
    }
    alignment = align_map.get(str(letterhead.get("header_alignment") or "left"), WD_ALIGN_PARAGRAPH.LEFT)
    for section in document.sections:
        # Header: logo, company name and contact details.
        header = section.header
        header.is_linked_to_previous = False
        head_p = header.paragraphs[0] if header.paragraphs else header.add_paragraph()
        _clear_paragraph(head_p)
        head_p.alignment = alignment
        logo = letterhead.get("logo")
        if logo:
            try:
                logo_run = head_p.add_run()
                logo_run.add_picture(io.BytesIO(logo), width=Inches(0.8))
                head_p.add_run(" ")
            except Exception:  # pragma: no cover - bad image must not fail export
                pass
        company_name = str(letterhead.get("company_name") or "")
        if company_name:
            name_run = head_p.add_run(company_name)
            name_run.bold = True
            name_run.font.size = Pt(13)
            name_run.font.color.rgb = _rgb(letterhead.get("primary_color"), INDIGO)
        if letterhead.get("show_contact_in_header", True):
            lines: list[str] = []
            if letterhead.get("address"):
                lines.append(str(letterhead["address"]))
            contact = " · ".join(
                str(x) for x in (letterhead.get("email"), letterhead.get("phone")) if x
            )
            if contact:
                lines.append(contact)
            secondary = _rgb(letterhead.get("secondary_color"), SLATE)
            for line in lines:
                line_p = header.add_paragraph(line)
                line_p.alignment = alignment
                for run in line_p.runs:
                    run.font.size = Pt(8.5)
                    run.font.color.rgb = secondary

        # Footer: footer text, confidentiality notice, website and page number.
        footer = section.footer
        footer.is_linked_to_previous = False
        foot_p = footer.paragraphs[0] if footer.paragraphs else footer.add_paragraph()
        _clear_paragraph(foot_p)
        bits: list[str] = []
        if letterhead.get("footer_text"):
            bits.append(str(letterhead["footer_text"]))
        if letterhead.get("confidentiality_notice"):
            bits.append(str(letterhead["confidentiality_notice"]))
        if letterhead.get("show_website_in_footer") and letterhead.get("website"):
            bits.append(str(letterhead["website"]))
        if bits:
            foot_run = foot_p.add_run(" · ".join(bits))
            foot_run.font.size = Pt(8.5)
            foot_run.font.color.rgb = SLATE
        if letterhead.get("show_page_numbers"):
            if bits:
                foot_p.add_run("  ")
            page_run = foot_p.add_run("Page ")
            page_run.font.size = Pt(8.5)
            page_run.font.color.rgb = SLATE
            _add_page_number(foot_p)
            for run in foot_p.runs:
                run.font.size = Pt(8.5)
                run.font.color.rgb = SLATE


def _base_document() -> Any:
    document = DocxDocument()
    normal = document.styles["Normal"]
    normal.font.name = "Calibri"
    normal.font.size = Pt(11)
    normal.paragraph_format.space_after = Pt(6)
    normal.paragraph_format.line_spacing = 1.15
    return document


def _load_template(path: str, source: dict[str, Any]):
    from docxtpl import DocxTemplate

    docx_path = Path(path)
    if not docx_path.exists():
        return None, None
    template = DocxTemplate(str(docx_path))
    context = {k: "" if v is None else str(v) for k, v in (source or {}).items()}
    template.render(context, auto_escape=False)
    return template, template.docx


def build_docx(
    content: DocContent,
    *,
    title: str = "Document",
    meta: str | None = None,
    template_path: str | None = None,
    source: dict[str, Any] | None = None,
    show_title: bool = True,
    letterhead: dict[str, Any] | None = None,
) -> bytes:
    document = None
    tpl = None
    if template_path:
        try:
            tpl, document = _load_template(template_path, source or {})
        except Exception:  # pragma: no cover - fall back to a plain document
            document = None
            tpl = None
    if document is None:
        document = _base_document()
        if show_title:
            heading = document.add_heading(title, level=0)
            for run in heading.runs:
                run.font.color.rgb = RGBColor(0x17, 0x19, 0x23)
            if meta:
                p = document.add_paragraph()
                run = p.add_run(meta)
                run.font.size = Pt(8.5)
                run.font.color.rgb = SLATE
                _bottom_border(p)

    accent = _rgb(letterhead.get("primary_color"), INDIGO) if letterhead else INDIGO
    append_blocks(document, content.content, accent=accent)
    if letterhead:
        _apply_letterhead(document, letterhead)

    buffer = io.BytesIO()
    if tpl is not None:
        tpl.docx.save(buffer)
    else:
        document.save(buffer)
    return buffer.getvalue()
