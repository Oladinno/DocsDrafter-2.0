"""Employee onboarding checklists, tasks, and account activation invitations."""

from __future__ import annotations

import hashlib
import json
import re
import secrets
from datetime import timedelta
from typing import Any

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from fastapi.responses import RedirectResponse, Response
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import get_db
from app.deps import get_current_session, get_current_user, require_csrf
from app.models import (
    Company,
    CompanyMembership,
    CompanyPolicyDefault,
    Employee,
    EmployeeInvitation,
    Notification,
    OnboardingChecklist,
    OnboardingTask,
    OnboardingTaskFile,
    PolicyAssignment,
    Template,
    UploadedFile,
    UploadedFileVersion,
    User,
    utcnow,
)
from app.security import hash_password
from app.services.content import ContentError, parse_content, plain_text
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

NIN_RE = re.compile(r"^\d{11}$")
PROFILE_FIELDS = (
    "phone",
    "address",
    "emergency_contact_name",
    "emergency_contact_phone",
    "emergency_contact_relationship",
)

# Task definitions in the order shown to employees and HR. Each entry has its
# own upload slots (key, label). `uploader` says who can upload into the slots.
ONBOARDING_TASK_SPECS: list[dict[str, Any]] = [
    {
        "task_type": "employment_contracts",
        "title": "Sign employment contracts",
        "description": "Upload the Employment Contract, Job Description, and Guarantors Form, each in its own slot.",
        "assignee_role": "employee",
        "requires_document": True,
        "uploader": "employee",
        "slots": [
            ("employment_contract", "Employment Contract"),
            ("job_description", "Job Description"),
            ("guarantors_form", "Guarantors Form"),
        ],
    },
    {
        "task_type": "government_id",
        "title": "Upload government ID",
        "description": "Upload your Employee ID and Guarantor ID, and enter both NIN numbers (11 digits each).",
        "assignee_role": "employee",
        "requires_document": True,
        "uploader": "employee",
        "slots": [
            ("employee_id", "Employee ID"),
            ("guarantor_id", "Guarantor ID"),
        ],
    },
    {
        "task_type": "handbook",
        "title": "Employee Handbook & Company policies",
        "description": "HR uploads the employee handbook and company policies. Read and acknowledge them.",
        "assignee_role": "hr",
        "requires_document": True,
        "uploader": "hr",
        "employee_acknowledges": True,
        "slots": [
            ("handbook", "Employee Handbook"),
            ("company_policy", "Company Policies"),
        ],
    },
    {
        "task_type": "company_profile",
        "title": "Company profile",
        "description": "HR uploads the company profile document. Review and confirm it.",
        "assignee_role": "hr",
        "requires_document": True,
        "uploader": "hr",
        "employee_acknowledges": True,
        "slots": [
            ("company_profile", "Company Profile"),
        ],
    },
    {
        "task_type": "workspace_tools",
        "title": "Provision workspace & tools",
        "description": "Set up company email, workspace access, and required tools.",
        "assignee_role": "hr",
        "requires_document": False,
        "uploader": "hr",
        "slots": [],
    },
    {
        "task_type": "personal_profile",
        "title": "Complete personal profile",
        "description": "Fill in your phone, address, and emergency contact details.",
        "assignee_role": "employee",
        "requires_document": False,
        "uploader": "employee",
        "slots": [],
        "profile_form": True,
    },
]

SPECS_BY_TYPE = {spec["task_type"]: spec for spec in ONBOARDING_TASK_SPECS}

# Backwards-compatible alias used by recruitment when creating a checklist.
DEFAULT_ONBOARDING_TASKS = ONBOARDING_TASK_SPECS

TASK_STATUSES = {"pending", "in_progress", "submitted", "approved", "rejected"}
COMPLETED_STATUSES = {"approved", "completed"}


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
    employee_nin: str | None = None
    guarantor_nin: str | None = None
    profile_data: dict[str, Any] | None = None


class _InviteIn(BaseModel):
    employee_id: str


class _InviteInFull(_InviteIn):
    expires_hours: int = Field(default=72, ge=1, le=720)


class _ActivateIn(BaseModel):
    token: str = Field(min_length=16)
    password: str = Field(min_length=8, max_length=128)
    name: str | None = None


def _slot_defs(task_type: str, requires_document: bool = False) -> list[tuple[str, str]]:
    if task_type == "general":
        return [("document", "Document")] if requires_document else []
    spec = SPECS_BY_TYPE.get(task_type)
    return list(spec["slots"]) if spec else []


def _task_spec(task_type: str) -> dict[str, Any] | None:
    return SPECS_BY_TYPE.get(task_type)


def _parse_profile(raw: str | None) -> dict[str, str]:
    try:
        data = json.loads(raw or "{}")
    except (TypeError, ValueError):
        return {}
    if not isinstance(data, dict):
        return {}
    return {str(k): str(v) for k, v in data.items() if v is not None}


def _latest_task_files(task: OnboardingTask) -> dict[str, OnboardingTaskFile]:
    latest: dict[str, OnboardingTaskFile] = {}
    for row in sorted(task.files or [], key=lambda r: r.created_at):
        latest[row.slot] = row
    return latest


def _task_files_for(task: OnboardingTask) -> list[OnboardingTaskFile]:
    """Newest file per slot. Earlier uploads stay in the database."""
    latest = _latest_task_files(task)
    rows = sorted(latest.values(), key=lambda r: r.created_at)
    return list(reversed(rows))


def task_to_dict(t: OnboardingTask) -> dict[str, Any]:
    task_type = t.task_type or "general"
    latest = _latest_task_files(t)
    slots = []
    for key, label in _slot_defs(task_type, t.requires_document):
        row = latest.get(key)
        slots.append(
            {
                "key": key,
                "label": label,
                "uploaded": row is not None and row.file_id is not None,
                "file_id": row.file_id if row else None,
                "title": row.file.title if row and row.file else None,
                "acknowledged": bool(row and row.acknowledged_at),
                "acknowledged_at": row.acknowledged_at if row else None,
            }
        )
    files = [
        {
            "id": row.id,
            "slot": row.slot,
            "file_id": row.file_id,
            "title": row.file.title if row.file else None,
            "uploaded_by_id": row.uploaded_by_id,
            "acknowledged": bool(row.acknowledged_at),
            "created_at": row.created_at,
        }
        for row in _task_files_for(t)
    ]
    spec = _task_spec(task_type)
    return {
        "id": t.id,
        "title": t.title,
        "description": t.description,
        "assignee_role": t.assignee_role,
        "status": t.status,
        "requires_document": t.requires_document,
        "document_file_id": t.document_file_id,
        "policy_assignment_id": t.policy_assignment_id,
        "task_type": task_type,
        "uploader": (spec or {}).get("uploader", "employee"),
        "employee_acknowledges": bool((spec or {}).get("employee_acknowledges", False)),
        "profile_form": bool((spec or {}).get("profile_form", False)),
        "slots": slots,
        "files": files,
        "employee_nin": t.employee_nin,
        "guarantor_nin": t.guarantor_nin,
        "profile_data": _parse_profile(t.profile_data),
        "acknowledged_at": t.acknowledged_at,
        "review_status": t.review_status,
        "review_notes": t.review_notes,
        "due_date": t.due_date,
        "completed_at": t.completed_at,
    }


