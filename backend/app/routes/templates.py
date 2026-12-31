"""Templates: built-in and user-owned."""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.db import get_db
from app.deps import get_current_user, require_csrf, require_documents
from app.models import Template, User
from app.schemas import TemplateCreateIn, TemplateOut, TemplateSummaryOut
from app.services.content import ContentError, fill_placeholders, parse_content, plain_text

router = APIRouter(
    prefix="/api/templates",
    tags=["templates"],
    dependencies=[Depends(require_csrf), Depends(require_documents)],
)


def _preview(template: Template) -> str:
    try:
        text = plain_text(parse_content(template.structure))
    except ContentError:
        return ""
    text = " ".join(text.split())
    return text[:220]


def _summary(template: Template) -> TemplateSummaryOut:
    return TemplateSummaryOut(
        id=template.id,
        slug=template.slug,
        name=template.name,
        description=template.description,
        category=template.category,
        icon=template.icon,
        is_builtin=template.is_builtin,
        fields=template.fields or [],
        preview=_preview(template),
    )


def _visible(user: User):
    return select(Template).where(
        or_(Template.is_builtin.is_(True), Template.company_id == user.company_id)
    )


def _can_read(template: Template, user: User) -> bool:
    return template.is_builtin or template.company_id == user.company_id


def _out(template: Template) -> TemplateOut:
    summary = _summary(template)
    return TemplateOut(
        **summary.model_dump(),
        structure=template.structure or {},
        letterhead_id=template.letterhead_id,
    )


@router.get("", response_model=list[TemplateSummaryOut])
def list_templates(
    q: str | None = None,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[TemplateSummaryOut]:
    templates = db.scalars(
        _visible(user).order_by(Template.category, Template.name)
    ).all()
    if q:
        needle = q.strip().lower()
        templates = [
            t
            for t in templates
            if needle in t.name.lower() or needle in t.description.lower()
        ]
    return [_summary(t) for t in templates]


@router.get("/{template_id}", response_model=TemplateOut)
def get_template(
    template_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TemplateOut:
    template = db.get(Template, template_id)
    if template is None or not _can_read(template, user):
        raise HTTPException(status_code=404, detail="Template not found")
    return _out(template)


@router.post("", response_model=TemplateOut, status_code=201)
def create_template(
    payload: TemplateCreateIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TemplateOut:
    try:
        structure = parse_content(payload.structure)
    except ContentError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    slug = f"{payload.name.strip().lower().replace(' ', '-')[:60]}-{user.id[:8]}"
    template = Template(
        slug=slug,
        name=payload.name.strip(),
        description=payload.description,
        category=payload.category,
        icon="file",
        is_builtin=False,
        owner_id=user.id,
        company_id=user.company_id,
        structure=structure.model_dump(exclude_none=True),
        fields=[f.model_dump() for f in payload.fields],
    )
    db.add(template)
    db.commit()
    db.refresh(template)
    return _out(template)


@router.post("/{template_id}/preview", response_model=dict)
def preview_template(
    template_id: str,
    values: dict[str, str] | None = None,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    """Fill placeholders so the UI can preview a template before creating a doc."""
    template = db.get(Template, template_id)
    if template is None or not _can_read(template, user):
        raise HTTPException(status_code=404, detail="Template not found")
    filled = fill_placeholders(parse_content(template.structure), values or {})
    return {"content": filled.model_dump(exclude_none=True)}


@router.post("/{template_id}/duplicate", response_model=TemplateOut, status_code=201)
def duplicate_template(
    template_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TemplateOut:
    """Duplicate a system or company template into a company-owned editable copy."""
    src = db.get(Template, template_id)
    if src is None or not _can_read(src, user):
        raise HTTPException(status_code=404, detail="Template not found")
    slug = f"{src.slug}-copy-{uuid.uuid4().hex[:6]}"
    copy = Template(
        slug=slug,
        name=f"{src.name} (Copy)",
        description=src.description,
        category=src.category,
        icon=src.icon,
        is_builtin=False,
        owner_id=user.id,
        company_id=user.company_id,
        structure=src.structure,
        fields=src.fields or [],
        letterhead_id=src.letterhead_id,
    )
    db.add(copy)
    db.commit()
    db.refresh(copy)
    return _out(copy)


@router.patch("/{template_id}", response_model=TemplateOut)
def update_template(
    template_id: str,
    payload: dict,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TemplateOut:
    template = db.get(Template, template_id)
    if template is None or template.is_builtin or template.company_id != user.company_id:
        raise HTTPException(status_code=404, detail="Editable company template not found")
    # Accept the camelCase API convention used by the frontend.
    if "letterheadId" in payload and "letterhead_id" not in payload:
        payload["letterhead_id"] = payload.pop("letterheadId")
    else:
        payload.pop("letterheadId", None)
    if "letterhead_id" in payload and payload["letterhead_id"] is not None:
        from app.models import CompanyLetterhead
        lh = db.get(CompanyLetterhead, payload["letterhead_id"])
        if lh is None or lh.company_id != user.company_id:
            raise HTTPException(status_code=404, detail="Letterhead not found")
    for field in ("name", "description", "category", "icon", "structure", "fields", "letterhead_id", "is_archived"):
        if field in payload:
            setattr(template, field, payload[field])
    template.version += 1
    db.commit()
    db.refresh(template)
    return _out(template)


@router.delete("/{template_id}", status_code=204)
def delete_template(
    template_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> None:
    template = db.get(Template, template_id)
    if template is None or template.is_builtin or template.company_id != user.company_id:
        raise HTTPException(status_code=404, detail="Deletable company template not found")
    db.delete(template)
    db.commit()
