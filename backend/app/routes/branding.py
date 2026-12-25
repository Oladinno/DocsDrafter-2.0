"""Company Branding & Letterhead management endpoints."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import RedirectResponse, Response
from pydantic import BaseModel, Field
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.db import get_db
from app.deps import get_current_user
from app.models import Company, CompanyBranding, CompanyLetterhead, User
from app.services.file_validation import validate_upload
from app.services.storage import get_storage
from app.tenancy import COMPANY_ADMIN_ROLES, DIRECTORY_READ_ROLES, enforce_tenant, record_audit, same_company

router = APIRouter(prefix="/api/company/branding", tags=["branding"])


class BrandingUpdateIn(BaseModel):
    company_name: str | None = Field(default=None, max_length=160)
    registered_name: str | None = Field(default=None, max_length=200)
    address: str | None = None
    email: str | None = Field(default=None, max_length=320)
    phone: str | None = Field(default=None, max_length=40)
    website: str | None = Field(default=None, max_length=255)
    registration_number: str | None = Field(default=None, max_length=80)
    primary_color: str | None = Field(default=None, max_length=20)
    secondary_color: str | None = Field(default=None, max_length=20)


class LetterheadIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    category: str = Field(default="general", max_length=60)
    is_default: bool = False
    header_layout: str = Field(default="logo_left", pattern="^(logo_left|logo_center|logo_right|split)$")
    logo_position: str = Field(default="left", pattern="^(left|center|right)$")
    name_position: str = Field(default="left", pattern="^(left|center|right)$")
    header_alignment: str = Field(default="left", pattern="^(left|center|right)$")
    header_spacing: int = Field(default=16, ge=0, le=64)
    show_contact_in_header: bool = True
    footer_text: str = ""
    show_contact_in_footer: bool = True
    show_website_in_footer: bool = True
    show_page_numbers: bool = True
    confidentiality_notice: str = ""
    reference_prefix: str = Field(default="DOC", max_length=40)


def _get_or_create_branding(db: Session, company: Company) -> CompanyBranding:
    b = db.scalar(select(CompanyBranding).where(CompanyBranding.company_id == company.id))
    if b is None:
        b = CompanyBranding(
            company_id=company.id,
            company_name=company.name,
            registered_name=company.name,
            address=company.address or "",
            email=company.contact_email or "",
            phone=company.phone or "",
        )
        db.add(b)
        db.commit()
        db.refresh(b)
    return b


def _branding_out(b: CompanyBranding) -> dict[str, Any]:
    return {
        "id": b.id,
        "company_id": b.company_id,
        "company_name": b.company_name,
        "registered_name": b.registered_name,
        "address": b.address,
        "email": b.email,
        "phone": b.phone,
        "website": b.website,
        "registration_number": b.registration_number,
        "primary_color": b.primary_color,
        "secondary_color": b.secondary_color,
        "has_logo": bool(b.logo_storage_key),
        "updated_at": b.updated_at,
    }


def _letterhead_out(lh: CompanyLetterhead) -> dict[str, Any]:
    return {
        "id": lh.id,
        "company_id": lh.company_id,
        "name": lh.name,
        "category": lh.category,
        "is_default": lh.is_default,
        "header_layout": lh.header_layout,
        "logo_position": lh.logo_position,
        "name_position": lh.name_position,
        "header_alignment": lh.header_alignment,
        "header_spacing": lh.header_spacing,
        "show_contact_in_header": lh.show_contact_in_header,
        "footer_text": lh.footer_text,
        "show_contact_in_footer": lh.show_contact_in_footer,
        "show_website_in_footer": lh.show_website_in_footer,
        "show_page_numbers": lh.show_page_numbers,
        "confidentiality_notice": lh.confidentiality_notice,
        "reference_prefix": lh.reference_prefix,
        "created_at": lh.created_at,
        "updated_at": lh.updated_at,
    }


@router.get("")
def get_branding(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    company = enforce_tenant(user, db, roles=DIRECTORY_READ_ROLES)
    return _branding_out(_get_or_create_branding(db, company))


@router.patch("")
def update_branding(
    payload: BrandingUpdateIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    company = enforce_tenant(user, db, roles=COMPANY_ADMIN_ROLES)
    b = _get_or_create_branding(db, company)
    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(b, k, v)
    record_audit(db, actor_id=user.id, company_id=company.id, action="branding.updated", entity_type="company_branding", entity_id=b.id)
    db.commit()
    db.refresh(b)
    return _branding_out(b)


@router.post("/logo")
async def upload_logo(
    file: UploadFile = File(...),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    company = enforce_tenant(user, db, roles=COMPANY_ADMIN_ROLES)
    data = await file.read()
    safe_name, ext, mime = validate_upload(data, file.filename, file.content_type)
    if ext not in ("png", "jpg", "jpeg", "webp"):
        raise HTTPException(status_code=415, detail="Logo must be PNG, JPG, or WEBP")
    storage = get_storage()
    stored = storage.upload(data, filename=safe_name, content_type=mime)

    b = _get_or_create_branding(db, company)
    b.logo_storage_key = stored.key
    b.logo_storage_backend = storage.name
    b.logo_mime_type = mime
    db.commit()
    db.refresh(b)
    return _branding_out(b)


@router.get("/logo")
def get_logo(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    company = enforce_tenant(user, db, roles=DIRECTORY_READ_ROLES)
    b = _get_or_create_branding(db, company)
    if not b.logo_storage_key:
        raise HTTPException(status_code=404, detail="No logo uploaded")
    storage = get_storage()
    signed = storage.signed_url(b.logo_storage_key, expires_in=300)
    if signed:
        return RedirectResponse(url=signed, status_code=307)
    data = storage.read(b.logo_storage_key)
    return Response(content=data, media_type=b.logo_mime_type or "image/png")


@router.get("/letterheads")
def list_letterheads(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    company = enforce_tenant(user, db, roles=DIRECTORY_READ_ROLES)
    rows = db.scalars(
        select(CompanyLetterhead)
        .where(CompanyLetterhead.company_id == company.id)
        .order_by(CompanyLetterhead.is_default.desc(), CompanyLetterhead.created_at.desc())
    ).all()
    return [_letterhead_out(lh) for lh in rows]


@router.post("/letterheads", status_code=201)
def create_letterhead(
    payload: LetterheadIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    company = enforce_tenant(user, db, roles=COMPANY_ADMIN_ROLES)
    if payload.is_default:
        db.execute(
            update(CompanyLetterhead)
            .where(CompanyLetterhead.company_id == company.id)
            .values(is_default=False)
        )
    lh = CompanyLetterhead(company_id=company.id, **payload.model_dump())
    db.add(lh)
    db.commit()
    db.refresh(lh)
    return _letterhead_out(lh)


@router.patch("/letterheads/{letterhead_id}")
def update_letterhead(
    letterhead_id: str,
    payload: LetterheadIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    company = enforce_tenant(user, db, roles=COMPANY_ADMIN_ROLES)
    lh = db.get(CompanyLetterhead, letterhead_id)
    same_company(lh, company.id, "Letterhead")
    if payload.is_default:
        db.execute(
            update(CompanyLetterhead)
            .where(CompanyLetterhead.company_id == company.id)
            .values(is_default=False)
        )
    for k, v in payload.model_dump().items():
        setattr(lh, k, v)
    db.commit()
    db.refresh(lh)
    return _letterhead_out(lh)


@router.delete("/letterheads/{letterhead_id}", status_code=204)
def delete_letterhead(
    letterhead_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    company = enforce_tenant(user, db, roles=COMPANY_ADMIN_ROLES)
    lh = db.get(CompanyLetterhead, letterhead_id)
    same_company(lh, company.id, "Letterhead")
    db.delete(lh)
    db.commit()
    return Response(status_code=204)