# Older callers import the private name.
_task_out = task_to_dict


def checklist_progress(c: OnboardingChecklist) -> tuple[int, int, int]:
    total = len(c.tasks)
    completed = sum(1 for t in c.tasks if t.status in COMPLETED_STATUSES)
    pct = int(round((completed / total) * 100)) if total else 0
    return pct, completed, total


_progress = checklist_progress


def checklist_to_dict(c: OnboardingChecklist, emp: Employee | None = None) -> dict[str, Any]:
    pct, completed, total = checklist_progress(c)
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
        "tasks": [task_to_dict(t) for t in c.tasks],
    }


_checklist_out = checklist_to_dict


# ---------------------------------------------------------------------------
# Existing checklist upgrade (idempotent)
# ---------------------------------------------------------------------------

_LEGACY_TITLE_HINTS: list[tuple[str, tuple[str, ...]]] = [
    ("employment_contracts", ("sign employment", "employment document")),
    ("government_id", ("government identification", "government id")),
    ("handbook", ("handbook",)),
    ("company_profile", ("company profile",)),
    ("workspace_tools", ("workspace", "provisioning")),
    ("personal_profile", ("personal profile",)),
]


def _legacy_task_type(title: str) -> str:
    low = (title or "").lower()
    for task_type, hints in _LEGACY_TITLE_HINTS:
        if any(h in low for h in hints):
            return task_type
    return "general"


def upgrade_checklist(db: Session, checklist: OnboardingChecklist) -> bool:
    """Bring an existing checklist up to the current task list and slots.

    Keeps old uploaded files and does not downgrade any task status. Safe to
    call more than once.
    """
    changed = False
    by_type: dict[str, OnboardingTask] = {}
    for task in list(checklist.tasks):
        # Policy acknowledgement tasks come from PolicyAssignment; keep them as-is.
        if task.policy_assignment_id:
            continue
        current_type = task.task_type or "general"
        if current_type == "general":
            current_type = _legacy_task_type(task.title)
        spec = _task_spec(current_type)
        if spec is not None:
            if task.task_type != current_type:
                task.task_type = current_type
                changed = True
            if task.title != spec["title"]:
                task.title = spec["title"]
                changed = True
            if task.description != spec["description"]:
                task.description = spec["description"]
                changed = True
            if task.assignee_role != spec["assignee_role"]:
                task.assignee_role = spec["assignee_role"]
                changed = True
            if task.requires_document != spec["requires_document"]:
                task.requires_document = spec["requires_document"]
                changed = True
            by_type.setdefault(current_type, task)

            # Attach a legacy single-file upload to the matching slot.
            if task.document_file_id and not task.files:
                slot_defs = _slot_defs(current_type, task.requires_document)
                if slot_defs:
                    db.add(
                        OnboardingTaskFile(
                            task_id=task.id,
                            company_id=task.company_id,
                            slot=slot_defs[0][0],
                            file_id=task.document_file_id,
                            created_at=task.created_at or utcnow(),
                        )
                    )
                    changed = True

    for spec in ONBOARDING_TASK_SPECS:
        if spec["task_type"] in by_type:
            continue
        db.add(
            OnboardingTask(
                checklist_id=checklist.id,
                company_id=checklist.company_id,
                title=spec["title"],
                description=spec["description"],
                assignee_role=spec["assignee_role"],
                requires_document=spec["requires_document"],
                task_type=spec["task_type"],
            )
        )
        changed = True
    if changed:
        db.flush()
    return changed


def _create_default_tasks(db: Session, checklist: OnboardingChecklist) -> None:
    for spec in ONBOARDING_TASK_SPECS:
        db.add(
            OnboardingTask(
                checklist_id=checklist.id,
                company_id=checklist.company_id,
                title=spec["title"],
                description=spec["description"],
                assignee_role=spec["assignee_role"],
                requires_document=spec["requires_document"],
                task_type=spec["task_type"],
            )
        )


# ---------------------------------------------------------------------------
# Validation rules
# ---------------------------------------------------------------------------


def _missing_requirements(task: OnboardingTask) -> str | None:
    task_type = task.task_type or "general"
    latest = _latest_task_files(task)
    slot_defs = _slot_defs(task_type, task.requires_document)

    if task_type == "employment_contracts":
        missing = [label for key, label in slot_defs if key not in latest]
        if missing:
            return f"Upload all three documents first. Missing: {', '.join(missing)}."
    elif task_type == "government_id":
        missing = [label for key, label in slot_defs if key not in latest]
        if missing:
            return f"Upload both IDs first. Missing: {', '.join(missing)}."
        if not task.employee_nin or not NIN_RE.match(task.employee_nin):
            return "Enter your employee NIN. It must be 11 digits."
        if not task.guarantor_nin or not NIN_RE.match(task.guarantor_nin):
            return "Enter the guarantor NIN. It must be 11 digits."
    elif task_type == "personal_profile":
        data = _parse_profile(task.profile_data)
        labels = {
            "phone": "phone",
            "address": "address",
            "emergency_contact_name": "emergency contact name",
            "emergency_contact_phone": "emergency contact phone",
            "emergency_contact_relationship": "emergency contact relationship",
        }
        missing = [labels[f] for f in PROFILE_FIELDS if not data.get(f, "").strip()]
        if missing:
            return f"Fill in the profile form first. Missing: {', '.join(missing)}."
    elif task_type == "handbook":
        if not latest:
            return "Upload the handbook or company policy document before submitting this task."
    elif task_type == "company_profile":
        if "company_profile" not in latest:
            return "Upload the company profile document before submitting this task."
    elif task_type == "general":
        if task.requires_document and not latest and not task.document_file_id:
            return "Upload the required document before submitting this task."
    return None


