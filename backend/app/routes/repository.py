"""Centralized Document Repository: folders, file uploads, versions, permissions, and sharing."""

from __future__ import annotations

import re
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import RedirectResponse, Response
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.db import get_db
from app.deps import get_current_user
from app.models import (
    Candidate,
    Document,
    DocumentCategory,
    DocumentFolder,
    DocumentPermission,
    DocumentShare,
    Employee,
    UploadedFile,
    UploadedFileVersion,
    User,
    utcnow,
)
from app.services.file_validation import validate_upload
from app.services.storage import get_storage
from app.tenancy import (
    COMPANY_ADMIN_ROLES,
    DIRECTORY_READ_ROLES,
    RECRUITMENT_ROLES,
    enforce_tenant,
    record_audit,
    same_company,
)

REPO_READ_ROLES = DIRECTORY_READ_ROLES | RECRUITMENT_ROLES

router = APIRouter(prefix="/api/repository", tags=["repository"])

DEFAULT_CATEGORIES = [
    ("Company Policies", "company-policies", "company"),
    ("SOPs & Manuals", "sops-manuals", "company"),
    ("Business Agreements", "business-agreements", "company"),
    ("Employee Contracts", "employee-contracts", "employee"),
    ("Qualifications & Certs", "qualifications-certs", "employee"),
    ("Identification", "identification", "employee"),
    ("Recruitment & CVs", "recruitment-cvs", "recruitment"),
    ("General", "general", "general"),
]


