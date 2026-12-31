"""Export execution: render -> upload -> record metadata.

Runs inside a Celery worker in production and inline in development/tests.
The storage provider is reached only through the storage adapter.
"""

from __future__ import annotations

import base64
import html as html_lib
import logging
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from app.config import settings
from app.db import SessionLocal
from app.models import Document, Export
from app.services.content import parse_content, to_html, plain_text
from app.services.export import build_docx, render_pdf_from_docx, render_pdf_from_html
from app.services.storage import get_storage

_logger = logging.getLogger(__name__)

DOCX_MIME = (
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
)
PDF_MIME = "application/pdf"

MIME_BY_FORMAT = {"docx": DOCX_MIME, "pdf": PDF_MIME}


def _block_plain_text(node: Any) -> str:
    if isinstance(node, dict):
        text = node.get("text") or ""
        children = node.get("content") or []
        return text + "".join(_block_plain_text(c) for c in children)
    return ""


def _content_starts_with_title(content: DocumentContent, title: str) -> bool:
    if not content.content or not title:
        return False
    first = content.content[0]
    if not isinstance(first, dict) or first.get("type") != "heading":
        return False
    return _block_plain_text(first).strip().lower() == title.strip().lower()


def export_file_name(title: str, fmt: str) -> str:
    slug = re.sub(r"[^A-Za-z0-9]+", "-", title or "document").strip("-").lower()
    slug = slug[:60] or "document"
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d")
    return f"{slug}-{stamp}.{fmt}"


def _meta_line(document: Document) -> str:
    stamp = datetime.now(timezone.utc).strftime("%d %b %Y")
    words = document.word_count or 0
    return f"{document.title} · {words} words · exported {stamp}"


def _resolve_letterhead(db, document: Document) -> tuple[dict[str, Any] | None, Any, Any]:
    """Return the letterhead context, branding row and company row.

    ``document.use_letterhead`` decides if a letterhead is used at all.
    When it is on, the document's chosen letterhead is used, with the
    company default as fallback.
    """
    from sqlalchemy import select
    from app.models import Company, CompanyBranding, CompanyLetterhead

    branding = None
    company = None
    if document.company_id:
        company = db.get(Company, document.company_id)
        branding = db.scalar(
            select(CompanyBranding).where(CompanyBranding.company_id == document.company_id)
        )

    letterhead = None
    if document.company_id and getattr(document, "use_letterhead", True):
        if document.letterhead_id:
            candidate = db.get(CompanyLetterhead, document.letterhead_id)
            if candidate is not None and candidate.company_id == document.company_id:
                letterhead = candidate
        if letterhead is None:
            letterhead = db.scalar(
                select(CompanyLetterhead).where(
                    CompanyLetterhead.company_id == document.company_id,
                    CompanyLetterhead.is_default.is_(True),
                )
            )
    if letterhead is None:
        return None, branding, company

    logo_bytes = None
    logo_mime = None
    if branding and branding.logo_storage_key:
        try:
            logo_bytes = get_storage().read(branding.logo_storage_key)
            logo_mime = branding.logo_mime_type or "image/png"
        except Exception:  # noqa: BLE001 - missing logo must not fail export
            logo_bytes = None
            logo_mime = None

    ctx = {
        "name": letterhead.name,
        "company_name": (
            branding.company_name
            if branding and branding.company_name
            else (company.name if company else "")
        ),
        "address": (
            branding.address
            if branding and branding.address
            else (company.address if company else "")
        ),
        "email": (
            branding.email
            if branding and branding.email
            else (company.contact_email if company else "")
        ),
        "phone": (
            branding.phone
            if branding and branding.phone
            else (company.phone if company else "")
        ),
        "website": branding.website if branding else "",
        "primary_color": (branding.primary_color if branding else "") or "",
        "secondary_color": (branding.secondary_color if branding else "") or "",
        "logo": logo_bytes,
        "logo_mime": logo_mime,
        "header_alignment": letterhead.header_alignment or "left",
        "header_layout": letterhead.header_layout or "logo_left",
        "show_contact_in_header": bool(letterhead.show_contact_in_header),
        "footer_text": letterhead.footer_text or "",
        "show_website_in_footer": bool(letterhead.show_website_in_footer),
        "show_page_numbers": bool(letterhead.show_page_numbers),
        "confidentiality_notice": letterhead.confidentiality_notice or "",
    }
    return ctx, branding, company


def _letterhead_header_html(ctx: dict[str, Any]) -> str:
    esc = html_lib.escape
    align = str(ctx.get("header_alignment") or "left")
    if align not in ("left", "center", "right"):
        align = "left"
    pieces: list[str] = []
    if ctx.get("logo"):
        encoded = base64.b64encode(ctx["logo"]).decode("ascii")
        mime = str(ctx.get("logo_mime") or "image/png")
        pieces.append(
            f'<img src="data:{mime};base64,{encoded}" '
            'style="height:34px;max-width:140px;vertical-align:middle;margin-right:10px;" />'
        )
    company_name = esc(str(ctx.get("company_name") or ""))
    primary = str(ctx.get("primary_color") or "").strip()
    if not (primary.startswith("#") and len(primary) == 7):
        primary = "#302c7a"
    pieces.append(
        f'<span style="font-size:13pt;font-weight:600;color:{esc(primary)};vertical-align:middle;">'
        f"{company_name}</span>"
    )
    detail_lines: list[str] = []
    if ctx.get("show_contact_in_header", True):
        if ctx.get("address"):
            detail_lines.append(esc(str(ctx["address"])))
        contact = " · ".join(
            esc(str(x)) for x in (ctx.get("email"), ctx.get("phone")) if x
        )
        if contact:
            detail_lines.append(contact)
    details = ""
    if detail_lines:
        details = (
            '<div style="font-size:8pt;color:#474554;margin-top:2px;">'
            + "<br/>".join(detail_lines)
            + "</div>"
        )
    return (
        '<div style="width:100%;box-sizing:border-box;padding:0 18mm;'
        'font-family:Arial,Helvetica,sans-serif;color:#171923;'
        f'text-align:{align};">'
        f"<div>{''.join(pieces)}</div>{details}"
        '<div style="border-bottom:1px solid #e6e8ef;margin-top:6px;"></div>'
        "</div>"
    )


