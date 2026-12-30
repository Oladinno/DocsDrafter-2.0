"""AI operations: draft, rewrite, expand, summarize.

Structured model output is validated against :class:`AIDocContent` before it is
returned to a caller or written to a document; one repair round-trip is issued
when validation fails.
"""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field

from app.services.ai.provider import AIError, AIProvider, get_provider
from app.services.content import (
    AIDocContent,
    ContentError,
    DocContent,
    plain_text,
    parse_ai_content,
    parse_content,
)

Operation = Literal[
    "draft",
    "rewrite",
    "expand",
    "summarize",
    "improve_grammar",
    "make_professional",
    "formalize",
    "simplify",
]

OPERATIONS: tuple[Operation, ...] = (
    "draft",
    "rewrite",
    "expand",
    "summarize",
    "improve_grammar",
    "make_professional",
    "formalize",
    "simplify",
)

BASE_RULES = (
    "You are the writing engine of a document editor. Return ONLY a JSON object "
    'of the form {"type":"doc","content":[...]} using these block types: '
    "paragraph, heading (attrs.level 1-6), bulletList, orderedList. "
    "List items must contain paragraph blocks. Plain text only inside blocks - "
    "no markdown syntax, no HTML, no commentary outside the JSON. "
    "Never emit an empty document."
)

PROMPTS: dict[Operation, str] = {
    "draft": (
        "Draft a complete, well-structured document for the request below. "
        "Start with an optional heading only if the document calls for one, then "
        "use clear sections: short paragraphs, and lists where they genuinely help. "
        "Be specific and concrete rather than generic filler."
    ),
    "rewrite": (
        "Rewrite the selection below. Keep its meaning, improve clarity, flow and "
        "precision, and follow any instruction given. Return only the rewritten "
        "blocks - no preamble, no heading unless the original had one."
    ),
    "expand": (
        "Expand the selection below with additional useful detail, examples or "
        "follow-on reasoning, following any instruction given. Return only the new "
        "blocks that should be added, continuing the tone of the selection."
    ),
    "summarize": (
        "Summarize the selection below. Lead with the key point, use short "
        "paragraphs or a bullet list, and keep it substantially shorter than the "
        "source. Return only the summary blocks."
    ),
    "improve_grammar": (
        "Fix all grammar, spelling, and punctuation errors in the selection below "
        "while preserving its exact meaning and facts. Return only the corrected blocks."
    ),
    "make_professional": (
        "Rewrite the selection below in a polished, corporate, professional HR tone "
        "without inventing any new facts, dates, or numbers. Return only the rewritten blocks."
    ),
    "formalize": (
        "Rewrite the selection below in formal, executive business language suitable "
        "for official correspondence. Return only the rewritten blocks."
    ),
    "simplify": (
        "Simplify the selection below so it is clear, concise, and easy to read "
        "without losing any key facts. Return only the simplified blocks."
    ),
}


class AIRequest(BaseModel):
    operation: Operation
    prompt: str = Field(default="", max_length=8000)
    selection: str = Field(default="", max_length=20000)
    instructions: str = Field(default="", max_length=2000)
    title: str = Field(default="", max_length=255)
    surrounding: str = Field(default="", max_length=6000)
    # Server-populated context for documents created from an application
    # template. Clients never send these directly; routes/ai.py loads them from
    # the document and its template.
    template_id: str | None = None
    template_name: str = Field(default="", max_length=255)
    template_category: str = Field(default="", max_length=160)
    template_description: str = Field(default="", max_length=2000)
    template_fields: str = Field(default="", max_length=4000)
    template_outline: str = Field(default="", max_length=12000)


def available_operations() -> list[dict[str, str]]:
    return [
        {"id": "draft", "label": "Draft document", "hint": "Generate a full draft from a brief"},
        {"id": "rewrite", "label": "Rewrite", "hint": "Rewrite the selected text"},
        {"id": "expand", "label": "Expand", "hint": "Add detail to the selected text"},
        {"id": "summarize", "label": "Summarize", "hint": "Condense the selected text"},
        {"id": "improve_grammar", "label": "Improve grammar", "hint": "Fix grammar and spelling"},
        {"id": "make_professional", "label": "Make professional", "hint": "Polish into corporate HR tone"},
        {"id": "formalize", "label": "Formalize", "hint": "Use formal executive language"},
        {"id": "simplify", "label": "Simplify", "hint": "Make clearer and more concise"},
    ]