class CategoryCreateIn(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    scope: str = Field(default="general", pattern="^(company|employee|recruitment|general)$")
    description: str = Field(default="", max_length=500)


class FolderCreateIn(BaseModel):
    name: str = Field(min_length=1, max_length=140)
    parent_id: str | None = None
    scope: str = Field(default="company", pattern="^(company|employee|recruitment|general)$")
    access_level: str = Field(default="company", pattern="^(company|department|restricted|employee)$")
    department_id: str | None = None


class FolderUpdateIn(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=140)
    parent_id: str | None = None
    access_level: str | None = Field(default=None, pattern="^(company|department|restricted|employee)$")
    is_archived: bool | None = None


class FileUpdateIn(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=255)
    folder_id: str | None = None
    category_slug: str | None = None
    access_level: str | None = Field(default=None, pattern="^(company|department|restricted|employee)$")
    is_archived: bool | None = None
    is_deleted: bool | None = None


class PermissionItemIn(BaseModel):
    user_id: str | None = None
    role: str | None = None
    can_view: bool = True
    can_download: bool = True
    can_edit: bool = False
    can_delete: bool = False
    can_share: bool = False


class ShareCreateIn(BaseModel):
    shared_with_user_id: str
    can_download: bool = True
    expires_at: datetime | None = None


def _can_access_file(
    db: Session,
    user: User,
    f: UploadedFile,
    *,
    need_edit: bool = False,
    need_download: bool = False,
) -> bool:
    if user.role in COMPANY_ADMIN_ROLES:
        return True
    # Explicit permission records are authoritative over access-level
    # shortcuts. A user-specific record wins over a role record.
    perms = db.scalars(
        select(DocumentPermission).where(
            DocumentPermission.file_id == f.id,
            or_(DocumentPermission.user_id == user.id, DocumentPermission.role == user.role),
        )
    ).all()
    perm = next((p for p in perms if p.user_id == user.id), perms[0] if perms else None)
    if perm is not None:
        if need_edit:
            return bool(perm.can_edit)
        if need_download:
            return bool(perm.can_download)
        return bool(perm.can_view)
    # Recruiters may open CVs attached to candidates in their company
    # (application-scoped; no edit, and explicit deny above still wins).
    if not need_edit and user.role == "recruiter" and f.candidate_id:
        candidate = db.get(Candidate, f.candidate_id)
        if candidate is not None and candidate.company_id == f.company_id:
            return True
    # Shares: honored only if unexpired; download requires can_download.
    if not need_edit:
        share = db.scalar(
            select(DocumentShare).where(
                DocumentShare.file_id == f.id,
                DocumentShare.shared_with_user_id == user.id,
            )
        )
        if share is not None:
            if share.expires_at is None or share.expires_at.replace(tzinfo=timezone.utc) > utcnow():
                return bool(share.can_download) if need_download else True
            # Expired share grants nothing; fall through to access-level rules.
    # Fallback shortcuts (no explicit record either way).
    if f.uploaded_by_id == user.id:
        return True
    if not need_edit and f.access_level == "company":
        return True
    if not need_edit and f.access_level == "employee" and f.employee_id:
        emp = db.get(Employee, f.employee_id)
        if emp is not None and emp.user_id == user.id:
            return True
    return False


def _file_out(f: UploadedFile) -> dict[str, Any]:
    return {
        "id": f.id,
        "company_id": f.company_id,
        "folder_id": f.folder_id,
        "employee_id": f.employee_id,
        "candidate_id": f.candidate_id,
        "category_slug": f.category_slug,
        "title": f.title,
        "original_filename": f.original_filename,
        "mime_type": f.mime_type,
        "extension": f.extension,
        "size_bytes": f.size_bytes,
        "access_level": f.access_level,
        "uploaded_by_id": f.uploaded_by_id,
        "version_counter": f.version_counter,
        "is_archived": f.is_archived,
        "is_deleted": f.deleted_at is not None,
        "created_at": f.created_at,
        "updated_at": f.updated_at,
    }


@router.get("/categories")
def list_categories(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    company = enforce_tenant(user, db, roles=DIRECTORY_READ_ROLES, service="documents")
    rows = db.scalars(
        select(DocumentCategory).where(
            or_(DocumentCategory.company_id == company.id, DocumentCategory.company_id.is_(None))
        )
    ).all()
    if not rows:
        for name, slug, scope in DEFAULT_CATEGORIES:
            cat = DocumentCategory(company_id=None, name=name, slug=slug, scope=scope, is_system=True)
            db.add(cat)
        db.commit()
        rows = db.scalars(select(DocumentCategory).where(DocumentCategory.company_id.is_(None))).all()
    return [
        {"id": r.id, "name": r.name, "slug": r.slug, "scope": r.scope, "is_system": r.is_system}
        for r in rows
    ]


@router.post("/categories", status_code=201)
def create_category(
    payload: CategoryCreateIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    company = enforce_tenant(user, db, roles=COMPANY_ADMIN_ROLES, service="documents")
    slug = re.sub(r"[^a-z0-9]+", "-", payload.name.strip().lower()).strip("-") or "category"
    cat = DocumentCategory(
        company_id=company.id,
        name=payload.name.strip(),
        slug=slug,
        scope=payload.scope,
        description=payload.description,
        is_system=False,
    )
    db.add(cat)
    db.commit()
    db.refresh(cat)
    return {"id": cat.id, "name": cat.name, "slug": cat.slug, "scope": cat.scope, "is_system": False}


@router.get("/folders")
def list_folders(
    parent_id: str | None = Query(default=None),
    scope: str | None = Query(default=None),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    company = enforce_tenant(user, db, roles=DIRECTORY_READ_ROLES, service="documents")
    stmt = select(DocumentFolder).where(
        DocumentFolder.company_id == company.id,
        DocumentFolder.is_archived.is_(False),
    )
    if parent_id is not None:
        stmt = stmt.where(DocumentFolder.parent_id == (parent_id or None))
    if scope:
        stmt = stmt.where(DocumentFolder.scope == scope)
    rows = db.scalars(stmt.order_by(DocumentFolder.name.asc())).all()
    return [
        {
            "id": r.id,
            "parent_id": r.parent_id,
            "name": r.name,
            "scope": r.scope,
            "access_level": r.access_level,
            "created_at": r.created_at,
        }
        for r in rows
    ]


@router.post("/folders", status_code=201)
def create_folder(
    payload: FolderCreateIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    company = enforce_tenant(user, db, roles=COMPANY_ADMIN_ROLES, service="documents")
    if payload.parent_id:
        parent = db.get(DocumentFolder, payload.parent_id)
        same_company(parent, company.id, "Parent folder")
    folder = DocumentFolder(
        company_id=company.id,
        parent_id=payload.parent_id,
        name=payload.name.strip(),
        scope=payload.scope,
        access_level=payload.access_level,
        department_id=payload.department_id,
        created_by_id=user.id,
    )
    db.add(folder)
    db.flush()
    record_audit(db, actor_id=user.id, company_id=company.id, action="folder.created", entity_type="document_folder", entity_id=folder.id)
    db.commit()
    db.refresh(folder)
    return {"id": folder.id, "parent_id": folder.parent_id, "name": folder.name, "scope": folder.scope, "access_level": folder.access_level}


@router.patch("/folders/{folder_id}")
def update_folder(
    folder_id: str,
    payload: FolderUpdateIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    company = enforce_tenant(user, db, roles=COMPANY_ADMIN_ROLES, service="documents")
    folder = db.get(DocumentFolder, folder_id)
    same_company(folder, company.id, "Folder")
    data = payload.model_dump(exclude_unset=True)
    for k, v in data.items():
        setattr(folder, k, v)
    db.commit()
    db.refresh(folder)
    return {"id": folder.id, "parent_id": folder.parent_id, "name": folder.name, "scope": folder.scope, "access_level": folder.access_level, "is_archived": folder.is_archived}


@router.delete("/folders/{folder_id}", status_code=204)
def delete_folder(
    folder_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    company = enforce_tenant(user, db, roles=COMPANY_ADMIN_ROLES, service="documents")
    folder = db.get(DocumentFolder, folder_id)
    same_company(folder, company.id, "Folder")
    db.delete(folder)
    db.commit()
    return Response(status_code=204)


@router.get("/overview")
def repository_overview(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    company = enforce_tenant(user, db, roles=DIRECTORY_READ_ROLES, service="documents")
    total_files = db.scalar(
        select(func.count()).select_from(UploadedFile).where(UploadedFile.company_id == company.id, UploadedFile.deleted_at.is_(None))
    ) or 0
    total_docs = db.scalar(
        select(func.count()).select_from(Document).where(Document.company_id == company.id)
    ) or 0
    total_bytes = db.scalar(
        select(func.coalesce(func.sum(UploadedFile.size_bytes), 0)).where(UploadedFile.company_id == company.id, UploadedFile.deleted_at.is_(None))
    ) or 0
    recent = db.scalars(
        select(UploadedFile)
        .where(UploadedFile.company_id == company.id, UploadedFile.deleted_at.is_(None))
        .order_by(UploadedFile.created_at.desc())
        .limit(5)
    ).all()
    return {
        "total_uploaded_files": total_files,
        "total_drafted_documents": total_docs,
        "total_documents": total_files + total_docs,
        "total_storage_bytes": int(total_bytes),
        "recent_uploads": [_file_out(f) for f in recent if _can_access_file(db, user, f)],
    }


@router.get("/files")
def list_files(
    q: str = Query(default=""),
    folder_id: str | None = Query(default=None),
    category_slug: str | None = Query(default=None),
    employee_id: str | None = Query(default=None),
    is_archived: bool = Query(default=False),
    include_deleted: bool = Query(default=False),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    company = enforce_tenant(user, db, roles=DIRECTORY_READ_ROLES, service="documents")
    stmt = select(UploadedFile).where(
        UploadedFile.company_id == company.id,
        UploadedFile.is_archived == is_archived,
    )
    if not include_deleted:
        stmt = stmt.where(UploadedFile.deleted_at.is_(None))
    if folder_id is not None:
        stmt = stmt.where(UploadedFile.folder_id == (folder_id or None))
    if category_slug:
        stmt = stmt.where(UploadedFile.category_slug == category_slug)
    if employee_id:
        stmt = stmt.where(UploadedFile.employee_id == employee_id)
    if q.strip():
        like = f"%{q.strip()}%"
        stmt = stmt.where(or_(UploadedFile.title.ilike(like), UploadedFile.original_filename.ilike(like)))

    rows = db.scalars(stmt.order_by(UploadedFile.updated_at.desc()).offset(offset).limit(limit)).all()
    visible = [_file_out(f) for f in rows if _can_access_file(db, user, f)]
    return {"items": visible, "total": len(visible)}


@router.post("/files/upload", status_code=201)
async def upload_files(
    files: list[UploadFile] = File(...),
    folder_id: str | None = Form(default=None),
    employee_id: str | None = Form(default=None),
    candidate_id: str | None = Form(default=None),
    category_slug: str = Form(default="general"),
    access_level: str = Form(default="company"),
    title: str | None = Form(default=None),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    company = enforce_tenant(user, db, roles=COMPANY_ADMIN_ROLES, service="documents")
    if folder_id:
        folder = db.get(DocumentFolder, folder_id)
        same_company(folder, company.id, "Folder")
    if employee_id:
        emp = db.get(Employee, employee_id)
        same_company(emp, company.id, "Employee")

    storage = get_storage()
    created: list[dict[str, Any]] = []
    for up in files:
        data = await up.read()
        safe_name, ext, mime = validate_upload(data, up.filename, up.content_type)
        stored = storage.upload(data, filename=safe_name, content_type=mime)

        rec = UploadedFile(
            company_id=company.id,
            folder_id=folder_id or None,
            employee_id=employee_id or None,
            candidate_id=candidate_id or None,
            category_slug=category_slug,
            title=(title.strip() if title and title.strip() else safe_name)[:255],
            original_filename=safe_name,
            mime_type=mime,
            extension=ext,
            size_bytes=stored.size,
            storage_backend=storage.name,
            storage_key=stored.key,
            storage_url=stored.url,
            access_level=access_level,
            uploaded_by_id=user.id,
            version_counter=1,
        )
        db.add(rec)
        db.flush()
        db.add(
            UploadedFileVersion(
                file_id=rec.id,
                version_number=1,
                original_filename=safe_name,
                mime_type=mime,
                size_bytes=stored.size,
                storage_backend=storage.name,
                storage_key=stored.key,
                storage_url=stored.url,
                uploaded_by_id=user.id,
                note="Initial upload",
            )
        )
        record_audit(db, actor_id=user.id, company_id=company.id, action="file.uploaded", entity_type="uploaded_file", entity_id=rec.id)
        created.append(_file_out(rec))

    db.commit()
    return created


@router.get("/files/{file_id}")
def get_file(
    file_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    company = enforce_tenant(user, db, roles=REPO_READ_ROLES, service="documents")
    rec = db.get(UploadedFile, file_id)
    same_company(rec, company.id, "File")
    if rec.deleted_at is not None or not _can_access_file(db, user, rec):
        raise HTTPException(status_code=403, detail="You do not have access to this file")
    return _file_out(rec)


@router.patch("/files/{file_id}")
def update_file(
    file_id: str,
    payload: FileUpdateIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    company = enforce_tenant(user, db, roles=COMPANY_ADMIN_ROLES, service="documents")
    rec = db.get(UploadedFile, file_id)
    same_company(rec, company.id, "File")
    data = payload.model_dump(exclude_unset=True)
    if data.get("folder_id"):
        same_company(db.get(DocumentFolder, data["folder_id"]), company.id, "Folder")
    if "is_deleted" in data:
        is_deleted = data.pop("is_deleted")
        if is_deleted is not None:
            rec.deleted_at = utcnow() if is_deleted else None
            record_audit(
                db,
                actor_id=user.id,
                company_id=company.id,
                action="file.deleted" if is_deleted else "file.restored",
                entity_type="uploaded_file",
                entity_id=rec.id,
            )
    for k, v in data.items():
        setattr(rec, k, v)
    db.commit()
    db.refresh(rec)
    return _file_out(rec)


@router.delete("/files/{file_id}", status_code=204)
def delete_file(
    file_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    company = enforce_tenant(user, db, roles=COMPANY_ADMIN_ROLES, service="documents")
    rec = db.get(UploadedFile, file_id)
    same_company(rec, company.id, "File")
    rec.deleted_at = utcnow()
    record_audit(db, actor_id=user.id, company_id=company.id, action="file.deleted", entity_type="uploaded_file", entity_id=rec.id)
    db.commit()
    return Response(status_code=204)


@router.post("/files/{file_id}/replace")
async def replace_file(
    file_id: str,
    file: UploadFile = File(...),
    note: str = Form(default="Replaced file"),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    company = enforce_tenant(user, db, roles=COMPANY_ADMIN_ROLES, service="documents")
    rec = db.get(UploadedFile, file_id)
    same_company(rec, company.id, "File")
    data = await file.read()
    safe_name, ext, mime = validate_upload(data, file.filename, file.content_type)
    storage = get_storage()
    stored = storage.upload(data, filename=safe_name, content_type=mime)

    rec.version_counter += 1
    rec.original_filename = safe_name
    rec.mime_type = mime
    rec.extension = ext
    rec.size_bytes = stored.size
    rec.storage_backend = storage.name
    rec.storage_key = stored.key
    rec.storage_url = stored.url
    db.add(
        UploadedFileVersion(
            file_id=rec.id,
            version_number=rec.version_counter,
            original_filename=safe_name,
            mime_type=mime,
            size_bytes=stored.size,
            storage_backend=storage.name,
            storage_key=stored.key,
            storage_url=stored.url,
            uploaded_by_id=user.id,
            note=note[:255],
        )
    )
    record_audit(db, actor_id=user.id, company_id=company.id, action="file.replaced", entity_type="uploaded_file", entity_id=rec.id)
    db.commit()
    db.refresh(rec)
    return _file_out(rec)


@router.get("/files/{file_id}/versions")
def list_file_versions(
    file_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    company = enforce_tenant(user, db, roles=DIRECTORY_READ_ROLES, service="documents")
    rec = db.get(UploadedFile, file_id)
    same_company(rec, company.id, "File")
    if not _can_access_file(db, user, rec):
        raise HTTPException(status_code=403, detail="Access denied")
    return [
        {
            "id": v.id,
            "version_number": v.version_number,
            "original_filename": v.original_filename,
            "size_bytes": v.size_bytes,
            "note": v.note,
            "uploaded_by_id": v.uploaded_by_id,
            "created_at": v.created_at,
        }
        for v in rec.versions
    ]


@router.post("/files/{file_id}/versions/{version_id}/restore")
def restore_file_version(
    file_id: str,
    version_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    company = enforce_tenant(user, db, roles=COMPANY_ADMIN_ROLES, service="documents")
    rec = db.get(UploadedFile, file_id)
    same_company(rec, company.id, "File")
    ver = db.get(UploadedFileVersion, version_id)
    if ver is None or ver.file_id != rec.id:
        raise HTTPException(status_code=404, detail="Version not found")

    rec.version_counter += 1
    rec.original_filename = ver.original_filename
    rec.mime_type = ver.mime_type
    rec.size_bytes = ver.size_bytes
    rec.storage_backend = ver.storage_backend
    rec.storage_key = ver.storage_key
    rec.storage_url = ver.storage_url
    db.add(
        UploadedFileVersion(
            file_id=rec.id,
            version_number=rec.version_counter,
            original_filename=ver.original_filename,
            mime_type=ver.mime_type,
            size_bytes=ver.size_bytes,
            storage_backend=ver.storage_backend,
            storage_key=ver.storage_key,
            storage_url=ver.storage_url,
            uploaded_by_id=user.id,
            note=f"Restored from v{ver.version_number}",
        )
    )
    record_audit(db, actor_id=user.id, company_id=company.id, action="file.restored", entity_type="uploaded_file", entity_id=rec.id)
    db.commit()
    db.refresh(rec)
    return _file_out(rec)


@router.get("/files/{file_id}/download")
def download_file(
    file_id: str,
    inline: bool = Query(default=False),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    company = enforce_tenant(user, db, roles=REPO_READ_ROLES, service="documents")
    rec = db.get(UploadedFile, file_id)
    same_company(rec, company.id, "File")
    if rec.deleted_at is not None or not _can_access_file(db, user, rec, need_download=True):
        raise HTTPException(status_code=403, detail="You do not have access to this file")

    record_audit(
        db,
        actor_id=user.id,
        company_id=company.id,
        action="file.downloaded",
        entity_type="uploaded_file",
        entity_id=rec.id,
    )
    db.commit()

    storage = get_storage()
    signed = storage.signed_url(rec.storage_key, expires_in=300)
    if signed:
        return RedirectResponse(url=signed, status_code=307)
    data = storage.read(rec.storage_key)
    disp = "inline" if inline else "attachment"
    return Response(
        content=data,
        media_type=rec.mime_type,
        headers={"Content-Disposition": f'{disp}; filename="{rec.original_filename}"'},
    )


@router.get("/files/{file_id}/permissions")
def get_file_permissions(
    file_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    company = enforce_tenant(user, db, roles=COMPANY_ADMIN_ROLES, service="documents")
    rec = db.get(UploadedFile, file_id)
    same_company(rec, company.id, "File")
    rows = db.scalars(select(DocumentPermission).where(DocumentPermission.file_id == rec.id)).all()
    return [
        {
            "id": p.id,
            "user_id": p.user_id,
            "role": p.role,
            "can_view": p.can_view,
            "can_download": p.can_download,
            "can_edit": p.can_edit,
            "can_delete": p.can_delete,
            "can_share": p.can_share,
        }
        for p in rows
    ]


@router.put("/files/{file_id}/permissions")
def set_file_permissions(
    file_id: str,
    items: list[PermissionItemIn],
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    company = enforce_tenant(user, db, roles=COMPANY_ADMIN_ROLES, service="documents")
    rec = db.get(UploadedFile, file_id)
    same_company(rec, company.id, "File")
    for old in db.scalars(select(DocumentPermission).where(DocumentPermission.file_id == rec.id)).all():
        db.delete(old)
    created = []
    for item in items:
        p = DocumentPermission(
            company_id=company.id,
            file_id=rec.id,
            user_id=item.user_id,
            role=item.role,
            can_view=item.can_view,
            can_download=item.can_download,
            can_edit=item.can_edit,
            can_delete=item.can_delete,
            can_share=item.can_share,
        )
        db.add(p)
        created.append(p)
    record_audit(
        db,
        actor_id=user.id,
        company_id=company.id,
        action="file.permissions_updated",
        entity_type="uploaded_file",
        entity_id=rec.id,
    )
    db.commit()
    return [{"id": p.id, "user_id": p.user_id, "role": p.role, "can_view": p.can_view} for p in created]


@router.post("/files/{file_id}/share", status_code=201)
def share_file(
    file_id: str,
    payload: ShareCreateIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    company = enforce_tenant(user, db, roles=COMPANY_ADMIN_ROLES, service="documents")
    rec = db.get(UploadedFile, file_id)
    same_company(rec, company.id, "File")
    target = db.get(User, payload.shared_with_user_id)
    same_company(target, company.id, "User")
    share = DocumentShare(
        company_id=company.id,
        file_id=rec.id,
        shared_by_id=user.id,
        shared_with_user_id=target.id,
        can_download=payload.can_download,
        expires_at=payload.expires_at,
    )
    db.add(share)
    db.flush()
    record_audit(
        db,
        actor_id=user.id,
        company_id=company.id,
        action="file.shared",
        entity_type="uploaded_file",
        entity_id=rec.id,
    )
    db.commit()
    db.refresh(share)
    return {"id": share.id, "file_id": share.file_id, "shared_with_user_id": share.shared_with_user_id}


@router.delete("/files/{file_id}/shares/{share_id}", status_code=204)
def revoke_share(
    file_id: str,
    share_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> None:
    company = enforce_tenant(user, db, roles=COMPANY_ADMIN_ROLES, service="documents")
    rec = db.get(UploadedFile, file_id)
    same_company(rec, company.id, "File")
    share = db.get(DocumentShare, share_id)
    if share is None or share.file_id != rec.id or share.company_id != company.id:
        raise HTTPException(status_code=404, detail="Share not found")
    record_audit(
        db,
        actor_id=user.id,
        company_id=company.id,
        action="file.share_revoked",
        entity_type="uploaded_file",
        entity_id=rec.id,
    )
    db.delete(share)
    db.commit()


class _RegisterDocumentIn(BaseModel):
    access_level: str = Field(default="company", pattern="^(company|department|restricted|employee)$")
    category_slug: str | None = None
    folder_id: str | None = None


@router.post("/documents/{document_id}/register", status_code=201)
def register_generated_document(
    document_id: str,
    payload: _RegisterDocumentIn | None = None,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Render a generated Document to DOCX and store it in the repository."""
    from app.services.content import parse_content
    from app.services.export import build_docx
    from app.services.export.service import _meta_line, _resolve_letterhead

    company = enforce_tenant(user, db, roles=COMPANY_ADMIN_ROLES, service="documents")
    document = db.get(Document, document_id)
    same_company(document, company.id, "Document")
    payload = payload or _RegisterDocumentIn()
    if payload.folder_id:
        folder = db.get(DocumentFolder, payload.folder_id)
        same_company(folder, company.id, "Folder")

    letterhead, _branding, _company = _resolve_letterhead(db, document)
    data = build_docx(
        parse_content(document.content),
        title=document.title,
        meta=_meta_line(document),
        template_path=None,
        source=document.source or {},
        letterhead=letterhead,
    )
    filename = re.sub(r"[^A-Za-z0-9._-]+", "-", f"{document.title or 'document'}.docx")
    storage = get_storage()
    stored = storage.upload(
        data,
        filename=filename,
        content_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    )
    rec = UploadedFile(
        company_id=company.id,
        folder_id=payload.folder_id or None,
        employee_id=document.employee_id,
        candidate_id=document.candidate_id,
        category_slug=payload.category_slug or document.category or "general",
        title=filename,
        original_filename=filename,
        mime_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        extension="docx",
        size_bytes=stored.size,
        storage_backend=storage.name,
        storage_key=stored.key,
        storage_url=stored.url,
        access_level=payload.access_level,
        uploaded_by_id=user.id,
        version_counter=1,
    )
    db.add(rec)
    db.flush()
    db.add(
        UploadedFileVersion(
            file_id=rec.id,
            version_number=1,
            original_filename=filename,
            mime_type=rec.mime_type,
            size_bytes=stored.size,
            storage_backend=storage.name,
            storage_key=stored.key,
            storage_url=stored.url,
            uploaded_by_id=user.id,
            note=f"Registered from generated document {document.id}",
        )
    )
    record_audit(
        db,
        actor_id=user.id,
        company_id=company.id,
        action="file.registered_from_document",
        entity_type="uploaded_file",
        entity_id=rec.id,
    )
    db.commit()
    db.refresh(rec)
    return _file_out(rec)
