"""Template and document context for the AI writing assistant.

Builds bounded, human-readable context that is sent with AI requests so the
model knows which application template a document came from, how the template
is structured, and what fields it exposes.
"""

from __future__ import annotations

from typing import Any

from app.models import Template
from app.services.content import ContentError, parse_content, plain_text

MAX_FIELDS_CHARS = 4000
MAX_OUTLINE_CHARS = 12000
MAX_DOCUMENT_CHARS = 6000


def _node_text(node: Any) -> str:
    if isinstance(node, dict):
        if node.get("type") == "text":
            return str(node.get("text", ""))
        return "".join(_node_text(child) for child in node.get("content", []) or [])
    if isinstance(node, list):
        return "".join(_node_text(child) for child in node)
    return ""


def _render_blocks(blocks: list[Any], indent: int = 0) -> list[str]:
    lines: list[str] = []
    for block in blocks:
        if not isinstance(block, dict):
            continue
        block_type = block.get("type")
        if block_type == "heading":
            level = int((block.get("attrs") or {}).get("level") or 2)
            text = _node_text(block).strip()
            if text:
                lines.append("#" * max(1, min(level, 6)) + " " + text)
        elif block_type == "paragraph":
            text = _node_text(block).strip()
            if text:
                lines.append(text)
        elif block_type in {"bulletList", "orderedList"}:
            for index, item in enumerate(block.get("content", []) or [], start=1):
                if not isinstance(item, dict):
                    continue
                inner = _render_blocks(item.get("content", []) or [], indent + 2)
                marker = "- " if block_type == "bulletList" else f"{index}. "
                if inner:
                    lines.append(" " * indent + marker + inner[0].strip())
                    for extra in inner[1:]:
                        lines.append(" " * (indent + 2) + extra.strip())
        elif block_type == "blockquote":
            for line in _render_blocks(block.get("content", []) or [], indent):
                lines.append(" " * indent + "> " + line.strip())
        elif block_type == "codeBlock":
            text = _node_text(block).strip()
            if text:
                lines.append(" " * indent + "```\n" + text + "\n```")
        elif block_type == "horizontalRule":
            lines.append(" " * indent + "---")
    return lines


def format_template_fields(fields: list[Any] | None) -> str:
    lines: list[str] = []
    for field in fields or []:
        if isinstance(field, dict):
            key = str(field.get("key") or "").strip()
            label = str(field.get("label") or key).strip()
            kind = str(field.get("kind") or "string").strip()
            required = bool(field.get("required"))
        else:
            key = str(getattr(field, "key", "") or "").strip()
            label = str(getattr(field, "label", "") or key).strip()
            kind = str(getattr(field, "kind", "") or "string").strip()
            required = bool(getattr(field, "required", False))
        if not label:
            continue
        suffix = f" ({'required' if required else 'optional'}, {kind})"
        line = f"- {label}"
        if key:
            line += " {{" + key + "}}"
        lines.append(line + suffix)
    return "\n".join(lines)[:MAX_FIELDS_CHARS]


def format_template_outline(structure: Any) -> str:
    if not isinstance(structure, dict):
        return ""
    blocks = structure.get("content") or []
    if not isinstance(blocks, list):
        return ""
    return "\n".join(_render_blocks(blocks))[:MAX_OUTLINE_CHARS]


def build_template_context(template: Template) -> dict[str, str]:
    """Return AIRequest-compatible fields describing a template."""
    fields = template.fields if isinstance(template.fields, list) else []
    return {
        "template_id": str(template.id),
        "template_name": str(template.name or "")[:255],
        "template_category": str(template.category or "")[:160],
        "template_description": str(template.description or "")[:2000],
        "template_fields": format_template_fields(fields),
        "template_outline": format_template_outline(template.structure or {}),
    }


def document_context(content: Any) -> str:
    """Plain-text snapshot of the current document for AI context."""
    if not content:
        return ""
    try:
        text = plain_text(parse_content(content))
    except ContentError:
        return ""
    return text.strip()[:MAX_DOCUMENT_CHARS]