def _has_template_context(req: AIRequest) -> bool:
    return bool(
        req.template_name
        or req.template_outline
        or req.template_fields
        or req.template_description
    )


def _template_block(req: AIRequest) -> str:
    if not _has_template_context(req):
        return ""
    parts = [
        "TEMPLATE CONTEXT (the document is based on this application template):"
    ]
    if req.template_name:
        label = req.template_name
        if req.template_category:
            label += f" (category: {req.template_category})"
        parts.append(f"Template: {label}")
    if req.template_description:
        parts.append(f"Template description: {req.template_description}")
    if req.template_fields:
        parts.append(
            "Template fields (variables the template was designed to collect):\n"
            + req.template_fields
        )
    if req.template_outline:
        parts.append(
            "Template structure / outline:\n" + req.template_outline
        )
    if req.operation == "draft":
        parts.append(
            "Write the document so it fits this template. Follow the template's "
            "section order and heading hierarchy, cover every substantive "
            "section, and keep lists where the template uses lists. Use the "
            "known details from the brief and existing document content; do not "
            "invent unverified names, dates, or figures. Do not output literal "
            "{{...}} placeholder tokens unless the user explicitly asks for a "
            "blank template."
        )
    else:
        parts.append(
            "Keep the result consistent with this template's document type, "
            "tone, terminology and formatting conventions. Preserve any literal "
            "{{...}} placeholder tokens that appear in the selection."
        )
    return "\n\n".join(parts)


def _user_message(req: AIRequest) -> str:
    parts: list[str] = []
    if req.template_name:
        template_label = req.template_name
        if req.template_category:
            template_label += f" ({req.template_category})"
        parts.append(f"Active template: {template_label}")
    if req.operation == "draft":
        parts.append(f"Brief:\n{req.prompt.strip() or 'A general document'}")
        if req.title:
            parts.append(f"Working title: {req.title}")
        if req.surrounding:
            parts.append(f"Existing content to build on:\n{req.surrounding}")
    else:
        if req.selection:
            parts.append(f"Selection:\n{req.selection}")
        if req.prompt:
            parts.append(f"Request:\n{req.prompt}")
        if req.instructions:
            parts.append(f"Instructions:\n{req.instructions}")
        if req.title:
            parts.append(f"Document title: {req.title}")
        if req.surrounding:
            parts.append(f"Document context:\n{req.surrounding}")
    return "\n\n".join(parts) or "Nothing supplied."


def _schema() -> dict[str, Any]:
    return AIDocContent.model_json_schema()


def run_operation(
    req: AIRequest, *, provider: AIProvider | None = None, max_repairs: int = 1
) -> dict[str, Any]:
    """Call the provider and return ``{"content": <doc json>, "blocks": [...]}``."""
    provider = provider or get_provider()
    system = (
        f"{BASE_RULES}\n\nOperation: {req.operation}\n\n{PROMPTS[req.operation]}"
    )
    template_block = _template_block(req)
    if template_block:
        system = f"{system}\n\n{template_block}"
    user = _user_message(req)
    schema = _schema()

    last_error: Exception | None = None
    for attempt in range(max_repairs + 1):
        try:
            raw = provider.complete_json(system=system, user=user, schema=schema)
        except AIError as exc:
            last_error = exc
            continue
        try:
            parsed = parse_ai_content(raw)
        except ContentError as exc:
            last_error = exc
            user = (
                f"{_user_message(req)}\n\nYour previous answer was rejected: {exc}. "
                "Return a corrected JSON object only."
            )
            continue
        if not parsed.content:
            last_error = AIError("model returned an empty document")
            user = (
                f"{_user_message(req)}\n\nYour previous answer had an empty "
                "content array. Return a corrected JSON object only."
            )
            continue
        doc = DocContent(content=parsed.content)
        if not plain_text(doc).strip():
            last_error = AIError("model returned a document with no text")
            user = (
                f"{_user_message(req)}\n\nYour previous answer contained no "
                "visible text. Return a corrected JSON object only."
            )
            continue
        return {
            "content": doc.model_dump(exclude_none=True),
            "blocks": [b.model_dump(exclude_none=True) for b in doc.content],
            "provider": provider.name,
            "plainText": plain_text(doc),
        }

    raise AIError(str(last_error) if last_error else "AI generation failed")


def parse_structured(data: Any) -> DocContent:
    """Validate already-known JSON (e.g. saved drafts) into typed content."""
    return parse_content(data)