def _letterhead_footer_html(ctx: dict[str, Any]) -> str:
    esc = html_lib.escape
    bits: list[str] = []
    if ctx.get("footer_text"):
        bits.append(esc(str(ctx["footer_text"])))
    if ctx.get("confidentiality_notice"):
        bits.append(esc(str(ctx["confidentiality_notice"])))
    if ctx.get("show_website_in_footer") and ctx.get("website"):
        bits.append(esc(str(ctx["website"])))
    left = " · ".join(bits)
    page = (
        'Page <span class="pageNumber"></span> of <span class="totalPages"></span>'
        if ctx.get("show_page_numbers")
        else ""
    )
    return (
        '<div style="width:100%;box-sizing:border-box;padding:0 18mm;'
        'font-family:Arial,Helvetica,sans-serif;font-size:8pt;color:#474554;">'
        '<div style="border-top:1px solid #e6e8ef;padding-top:4px;display:flex;'
        'justify-content:space-between;gap:12px;">'
        f"<span>{left}</span><span>{page}</span>"
        "</div></div>"
    )


def perform_export(export_id: str) -> dict[str, Any]:
    db = SessionLocal()
    export: Export | None = None
    try:
        export = db.get(Export, export_id)
        if export is None:
            raise ValueError(f"export {export_id} not found")
        document = db.get(Document, export.document_id)
        if document is None:
            raise ValueError("document missing")

        export.status = "running"
        db.commit()

        content = parse_content(document.content)
        template_path: str | None = None
        if document.template_id:
            from app.models import Template

            template = db.get(Template, document.template_id)
            if template is not None and template.docx_path:
                template_path = template.docx_path

        fmt = export.format
        renderer = "python-docx"

        # Resolve company branding & letterhead
        letterhead, branding, company = _resolve_letterhead(db, document)
        meta_line = _meta_line(document)
        if branding and branding.company_name:
            parts = [branding.company_name]
            if branding.email:
                parts.append(branding.email)
            if branding.phone:
                parts.append(branding.phone)
            meta_line = " · ".join(parts)
        elif company is not None and company.name:
            parts = [company.name]
            if company.contact_email:
                parts.append(company.contact_email)
            if company.phone:
                parts.append(company.phone)
            meta_line = " · ".join(parts)

        show_title = not _content_starts_with_title(content, document.title)

        if fmt == "docx":
            data = build_docx(
                content,
                title=document.title,
                meta=meta_line,
                template_path=template_path,
                source=document.source,
                show_title=show_title,
                letterhead=letterhead,
            )
        else:
            if settings.pdf_renderer == "libreoffice":
                docx_bytes = build_docx(
                    content,
                    title=document.title,
                    meta=meta_line,
                    template_path=template_path,
                    source=document.source,
                    show_title=show_title,
                    letterhead=letterhead,
                )
                data = render_pdf_from_docx(docx_bytes, binary=settings.libreoffice_bin)
                renderer = "libreoffice"
            else:
                html = to_html(
                    content,
                    title=document.title,
                    meta=meta_line,
                    include_document_title=show_title,
                )
                header_html = _letterhead_header_html(letterhead) if letterhead else None
                footer_html = _letterhead_footer_html(letterhead) if letterhead else None
                margins = (
                    {"top": "34mm", "bottom": "24mm", "left": "18mm", "right": "18mm"}
                    if letterhead
                    else None
                )
                data = render_pdf_from_html(
                    html,
                    header_template=header_html,
                    footer_template=footer_html,
                    margins=margins,
                )
                renderer = "playwright"

        storage = get_storage()
        stored = storage.upload(
            data,
            filename=export.file_name,
            content_type=MIME_BY_FORMAT[fmt],
        )
        export.status = "succeeded"
        export.storage_backend = storage.name
        export.storage_key = stored.key
        export.storage_url = stored.url
        export.size_bytes = stored.size
        export.renderer = renderer
        export.error = None
        export.completed_at = datetime.now(timezone.utc)
        db.commit()
        return {"id": export.id, "status": "succeeded", "size": stored.size}
    except Exception as exc:  # noqa: BLE001 - job failures are recorded, not raised
        db.rollback()
        _logger.exception(
            "export %s failed while rendering/uploading: %s", export_id, exc
        )
        if export is not None:
            export = db.get(Export, export.id)
            if export is not None:
                export.status = "failed"
                export.error = str(exc)[:2000]
                export.completed_at = datetime.now(timezone.utc)
                db.commit()
        return {"id": export_id, "status": "failed", "error": str(exc)}
    finally:
        db.close()
