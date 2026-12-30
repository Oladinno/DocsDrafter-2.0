"""Employee onboarding checklists, tasks, and account activation invitations."""

from __future__ import annotations

import hashlib
import secrets
from datetime import timedelta
from typing import Any

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import get_db
from app.deps import get_current_user, require_csrf
from app.models import (
    CompanyMembership,
    Employee,
    EmployeeInvitation,
    Notification,
    OnboardingChecklist,
    OnboardingTask,
    UploadedFile,
    UploadedFileVersion,
    User,
    utcnow,
)
from app.security import hash_password
from app.services.file_validation import validate_upload
from app.services.storage import get_storage
from app.tenancy import (
    DIRECTORY_READ_ROLES,
    HR_WRITE_ROLES,
    enforce_tenant,
    record_audit,
    same_company,
)

router = APIRouter(prefix="/api/onboarding", tags=["onboarding"])

DEFAULT_ONBOARDING_TASKS = [
    ("Complete personal profile", "Verify contact details and emergency contact", "employee", False),
    ("Upload government ID", "Upload valid identification document", "employee", True),
    ("Sign employment contract", "Review and acknowledge employment terms", "employee", True),
    ("Provision workspace & tools", "Set up company email and access", "hr", False),
]


class _StartOnboardingIn(BaseModel):
    employee_id: str


class _CreateTaskIn(BaseModel):
    title: str = Field(min_length=1, max_length=160)
    description: str = ""
    assignee_role: str = "employee"
    requires_document: bool = False


class _UpdateTaskIn(BaseModel):
    status: str | None = None
    review_status: str | None = None
    review_notes: str | None = None
    document_file_id: str | None = None


class _InviteIn(BaseModel):
    employee_id: str
    expires_hours: int = Field(default=72, ge=1, le=720)


class _ActivateIn(BaseModel):
    token: str = Field(min_length=16)
    password: str = Field(min_length=8, max_length=128)
    name: str | None = None


def _checklist_out(c: OnboardingChecklist, emp: Employee | None = None) -> dict[str, Any]:
    total = len(c.tasks)
    completed = sum(1 for t in c.tasks if t.status == "completed")
    pct = int((completed / total) * 100) if total else 0
    return {
        "id": c.id,
        "company_id": c.company_id,
        "employee_id": c.employee_id,
        "employee_name": f"{emp.first_name} {emp.last_name}" if emp else None,
        "employee_email": emp.email if emp else None,
        "status": c.status,
        "completion_percentage": pct,
        "total_tasks": total,
        "completed_tasks": completed,
        "created_at": c.created_at,
        "completed_at": c.completed_at,
        "tasks": [
            {
                "id": t.id,
                "title": t.title,
                "description": t.description,
                "assignee_role": t.assignee_role,
                "status": t.status,
                "requires_document": t.requires_document,
                "document_file_id": t.document_file_id,
                "review_status": t.review_status,
                "review_notes": t.review_notes,
                "due_date": t.due_date,
                "completed_at": t.completed_at,
            }
            for t in c.tasks
        ],
    }