def _validate_nin(value: str | None, label: str) -> str | None:
    if value is None:
        return None
    cleaned = value.strip()
    if cleaned == "":
        return None
    if not NIN_RE.match(cleaned):
        raise HTTPException(status_code=400, detail=f"{label} must be 11 digits.")
    return cleaned


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------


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
    upgraded = False
    for c in rows:
        upgraded = upgrade_checklist(db, c) or upgraded
    if upgraded:
        db.commit()
        db.expire_all()
        rows = db.scalars(stmt.order_by(OnboardingChecklist.created_at.desc())).all()
    emp_map = {
        e.id: e
        for e in db.scalars(select(Employee).where(Employee.company_id == company.id)).all()
    }
    return [checklist_to_dict(c, emp_map.get(c.employee_id)) for c in rows]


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
    _create_default_tasks(db, checklist)

    # Auto-assign the company's curated default handbook/policies.
    _assign_company_defaults(db, company, emp, user.id, checklist.id)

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
    return checklist_to_dict(checklist, emp)


@router.post("/tasks/{task_id}/files/{slot}", dependencies=[Depends(require_csrf)])
async def upload_task_slot_file(
    task_id: str,
    slot: str,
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

    task_type = task.task_type or "general"
    slot_defs = dict(_slot_defs(task_type, task.requires_document))
    if slot not in slot_defs:
        raise HTTPException(status_code=400, detail="This upload slot does not exist for this task")
    spec = _task_spec(task_type)
    uploader = (spec or {}).get("uploader", "employee")
    if not is_hr:
        if task.assignee_role == "hr" or uploader == "hr":
            raise HTTPException(status_code=403, detail="This document is uploaded by HR")
    elif uploader != "hr" and task.assignee_role == "hr":
        raise HTTPException(status_code=403, detail="This task does not accept uploads")

    data = await file.read()
    safe_name, ext, mime = validate_upload(data, file.filename, file.content_type)
    storage = get_storage()
    stored = storage.upload(data, filename=safe_name, content_type=mime)
    rec = UploadedFile(
        company_id=company.id,
        employee_id=emp.id if (emp and uploader != "hr") else None,
        category_slug="general",
        title=safe_name,
        original_filename=safe_name,
        mime_type=mime,
        extension=ext,
        size_bytes=stored.size,
        storage_backend=storage.name,
        storage_key=stored.key,
        storage_url=stored.url,
        access_level="company" if uploader == "hr" else "employee",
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
    db.add(
        OnboardingTaskFile(
            task_id=task.id,
            company_id=company.id,
            slot=slot,
            file_id=rec.id,
            uploaded_by_id=user.id,
        )
    )
    # Only the legacy general task uses the single document pointer.
    if task_type == "general":
        task.document_file_id = rec.id
    # A new upload makes a rejected task ready to resubmit.
    if task.status == "rejected":
        task.status = "in_progress"
    record_audit(
        db,
        actor_id=user.id,
        company_id=company.id,
        action="onboarding.document_uploaded",
        entity_type="onboarding_task",
        entity_id=task.id,
    )
    db.commit()
    db.refresh(task)
    return {"id": rec.id, "task_id": task.id, "title": rec.title, "slot": slot}


@router.post("/tasks/{task_id}/document", dependencies=[Depends(require_csrf)])
async def upload_task_document(
    task_id: str,
    file: UploadFile = File(...),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Legacy single-file upload. Maps to the task's first slot."""
    company = enforce_tenant(user, db, roles=DIRECTORY_READ_ROLES)
    task = db.get(OnboardingTask, task_id)
    same_company(task, company.id, "OnboardingTask")
    slot_defs = _slot_defs(task.task_type or "general", task.requires_document)
    slot = slot_defs[0][0] if slot_defs else "document"
    return await upload_task_slot_file(task_id, slot, file, user, db)


@router.post("/tasks/{task_id}/acknowledge", dependencies=[Depends(require_csrf)])
def acknowledge_task(
    task_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    company = enforce_tenant(user, db, roles=DIRECTORY_READ_ROLES)
    task = db.get(OnboardingTask, task_id)
    same_company(task, company.id, "OnboardingTask")
    checklist = db.get(OnboardingChecklist, task.checklist_id)
    emp = db.get(Employee, checklist.employee_id) if checklist else None
    if user.role in HR_WRITE_ROLES:
        raise HTTPException(status_code=403, detail="Only the employee can acknowledge this task")
    if emp is None or emp.user_id != user.id:
        raise HTTPException(status_code=403, detail="You can only acknowledge your own tasks")
    task_type = task.task_type or "general"
    if task_type not in {"handbook", "company_profile"}:
        raise HTTPException(status_code=400, detail="This task cannot be acknowledged")
    files = list(task.files or [])
    if not files:
        raise HTTPException(status_code=400, detail="HR has not uploaded the document yet")
    now = utcnow()
    for row in files:
        if row.acknowledged_at is None:
            row.acknowledged_at = now
            row.acknowledged_by_id = user.id
    task.status = "approved"
    task.review_status = "approved"
    task.acknowledged_at = now
    task.acknowledged_by_user_id = user.id
    task.completed_at = now
    task.review_notes = ""
    record_audit(
        db,
        actor_id=user.id,
        company_id=company.id,
        action="onboarding.task_acknowledged",
        entity_type="onboarding_task",
        entity_id=task.id,
    )
    db.commit()
    db.refresh(checklist)
    pct, completed, total = checklist_progress(checklist)
    return {
        "id": task.id,
        "status": task.status,
        "acknowledged_at": task.acknowledged_at,
        "completion_percentage": pct,
        "completed_tasks": completed,
        "total_tasks": total,
        "task": task_to_dict(task),
    }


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
    checklist = db.get(OnboardingChecklist, task.checklist_id)
    emp = db.get(Employee, checklist.employee_id) if checklist else None
    is_hr = user.role in HR_WRITE_ROLES
    if not is_hr:
        if emp is None or emp.user_id != user.id:
            raise HTTPException(
                status_code=403, detail="You can only update your own onboarding tasks"
            )
        if task.assignee_role == "hr":
            raise HTTPException(status_code=403, detail="This task is assigned to HR")

    if payload.document_file_id is not None:
        task.document_file_id = payload.document_file_id

    if payload.employee_nin is not None:
        task.employee_nin = _validate_nin(payload.employee_nin, "Employee NIN")
    if payload.guarantor_nin is not None:
        task.guarantor_nin = _validate_nin(payload.guarantor_nin, "Guarantor NIN")

    if payload.profile_data is not None:
        current = _parse_profile(task.profile_data)
        for key in PROFILE_FIELDS:
            if key in payload.profile_data:
                value = payload.profile_data.get(key)
                current[key] = "" if value is None else str(value).strip()
        task.profile_data = json.dumps(current)

    if payload.status is not None:
        if payload.status not in TASK_STATUSES and payload.status != "completed":
            raise HTTPException(status_code=422, detail="Invalid task status")
        if not is_hr:
            if (
                payload.status == "completed"
                and getattr(task, "policy_assignment_id", None) is not None
            ):
                raise HTTPException(
                    status_code=422,
                    detail="Acknowledge the handbook/policy to complete this task",
                )
            if payload.status in {"approved", "rejected"}:
                raise HTTPException(status_code=403, detail="Only HR can approve or reject onboarding tasks")
            next_status = "submitted" if payload.status == "completed" else payload.status
            if next_status == "submitted":
                missing = _missing_requirements(task)
                if missing:
                    raise HTTPException(status_code=400, detail=missing)
            task.status = next_status
            if next_status == "submitted":
                task.review_status = "pending"
                task.review_notes = ""
                task.completed_at = None
            elif next_status in {"pending", "in_progress"}:
                task.completed_at = None
        else:
            next_status = "approved" if payload.status == "completed" else payload.status
            if next_status == "submitted":
                missing = _missing_requirements(task)
                if missing:
                    raise HTTPException(status_code=400, detail=missing)
            task.status = next_status
            if next_status == "approved":
                task.review_status = "approved"
                task.completed_at = utcnow()
            elif next_status == "rejected":
                task.review_status = "rejected"
                task.completed_at = None
            elif next_status == "submitted":
                task.review_status = "pending"
                task.completed_at = None
            else:
                task.completed_at = None

    if payload.review_status is not None:
        if not is_hr:
            raise HTTPException(status_code=403, detail="Only HR can review onboarding tasks")
        if payload.review_status not in {"pending", "approved", "rejected"}:
            raise HTTPException(status_code=422, detail="Invalid review status")
        task.review_status = payload.review_status
        if payload.review_status == "approved":
            task.status = "approved"
            task.completed_at = utcnow()
        elif payload.review_status == "rejected":
            task.status = "rejected"
            task.completed_at = None
        elif task.status in {"approved", "rejected"}:
            task.status = "submitted"
            task.completed_at = None

        if payload.review_status in {"approved", "rejected"} and emp and emp.user_id:
            approved = payload.review_status == "approved"
            note = task.review_notes.strip()
            message = (
                f"{task.title} was approved."
                if approved
                else f"{task.title} was rejected." + (f" Note: {note}" if note else "")
            )
            db.add(
                Notification(
                    company_id=company.id,
                    user_id=emp.user_id,
                    title="Onboarding task approved" if approved else "Onboarding task rejected",
                    message=message,
                    link="/portal/onboarding",
                )
            )

    if payload.review_notes is not None and is_hr:
        task.review_notes = payload.review_notes

    record_audit(
        db,
        actor_id=user.id,
        company_id=company.id,
        action="onboarding.task_reviewed" if payload.review_status is not None else "onboarding.task_updated",
        entity_type="onboarding_task",
        entity_id=task.id,
    )
    db.commit()
    db.refresh(task)
    db.refresh(checklist)
    pct, completed, total = checklist_progress(checklist) if checklist else (0, 0, 0)
    return {
        "id": task.id,
        "status": task.status,
        "review_status": task.review_status,
        "review_notes": task.review_notes,
        "document_file_id": task.document_file_id,
        "completed_at": task.completed_at,
        "completion_percentage": pct,
        "completed_tasks": completed,
        "total_tasks": total,
        "task": task_to_dict(task),
    }


@router.post("/{checklist_id}/complete", dependencies=[Depends(require_csrf)])
def complete_onboarding(
    checklist_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    company = enforce_tenant(user, db, roles=HR_WRITE_ROLES)
    checklist = db.get(OnboardingChecklist, checklist_id)
    same_company(checklist, company.id, "OnboardingChecklist")

    # Gate: onboarding can only complete when every task is approved
    # (policy tasks count once their assignment is acknowledged, which
    # marks the linked task completed).
    _pct, completed_count, total_count = checklist_progress(checklist)
    if completed_count < total_count:
        raise HTTPException(
            status_code=422,
            detail=(
                f"Onboarding incomplete: {completed_count}/{total_count} tasks "
                "approved. Approve or complete all remaining tasks first."
            ),
        )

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


@router.get("/invitations")
def list_invitations(
    session_pair: tuple[User, object] = Depends(get_current_session),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    user, session = session_pair
    company = enforce_tenant(user, db, roles=HR_WRITE_ROLES, session=session)  # type: ignore[arg-type]
    rows = db.scalars(
        select(EmployeeInvitation)
        .where(EmployeeInvitation.company_id == company.id)
        .order_by(EmployeeInvitation.created_at.desc())
    ).all()
    return [
        {
            "id": inv.id,
            "employee_id": inv.employee_id,
            "email": inv.email,
            "status": inv.status,
            "expires_at": inv.expires_at,
            "created_at": inv.created_at,
        }
        for inv in rows
    ]


@router.post("/invitations", status_code=201, dependencies=[Depends(require_csrf)])
def create_invitation(
    payload: _InviteInFull,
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


@router.post("/invitations/{invitation_id}/revoke", dependencies=[Depends(require_csrf)])
def revoke_invitation(
    invitation_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    company = enforce_tenant(user, db, roles=HR_WRITE_ROLES)
    inv = db.get(EmployeeInvitation, invitation_id)
    same_company(inv, company.id, "Invitation")
    if inv.status != "pending":
        raise HTTPException(status_code=400, detail="Only a pending invitation can be revoked")
    inv.status = "revoked"
    record_audit(
        db,
        actor_id=user.id,
        company_id=company.id,
        action="employee.invitation_revoked",
        entity_type="employee_invitation",
        entity_id=inv.id,
    )
    db.commit()
    db.refresh(inv)
    return {"id": inv.id, "status": inv.status, "employee_id": inv.employee_id}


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


# ============================================================================
# Handbook & policy assignments (E3)
# ============================================================================

POLICY_KINDS = {"policy", "handbook"}


class _AssignPolicyIn(BaseModel):
    employee_id: str
    template_id: str | None = None
    uploaded_file_id: str | None = None
    kind: str = "policy"
    field_values: dict[str, str] | None = None


class _AssignDefaultsIn(BaseModel):
    employee_id: str


class _PolicyDefaultIn(BaseModel):
    template_id: str | None = None
    uploaded_file_id: str | None = None
    kind: str = "policy"


def _own_employee(db: Session, company_id: str, user: User) -> Employee | None:
    return db.scalar(
        select(Employee).where(
            Employee.company_id == company_id, Employee.user_id == user.id
        )
    )


def _resolve_template(
    db: Session, template_id: str, company_id: str
) -> Template:
    template = db.get(Template, template_id)
    if template is None or not (
        template.is_builtin or template.company_id == company_id
    ):
        raise HTTPException(status_code=404, detail="Template not found")
    return template


def _resolve_file(db: Session, file_id: str, company_id: str) -> UploadedFile:
    f = db.get(UploadedFile, file_id)
    same_company(f, company_id, "File")
    return f


def _check_source(payload: BaseModel) -> None:
    has_template = bool(getattr(payload, "template_id", None))
    has_file = bool(getattr(payload, "uploaded_file_id", None))
    if has_template == has_file:
        raise HTTPException(
            status_code=422,
            detail="Provide exactly one of template_id or uploaded_file_id",
        )
    if getattr(payload, "kind", "policy") not in POLICY_KINDS:
        raise HTTPException(status_code=422, detail="Invalid kind")


def _policy_out(a: PolicyAssignment, emp: Employee | None = None) -> dict[str, Any]:
    return {
        "id": a.id,
        "company_id": a.company_id,
        "employee_id": a.employee_id,
        "employee_name": f"{emp.first_name} {emp.last_name}" if emp else None,
        "employee_email": emp.email if emp else None,
        "template_id": a.template_id,
        "uploaded_file_id": a.uploaded_file_id,
        "source_key": a.source_key,
        "kind": a.kind,
        "title": a.title_snapshot,
        "category": a.category_snapshot,
        "template_version": a.template_version,
        "file_version": a.file_version,
        "status": a.status,
        "assigned_by_id": a.assigned_by_id,
        "assigned_at": a.assigned_at,
        "acknowledged_at": a.acknowledged_at,
        "acknowledged_by_id": a.acknowledged_by_id,
        "due_date": a.due_date,
    }


def _create_policy_assignment(
    db: Session,
    company: Company,
    employee: Employee,
    *,
    kind: str,
    assigned_by_id: str | None,
    template: Template | None = None,
    uploaded_file: UploadedFile | None = None,
    checklist_id: str | None = None,
) -> PolicyAssignment:
    """Create (or return the existing active) assignment for one source+version."""
    if template is not None:
        source_key = f"template:{template.id}:{template.version or 1}"
        title = template.name
        category = template.category or ""
        t_version: int | None = template.version or 1
        f_version: int | None = None
    else:
        assert uploaded_file is not None
        source_key = f"file:{uploaded_file.id}:{uploaded_file.version_counter or 1}"
        title = uploaded_file.title or uploaded_file.original_filename
        category = uploaded_file.category_slug or ""
        t_version = None
        f_version = uploaded_file.version_counter or 1

    existing = db.scalar(
        select(PolicyAssignment).where(
            PolicyAssignment.company_id == company.id,
            PolicyAssignment.employee_id == employee.id,
            PolicyAssignment.source_key == source_key,
        )
    )
    if existing is not None and existing.status != "superseded":
        return existing

    # A newer template version supersedes still-open older assignments.
    if template is not None:
        older = db.scalars(
            select(PolicyAssignment).where(
                PolicyAssignment.company_id == company.id,
                PolicyAssignment.employee_id == employee.id,
                PolicyAssignment.template_id == template.id,
                PolicyAssignment.status != "superseded",
            )
        ).all()
        for old in older:
            if (old.template_version or 1) < (template.version or 1):
                old.status = "superseded"

    assignment = PolicyAssignment(
        company_id=company.id,
        employee_id=employee.id,
        template_id=template.id if template else None,
        uploaded_file_id=uploaded_file.id if uploaded_file else None,
        source_key=source_key,
        kind=kind,
        title_snapshot=title[:255],
        category_snapshot=category[:60],
        template_version=t_version,
        file_version=f_version,
        status="assigned",
        assigned_by_id=assigned_by_id,
    )
    db.add(assignment)
    db.flush()

    if checklist_id:
        db.add(
            OnboardingTask(
                checklist_id=checklist_id,
                company_id=company.id,
                title=(
                    "Read employee handbook"
                    if kind == "handbook"
                    else f"Acknowledge policy: {title}"[:160]
                ),
                description=f"{title} (v{t_version or f_version})",
                assignee_role="employee",
                requires_document=False,
                policy_assignment_id=assignment.id,
            )
        )

    record_audit(
        db,
        actor_id=assigned_by_id,
        company_id=company.id,
        action="policy.assigned",
        entity_type="policy_assignment",
        entity_id=assignment.id,
    )
    if employee.user_id:
        db.add(
            Notification(
                company_id=company.id,
                user_id=employee.user_id,
                title="New handbook/policy assigned"
                if kind == "handbook"
                else "New company policy assigned",
                message=f"HR assigned '{title}' for you to read and acknowledge.",
                link="/onboarding",
            )
        )
    return assignment


def _assign_company_defaults(
    db: Session,
    company: Company,
    employee: Employee,
    assigned_by_id: str | None,
    checklist_id: str | None = None,
) -> list[PolicyAssignment]:
    defaults = db.scalars(
        select(CompanyPolicyDefault).where(
            CompanyPolicyDefault.company_id == company.id
        )
    ).all()
    created: list[PolicyAssignment] = []
    for d in defaults:
        template = db.get(Template, d.template_id) if d.template_id else None
        uploaded_file = (
            db.get(UploadedFile, d.uploaded_file_id) if d.uploaded_file_id else None
        )
        if template is None and uploaded_file is None:
            continue
        if template is not None and not (
            template.is_builtin or template.company_id == company.id
        ):
            continue
        if uploaded_file is not None and uploaded_file.company_id != company.id:
            continue
        created.append(
            _create_policy_assignment(
                db,
                company,
                employee,
                kind=d.kind,
                assigned_by_id=assigned_by_id,
                template=template,
                uploaded_file=uploaded_file,
                checklist_id=checklist_id,
            )
        )
    return created


def _policy_access(
    db: Session, user: User, assignment: PolicyAssignment
) -> Employee | None:
    """Return the owning employee; raise 403 unless HR or the owner."""
    emp = db.get(Employee, assignment.employee_id)
    if user.role in HR_WRITE_ROLES:
        return emp
    if emp is not None and emp.user_id == user.id:
        return emp
    raise HTTPException(status_code=403, detail="You do not have access to this assignment")


def _default_out(
    db: Session, d: CompanyPolicyDefault
) -> dict[str, Any]:
    title = ""
    if d.template_id:
        t = db.get(Template, d.template_id)
        title = t.name if t else ""
    elif d.uploaded_file_id:
        f = db.get(UploadedFile, d.uploaded_file_id)
        title = (f.title or f.original_filename) if f else ""
    return {
        "id": d.id,
        "company_id": d.company_id,
        "template_id": d.template_id,
        "uploaded_file_id": d.uploaded_file_id,
        "kind": d.kind,
        "title": title,
        "category": "",
        "created_at": d.created_at,
    }


@router.post("/policies/handbook-file", status_code=201, dependencies=[Depends(require_csrf)])
async def upload_handbook_file(
    file: UploadFile = File(...),
    session_pair: tuple[User, object] = Depends(get_current_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    user, session = session_pair
    company = enforce_tenant(user, db, roles=HR_WRITE_ROLES, session=session)  # type: ignore[arg-type]
    data = await file.read()
    safe_name, ext, mime = validate_upload(data, file.filename, file.content_type)
    storage = get_storage()
    stored = storage.upload(data, filename=safe_name, content_type=mime)
    rec = UploadedFile(
        company_id=company.id,
        category_slug="handbook",
        title=safe_name,
        original_filename=safe_name,
        mime_type=mime,
        extension=ext,
        size_bytes=stored.size,
        storage_backend=storage.name,
        storage_key=stored.key,
        storage_url=stored.url,
        access_level="restricted",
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
            note="Handbook / policy document",
        )
    )
    record_audit(
        db,
        actor_id=user.id,
        company_id=company.id,
        action="policy.file_uploaded",
        entity_type="uploaded_file",
        entity_id=rec.id,
    )
    db.commit()
    return {
        "id": rec.id,
        "title": rec.title,
        "original_filename": rec.original_filename,
        "mime_type": rec.mime_type,
        "extension": rec.extension,
        "size_bytes": rec.size_bytes,
        "version_counter": rec.version_counter,
    }


@router.post("/policies", status_code=201, dependencies=[Depends(require_csrf)])
def assign_policy(
    payload: _AssignPolicyIn,
    session_pair: tuple[User, object] = Depends(get_current_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    user, session = session_pair
    company = enforce_tenant(user, db, roles=HR_WRITE_ROLES, session=session)  # type: ignore[arg-type]
    _check_source(payload)
    emp = db.get(Employee, payload.employee_id)
    same_company(emp, company.id, "Employee")
    template = (
        _resolve_template(db, payload.template_id, company.id)
        if payload.template_id
        else None
    )
    uploaded_file = (
        _resolve_file(db, payload.uploaded_file_id, company.id)
        if payload.uploaded_file_id
        else None
    )
    # Link to the employee's onboarding checklist task when one exists.
    checklist = db.scalar(
        select(OnboardingChecklist).where(
            OnboardingChecklist.company_id == company.id,
            OnboardingChecklist.employee_id == emp.id,
        )
    )
    if template is not None and payload.field_values:
        def _subst(node: Any) -> Any:
            if isinstance(node, dict):
                out_node = dict(node)
                if isinstance(out_node.get("text"), str):
                    txt = out_node["text"]
                    for k, v in (payload.field_values or {}).items():
                        txt = txt.replace("{{" + k + "}}", str(v))
                    out_node["text"] = txt
                if isinstance(out_node.get("content"), list):
                    out_node["content"] = [_subst(c) for c in out_node["content"]]
                return out_node
            if isinstance(node, list):
                return [_subst(c) for c in node]
            return node

        custom_tpl = Template(
            company_id=company.id,
            name=f"{template.name} ({emp.first_name} {emp.last_name})"[:120],
            category=template.category,
            description=template.description,
            structure=_subst(template.structure or {}),
            fields=[],
            is_builtin=False,
        )
        db.add(custom_tpl)
        db.flush()
        template = custom_tpl

    # Idempotency (same source+version) handled inside _create_policy_assignment.
    assignment = _create_policy_assignment(
        db,
        company,
        emp,
        kind=payload.kind,
        assigned_by_id=user.id,
        template=template,
        uploaded_file=uploaded_file,
        checklist_id=checklist.id if checklist else None,
    )
    db.commit()
    db.refresh(assignment)
    return _policy_out(assignment, emp)


@router.post("/policies/assign-defaults", dependencies=[Depends(require_csrf)])
def assign_defaults(
    payload: _AssignDefaultsIn,
    session_pair: tuple[User, object] = Depends(get_current_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    user, session = session_pair
    company = enforce_tenant(user, db, roles=HR_WRITE_ROLES, session=session)  # type: ignore[arg-type]
    emp = db.get(Employee, payload.employee_id)
    same_company(emp, company.id, "Employee")
    checklist = db.scalar(
        select(OnboardingChecklist).where(
            OnboardingChecklist.company_id == company.id,
            OnboardingChecklist.employee_id == emp.id,
        )
    )
    created = _assign_company_defaults(
        db, company, emp, user.id, checklist.id if checklist else None
    )
    db.commit()
    return {"employee_id": emp.id, "assigned": [_policy_out(a, emp) for a in created]}


@router.get("/policies/defaults")
def list_policy_defaults(
    session_pair: tuple[User, object] = Depends(get_current_session),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    user, session = session_pair
    company = enforce_tenant(user, db, roles=HR_WRITE_ROLES, session=session)  # type: ignore[arg-type]
    rows = db.scalars(
        select(CompanyPolicyDefault)
        .where(CompanyPolicyDefault.company_id == company.id)
        .order_by(CompanyPolicyDefault.created_at)
    ).all()
    return [_default_out(db, d) for d in rows]


@router.post("/policies/defaults", status_code=201, dependencies=[Depends(require_csrf)])
def add_policy_default(
    payload: _PolicyDefaultIn,
    session_pair: tuple[User, object] = Depends(get_current_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    user, session = session_pair
    company = enforce_tenant(user, db, roles=HR_WRITE_ROLES, session=session)  # type: ignore[arg-type]
    _check_source(payload)
    template = (
        _resolve_template(db, payload.template_id, company.id)
        if payload.template_id
        else None
    )
    uploaded_file = (
        _resolve_file(db, payload.uploaded_file_id, company.id)
        if payload.uploaded_file_id
        else None
    )
    existing = db.scalar(
        select(CompanyPolicyDefault).where(
            CompanyPolicyDefault.company_id == company.id,
            CompanyPolicyDefault.template_id == (template.id if template else None),
            CompanyPolicyDefault.uploaded_file_id
            == (uploaded_file.id if uploaded_file else None),
            CompanyPolicyDefault.kind == payload.kind,
        )
    )
    if existing is not None:
        return _default_out(db, existing)
    row = CompanyPolicyDefault(
        company_id=company.id,
        template_id=template.id if template else None,
        uploaded_file_id=uploaded_file.id if uploaded_file else None,
        kind=payload.kind,
        created_by_id=user.id,
    )
    db.add(row)
    record_audit(
        db,
        actor_id=user.id,
        company_id=company.id,
        action="policy.default_added",
        entity_type="company_policy_default",
        entity_id=row.id,
    )
    db.commit()
    db.refresh(row)
    return _default_out(db, row)


@router.delete("/policies/defaults/{default_id}", status_code=204, dependencies=[Depends(require_csrf)])
def remove_policy_default(
    default_id: str,
    session_pair: tuple[User, object] = Depends(get_current_session),
    db: Session = Depends(get_db),
) -> None:
    user, session = session_pair
    company = enforce_tenant(user, db, roles=HR_WRITE_ROLES, session=session)  # type: ignore[arg-type]
    row = db.get(CompanyPolicyDefault, default_id)
    same_company(row, company.id, "Policy default")
    record_audit(
        db,
        actor_id=user.id,
        company_id=company.id,
        action="policy.default_removed",
        entity_type="company_policy_default",
        entity_id=row.id,
    )
    db.delete(row)
    db.commit()


@router.get("/policies/status")
def policy_status(
    session_pair: tuple[User, object] = Depends(get_current_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    user, session = session_pair
    company = enforce_tenant(user, db, roles=HR_WRITE_ROLES, session=session)  # type: ignore[arg-type]
    rows = db.scalars(
        select(PolicyAssignment).where(
            PolicyAssignment.company_id == company.id,
            PolicyAssignment.status != "superseded",
        )
    ).all()
    employees = {
        e.id
        for e in db.scalars(
            select(Employee).where(Employee.company_id == company.id)
        ).all()
    }
    emp_map = {
        e.id: e
        for e in db.scalars(
            select(Employee).where(Employee.company_id == company.id)
        ).all()
    }
    by_employee: dict[str, dict[str, Any]] = {}
    for a in rows:
        entry = by_employee.setdefault(
            a.employee_id,
            {
                "employee_id": a.employee_id,
                "employee_name": (
                    f"{emp_map[a.employee_id].first_name} {emp_map[a.employee_id].last_name}"
                    if a.employee_id in emp_map
                    else None
                ),
                "assigned": 0,
                "acknowledged": 0,
                "outstanding": [],
            },
        )
        entry["assigned"] += 1
        if a.status == "acknowledged":
            entry["acknowledged"] += 1
        else:
            entry["outstanding"].append(a.title_snapshot)
    by_policy: dict[str, dict[str, Any]] = {}
    for a in rows:
        key = a.source_key.rsplit(":", 1)[0]
        entry = by_policy.setdefault(
            key,
            {
                "source_key": key,
                "title": a.title_snapshot,
                "kind": a.kind,
                "assigned": 0,
                "acknowledged": 0,
            },
        )
        entry["assigned"] += 1
        if a.status == "acknowledged":
            entry["acknowledged"] += 1
    _ = employees
    return {
        "total_assignments": len(rows),
        "acknowledged": sum(1 for a in rows if a.status == "acknowledged"),
        "outstanding": sum(1 for a in rows if a.status == "assigned"),
        "by_employee": sorted(by_employee.values(), key=lambda x: x["employee_name"] or ""),
        "by_policy": sorted(by_policy.values(), key=lambda x: x["title"]),
    }


@router.get("/policies")
def list_policies(
    employee_id: str | None = Query(default=None),
    status: str | None = Query(default=None),
    kind: str | None = Query(default=None),
    session_pair: tuple[User, object] = Depends(get_current_session),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    user, session = session_pair
    company = enforce_tenant(user, db, roles=DIRECTORY_READ_ROLES, session=session)  # type: ignore[arg-type]
    stmt = select(PolicyAssignment).where(
        PolicyAssignment.company_id == company.id
    )
    if user.role not in HR_WRITE_ROLES:
        emp = _own_employee(db, company.id, user)
        if emp is None:
            return []
        stmt = stmt.where(PolicyAssignment.employee_id == emp.id)
    elif employee_id:
        stmt = stmt.where(PolicyAssignment.employee_id == employee_id)
    if status:
        stmt = stmt.where(PolicyAssignment.status == status)
    if kind:
        stmt = stmt.where(PolicyAssignment.kind == kind)
    rows = db.scalars(stmt.order_by(PolicyAssignment.assigned_at.desc())).all()
    emp_map = {
        e.id: e
        for e in db.scalars(
            select(Employee).where(Employee.company_id == company.id)
        ).all()
    }
    return [_policy_out(a, emp_map.get(a.employee_id)) for a in rows]


@router.get("/policies/{assignment_id}")
def get_policy(
    assignment_id: str,
    session_pair: tuple[User, object] = Depends(get_current_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    user, session = session_pair
    company = enforce_tenant(user, db, roles=DIRECTORY_READ_ROLES, session=session)  # type: ignore[arg-type]
    assignment = db.get(PolicyAssignment, assignment_id)
    same_company(assignment, company.id, "Policy assignment")
    emp = _policy_access(db, user, assignment)
    out = _policy_out(assignment, emp)
    if assignment.template_id:
        template = db.get(Template, assignment.template_id)
        if template is not None:
            try:
                text = plain_text(parse_content(template.structure))
            except ContentError:
                text = ""
            out["content"] = template.structure or {}
            out["fields"] = template.fields or []
            out["plain_text"] = " ".join(text.split())
            out["current_template_version"] = template.version
    elif assignment.uploaded_file_id:
        f = db.get(UploadedFile, assignment.uploaded_file_id)
        if f is not None:
            out["file"] = {
                "id": f.id,
                "title": f.title,
                "original_filename": f.original_filename,
                "mime_type": f.mime_type,
                "extension": f.extension,
                "size_bytes": f.size_bytes,
                "download_path": f"/api/onboarding/policies/{assignment.id}/file",
            }
    return out


@router.patch("/policies/{assignment_id}", dependencies=[Depends(require_csrf)])
def update_policy_assignment(
    assignment_id: str,
    payload: dict[str, Any],
    session_pair: tuple[User, object] = Depends(get_current_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    user, session = session_pair
    company = enforce_tenant(user, db, roles=HR_WRITE_ROLES, session=session)  # type: ignore[arg-type]
    assignment = db.get(PolicyAssignment, assignment_id)
    same_company(assignment, company.id, "Policy assignment")
    emp = db.get(Employee, assignment.employee_id)
    if emp is None:
        raise HTTPException(status_code=404, detail="Employee not found")

    if isinstance(payload.get("title"), str) and payload["title"].strip():
        assignment.title = payload["title"].strip()[:200]

    if isinstance(payload.get("plain_text"), str):
        paragraphs = [
            {
                "type": "paragraph",
                "content": [{"type": "text", "text": line}],
            }
            for line in payload["plain_text"].splitlines()
            if line.strip()
        ]
        if not paragraphs:
            paragraphs = [{"type": "paragraph", "content": []}]
        custom_tpl = Template(
            company_id=company.id,
            name=f"{assignment.title} ({emp.first_name} {emp.last_name})"[:120],
            category="Custom",
            description="Employee-specific policy override",
            structure={"type": "doc", "content": paragraphs},
            fields=[],
            is_builtin=False,
        )
        db.add(custom_tpl)
        db.flush()
        assignment.template_id = custom_tpl.id
        assignment.template_version = custom_tpl.version

    db.commit()
    db.refresh(assignment)
    return _policy_out(assignment, emp)


@router.get("/policies/{assignment_id}/pdf")
def download_policy_pdf(
    assignment_id: str,
    session_pair: tuple[User, object] = Depends(get_current_session),
    db: Session = Depends(get_db),
) -> Response:
    user, session = session_pair
    company = enforce_tenant(user, db, roles=DIRECTORY_READ_ROLES, session=session)  # type: ignore[arg-type]
    assignment = db.get(PolicyAssignment, assignment_id)
    same_company(assignment, company.id, "Policy assignment")
    _policy_access(db, user, assignment)

    if assignment.uploaded_file_id:
        return download_policy_file(
            assignment_id=assignment_id,
            inline=False,
            session_pair=session_pair,
            db=db,
        )

    text = ""
    if assignment.template_id:
        template = db.get(Template, assignment.template_id)
        if template is not None:
            try:
                text = plain_text(parse_content(template.structure))
            except ContentError:
                text = ""

    from html import escape
    from app.services.export.pdf import render_pdf_from_html

    paragraphs_html = "".join(
        f"<p>{escape(line)}</p>" for line in text.splitlines() if line.strip()
    ) or f"<p>{escape(assignment.title)}</p>"
    html = (
        "<!doctype html><html><head><meta charset='utf-8'>"
        "<style>body{font-family:system-ui,-apple-system,sans-serif;line-height:1.6;color:#111;padding:36px;max-width:760px;margin:0 auto;}h1{font-size:20px;margin-bottom:16px;}p{margin:0 0 10px;font-size:13px;}</style>"
        f"</head><body><h1>{escape(assignment.title)}</h1>{paragraphs_html}</body></html>"
    )
    pdf_bytes = render_pdf_from_html(html)
    safe_name = "".join(c if c.isalnum() or c in "-_" else "_" for c in assignment.title).strip("_") or "policy"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{safe_name}.pdf"'},
    )


@router.get("/policies/{assignment_id}/file")
def download_policy_file(
    assignment_id: str,
    inline: bool = Query(default=False),
    session_pair: tuple[User, object] = Depends(get_current_session),
    db: Session = Depends(get_db),
) -> Response:
    user, session = session_pair
    company = enforce_tenant(user, db, roles=DIRECTORY_READ_ROLES, session=session)  # type: ignore[arg-type]
    assignment = db.get(PolicyAssignment, assignment_id)
    same_company(assignment, company.id, "Policy assignment")
    _policy_access(db, user, assignment)
    if not assignment.uploaded_file_id:
        raise HTTPException(status_code=404, detail="This assignment has no file")
    f = db.get(UploadedFile, assignment.uploaded_file_id)
    if f is None or f.deleted_at is not None:
        raise HTTPException(status_code=404, detail="File not found")
    storage = get_storage()
    signed = storage.signed_url(f.storage_key, expires_in=300)
    if signed:
        return RedirectResponse(url=signed, status_code=307)
    data = storage.read(f.storage_key)
    disp = "inline" if inline else "attachment"
    return Response(
        content=data,
        media_type=f.mime_type,
        headers={
            "Content-Disposition": f'{disp}; filename="{f.original_filename}"'
        },
    )


@router.post("/policies/{assignment_id}/acknowledge", dependencies=[Depends(require_csrf)])
def acknowledge_policy(
    assignment_id: str,
    session_pair: tuple[User, object] = Depends(get_current_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    user, session = session_pair
    company = enforce_tenant(user, db, roles=DIRECTORY_READ_ROLES, session=session)  # type: ignore[arg-type]
    assignment = db.get(PolicyAssignment, assignment_id)
    same_company(assignment, company.id, "Policy assignment")
    emp = db.get(Employee, assignment.employee_id)
    if emp is None or emp.user_id != user.id:
        raise HTTPException(
            status_code=403, detail="You can only acknowledge your own assignments"
        )
    if assignment.status == "superseded":
        raise HTTPException(
            status_code=400, detail="This assignment was superseded by a newer version"
        )
    if assignment.status != "acknowledged":
        assignment.status = "acknowledged"
        assignment.acknowledged_at = utcnow()
        assignment.acknowledged_by_id = user.id
        task = db.scalar(
            select(OnboardingTask).where(
                OnboardingTask.policy_assignment_id == assignment.id
            )
        )
        if task is not None and task.status != "completed":
            task.status = "completed"
            task.completed_at = utcnow()
        record_audit(
            db,
            actor_id=user.id,
            company_id=company.id,
            action="policy.acknowledged",
            entity_type="policy_assignment",
            entity_id=assignment.id,
        )
    db.commit()
    db.refresh(assignment)
    return _policy_out(assignment, emp)