@router.get("")
def list_checklists(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    company = enforce_tenant(user, db, roles=DIRECTORY_READ_ROLES)
    stmt = select(OnboardingChecklist).where(OnboardingChecklist.company_id == company.id)
    if user.role not in HR_WRITE_ROLES:
        emp = db.scalar(
            select(Employee).where(Employee.company_id == company.id, Employee.user_id == user.id)
        )
        if emp is None:
            return []
        stmt = stmt.where(OnboardingChecklist.employee_id == emp.id)
    rows = db.scalars(stmt.order_by(OnboardingChecklist.created_at.desc())).all()
    emp_map = {
        e.id: e
        for e in db.scalars(select(Employee).where(Employee.company_id == company.id)).all()
    }
    return [_checklist_out(c, emp_map.get(c.employee_id)) for c in rows]


@router.post("/start", status_code=201, dependencies=[Depends(require_csrf)])
def start_onboarding(
    payload: _StartOnboardingIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    company = enforce_tenant(user, db, roles=HR_WRITE_ROLES)
    emp = db.get(Employee, payload.employee_id)
    same_company(emp, company.id, "Employee")

    existing = db.scalar(
        select(OnboardingChecklist).where(OnboardingChecklist.employee_id == emp.id)
    )
    if existing is not None:
        raise HTTPException(status_code=409, detail="Onboarding already exists for this employee")

    checklist = OnboardingChecklist(
        company_id=company.id,
        employee_id=emp.id,
        status="in_progress",
    )
    db.add(checklist)
    db.flush()

    for title, desc, role, req_doc in DEFAULT_ONBOARDING_TASKS:
        db.add(
            OnboardingTask(
                checklist_id=checklist.id,
                company_id=company.id,
                title=title,
                description=desc,
                assignee_role=role,
                requires_document=req_doc,
            )
        )

    record_audit(
        db,
        actor_id=user.id,
        company_id=company.id,
        action="onboarding.started",
        entity_type="onboarding_checklist",
        entity_id=checklist.id,
    )
    db.commit()
    db.refresh(checklist)
    return _checklist_out(checklist, emp)


@router.patch("/tasks/{task_id}", dependencies=[Depends(require_csrf)])
def update_task(
    task_id: str,
    payload: _UpdateTaskIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    company = enforce_tenant(user, db, roles=DIRECTORY_READ_ROLES)
    task = db.get(OnboardingTask, task_id)
    same_company(task, company.id, "OnboardingTask")
    if user.role not in HR_WRITE_ROLES:
        checklist = db.get(OnboardingChecklist, task.checklist_id)
        emp = db.get(Employee, checklist.employee_id) if checklist else None
        if emp is None or emp.user_id != user.id:
            raise HTTPException(
                status_code=403, detail="You can only update your own onboarding tasks"
            )
        if task.assignee_role == "hr":
            raise HTTPException(status_code=403, detail="This task is assigned to HR")

    if payload.status is not None:
        if payload.status not in {"pending", "in_progress", "completed"}:
            raise HTTPException(status_code=422, detail="Invalid task status")
        task.status = payload.status
        if payload.status == "completed":
            task.completed_at = utcnow()
    if payload.document_file_id is not None:
        task.document_file_id = payload.document_file_id
    if payload.review_status is not None:
        if user.role not in HR_WRITE_ROLES:
            raise HTTPException(status_code=403, detail="Only HR can review onboarding tasks")
        if payload.review_status not in {"pending", "approved", "rejected"}:
            raise HTTPException(status_code=422, detail="Invalid review status")
        task.review_status = payload.review_status
    if payload.review_notes is not None and user.role in HR_WRITE_ROLES:
        task.review_notes = payload.review_notes

    db.commit()
    db.refresh(task)
    return {
        "id": task.id,
        "status": task.status,
        "review_status": task.review_status,
        "completed_at": task.completed_at,
    }


@router.post("/tasks/{task_id}/document", dependencies=[Depends(require_csrf)])
async def upload_task_document(
    task_id: str,
    file: UploadFile = File(...),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    company = enforce_tenant(user, db, roles=DIRECTORY_READ_ROLES)
    task = db.get(OnboardingTask, task_id)
    same_company(task, company.id, "OnboardingTask")
    checklist = db.get(OnboardingChecklist, task.checklist_id)
    emp = db.get(Employee, checklist.employee_id) if checklist else None
    is_hr = user.role in HR_WRITE_ROLES
    owns = emp is not None and emp.user_id == user.id
    if not is_hr and not owns:
        raise HTTPException(
            status_code=403, detail="You can only upload documents for your own onboarding tasks"
        )
    if task.assignee_role == "hr" and not is_hr:
        raise HTTPException(status_code=403, detail="This task is assigned to HR")

    data = await file.read()
    safe_name, ext, mime = validate_upload(data, file.filename, file.content_type)
    storage = get_storage()
    stored = storage.upload(data, filename=safe_name, content_type=mime)
    rec = UploadedFile(
        company_id=company.id,
        employee_id=emp.id if emp else None,
        category_slug="general",
        title=safe_name,
        original_filename=safe_name,
        mime_type=mime,
        extension=ext,
        size_bytes=stored.size,
        storage_backend=storage.name,
        storage_key=stored.key,
        storage_url=stored.url,
        access_level="employee",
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
            note="Onboarding document",
        )
    )
    task.document_file_id = rec.id
    record_audit(
        db,
        actor_id=user.id,
        company_id=company.id,
        action="onboarding.document_uploaded",
        entity_type="onboarding_task",
        entity_id=task.id,
    )
    db.commit()
    return {"id": rec.id, "task_id": task.id, "title": rec.title}


@router.post("/{checklist_id}/complete", dependencies=[Depends(require_csrf)])
def complete_onboarding(
    checklist_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    company = enforce_tenant(user, db, roles=HR_WRITE_ROLES)
    checklist = db.get(OnboardingChecklist, checklist_id)
    same_company(checklist, company.id, "OnboardingChecklist")

    checklist.status = "completed"
    checklist.completed_at = utcnow()
    emp = db.get(Employee, checklist.employee_id)
    if emp is not None:
        emp.employment_status = "active"
        if emp.user_id:
            db.add(
                Notification(
                    company_id=company.id,
                    user_id=emp.user_id,
                    title="Onboarding Completed",
                    message="Your onboarding has been approved and your status is now Active.",
                    link="/onboarding",
                )
            )
    record_audit(
        db,
        actor_id=user.id,
        company_id=company.id,
        action="onboarding.completed",
        entity_type="onboarding_checklist",
        entity_id=checklist.id,
    )
    db.commit()
    return {"id": checklist.id, "status": checklist.status, "employee_status": emp.employment_status if emp else None}


@router.post("/invitations", status_code=201, dependencies=[Depends(require_csrf)])
def create_invitation(
    payload: _InviteIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    company = enforce_tenant(user, db, roles=HR_WRITE_ROLES)
    emp = db.get(Employee, payload.employee_id)
    same_company(emp, company.id, "Employee")

    raw_token = secrets.token_urlsafe(32)
    token_hash = hashlib.sha256(raw_token.encode()).hexdigest()
    inv = EmployeeInvitation(
        company_id=company.id,
        employee_id=emp.id,
        email=emp.email,
        token_hash=token_hash,
        status="pending",
        expires_at=utcnow() + timedelta(hours=payload.expires_hours),
        created_by_id=user.id,
    )
    db.add(inv)
    record_audit(
        db,
        actor_id=user.id,
        company_id=company.id,
        action="employee.invited",
        entity_type="employee_invitation",
        entity_id=inv.id,
    )
    db.commit()
    return {
        "id": inv.id,
        "employee_id": emp.id,
        "email": emp.email,
        "status": inv.status,
        "expires_at": inv.expires_at,
        "activation_token": raw_token,
    }


@router.post("/activate")
def activate_employee_account(
    payload: _ActivateIn,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    token_hash = hashlib.sha256(payload.token.encode()).hexdigest()
    inv = db.scalar(
        select(EmployeeInvitation).where(EmployeeInvitation.token_hash == token_hash)
    )
    if inv is None or inv.status != "pending":
        raise HTTPException(status_code=400, detail="Invalid or already used invitation token")
    if inv.expires_at.replace(tzinfo=utcnow().tzinfo) <= utcnow():
        inv.status = "expired"
        db.commit()
        raise HTTPException(status_code=400, detail="Invitation token has expired")

    emp = db.get(Employee, inv.employee_id)
    if emp is None:
        raise HTTPException(status_code=404, detail="Employee record not found")

    existing_user = db.scalar(select(User).where(User.email == emp.email))
    if existing_user is not None:
        raise HTTPException(status_code=409, detail="User account already exists for this email")

    new_user = User(
        email=emp.email,
        name=payload.name or f"{emp.first_name} {emp.last_name}",
        password_hash=hash_password(payload.password),
        role="employee",
        company_id=inv.company_id,
        is_active=True,
    )
    db.add(new_user)
    db.flush()
    db.add(
        CompanyMembership(
            user_id=new_user.id,
            company_id=inv.company_id,
            role="employee",
            is_active=True,
        )
    )

    emp.user_id = new_user.id
    inv.status = "accepted"
    inv.accepted_at = utcnow()
    record_audit(
        db,
        actor_id=new_user.id,
        company_id=inv.company_id,
        action="employee.account_activated",
        entity_type="employee",
        entity_id=emp.id,
    )
    db.commit()
    return {"user_id": new_user.id, "employee_id": emp.id, "role": new_user.role}
