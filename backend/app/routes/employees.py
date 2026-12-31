"""Employee directory and management routes."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.db import get_db
from app.deps import get_current_user, require_csrf, require_employees
from app.tenancy import HR_WRITE_ROLES, record_audit, same_company

ALLOWED_EMPLOYMENT_STATUSES = {
    "pending_onboarding",
    "onboarding",
    "active",
    "on_leave",
    "suspended",
    "resigned",
    "terminated",
}
from app.models import Department, Document, Employee, UploadedFile, User
from app.schemas import (
    DocumentSummaryOut,
    EmployeeCreateIn,
    EmployeeDetailOut,
    EmployeeListOut,
    EmployeeSummaryOut,
    EmployeeUpdateIn,
)

router = APIRouter(
    prefix="/api/employees",
    tags=["employees"],
    dependencies=[Depends(require_csrf), Depends(require_employees)],
)


def _to_summary(emp: Employee) -> EmployeeSummaryOut:
    dept_name = emp.department.name if emp.department else None
    mgr_name = f"{emp.manager.first_name} {emp.manager.last_name}" if emp.manager else None
    return EmployeeSummaryOut(
        id=emp.id,
        employee_code=emp.employee_code,
        first_name=emp.first_name,
        last_name=emp.last_name,
        email=emp.email,
        phone=emp.phone,
        job_title=emp.job_title,
        department_id=emp.department_id,
        department_name=dept_name,
        manager_id=emp.manager_id,
        manager_name=mgr_name,
        employment_status=emp.employment_status,
        employment_type=emp.employment_type,
        hire_date=emp.hire_date,
        created_at=emp.created_at,
    )


@router.get("", response_model=EmployeeListOut)
def list_employees(
    query: str | None = Query(None, description="Search by name, email or code"),
    department_id: str | None = Query(None),
    status: str | None = Query(None),
    limit: int = Query(50, ge=1, le=100),
    offset: int = Query(0, ge=0),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> EmployeeListOut:
    stmt = select(Employee).where(Employee.company_id == user.company_id)

    if query:
        term = f"%{query.strip()}%"
        stmt = stmt.where(
            or_(
                Employee.first_name.ilike(term),
                Employee.last_name.ilike(term),
                Employee.email.ilike(term),
                Employee.employee_code.ilike(term),
            )
        )

    if department_id:
        stmt = stmt.where(Employee.department_id == department_id)

    if status:
        stmt = stmt.where(Employee.employment_status == status)

    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    stmt = stmt.order_by(Employee.last_name.asc()).offset(offset).limit(limit)
    employees = db.scalars(stmt).all()

    return EmployeeListOut(
        items=[_to_summary(emp) for emp in employees],
        total=total,
    )


@router.post("", response_model=EmployeeDetailOut, status_code=201)
def create_employee(
    payload: EmployeeCreateIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> EmployeeDetailOut:
    if payload.department_id:
        same_company(
            db.get(Department, payload.department_id), user.company_id or "", "Department"
        )
    if payload.manager_id:
        same_company(db.get(Employee, payload.manager_id), user.company_id or "", "Manager")
    existing = db.scalar(
        select(Employee).where(
            Employee.company_id == user.company_id,
            (Employee.employee_code == payload.employee_code)
            | (Employee.email == payload.email),
        )
    )
    if existing:
        raise HTTPException(
            status_code=400,
            detail="An employee with this code or email already exists",
        )

    if payload.employment_status not in ALLOWED_EMPLOYMENT_STATUSES:
        raise HTTPException(status_code=422, detail=f"Invalid employment status '{payload.employment_status}'")
    if payload.user_id is not None:
        from app.models import User as UserModel
        linked_user = db.get(UserModel, payload.user_id)
        if linked_user is None or linked_user.company_id != user.company_id:
            raise HTTPException(status_code=404, detail="Linked user not found in this company")

    emp = Employee(
        company_id=user.company_id,
        employee_code=payload.employee_code.strip(),
        first_name=payload.first_name.strip(),
        last_name=payload.last_name.strip(),
        email=payload.email.strip().lower(),
        phone=payload.phone.strip() if payload.phone else None,
        job_title=payload.job_title.strip(),
        department_id=payload.department_id,
        manager_id=payload.manager_id,
        employment_status=payload.employment_status,
        employment_type=payload.employment_type,
        hire_date=payload.hire_date,
        termination_date=payload.termination_date,
        salary=payload.salary,
        currency=payload.currency or "USD",
        notes=payload.notes or "",
        user_id=payload.user_id,
    )
    db.add(emp)
    db.flush()
    from app.tenancy import record_audit
    record_audit(
        db,
        actor_id=user.id,
        company_id=user.company_id,
        action="employee.created",
        entity_type="employee",
        entity_id=emp.id,
    )
    db.commit()
    db.refresh(emp)

    summary = _to_summary(emp)
    return EmployeeDetailOut(
        **summary.model_dump(),
        salary=emp.salary,
        currency=emp.currency,
        notes=emp.notes,
        user_id=emp.user_id,
        termination_date=emp.termination_date,
        document_count=0,
    )


@router.get("/{employee_id}", response_model=EmployeeDetailOut)
def get_employee(
    employee_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> EmployeeDetailOut:
    emp = db.get(Employee, employee_id)
    same_company(emp, user.company_id or "", "Employee")

    doc_count = db.scalar(
        select(func.count(Document.id)).where(Document.employee_id == emp.id)
    ) or 0

    can_see_sensitive = user.role in HR_WRITE_ROLES or emp.user_id == user.id
    summary = _to_summary(emp)
    return EmployeeDetailOut(
        **summary.model_dump(),
        salary=emp.salary if can_see_sensitive else None,
        currency=emp.currency,
        notes=(emp.notes or "") if can_see_sensitive else "",
        user_id=emp.user_id,
        termination_date=emp.termination_date,
        document_count=doc_count,
    )


@router.patch("/{employee_id}", response_model=EmployeeDetailOut)
def update_employee(
    employee_id: str,
    payload: EmployeeUpdateIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> EmployeeDetailOut:
    emp = db.get(Employee, employee_id)
    same_company(emp, user.company_id or "", "Employee")

    data = payload.model_dump(exclude_unset=True)
    if "employment_status" in data and data["employment_status"] not in ALLOWED_EMPLOYMENT_STATUSES:
        raise HTTPException(
            status_code=422,
            detail=f"Invalid employment status '{data['employment_status']}'",
        )
    if data.get("department_id"):
        same_company(
            db.get(Department, data["department_id"]), user.company_id or "", "Department"
        )
    if data.get("manager_id"):
        same_company(db.get(Employee, data["manager_id"]), user.company_id or "", "Manager")
    if data.get("user_id"):
        linked_user = db.get(User, data["user_id"])
        if linked_user is None or linked_user.company_id != (user.company_id or ""):
            raise HTTPException(status_code=404, detail="User not found")
    for field, val in data.items():
        if field in ("first_name", "last_name", "job_title", "employee_code") and val:
            setattr(emp, field, val.strip())
        elif field == "email" and val:
            setattr(emp, field, val.strip().lower())
        else:
            setattr(emp, field, val)

    record_audit(
        db,
        actor_id=user.id,
        company_id=user.company_id or "",
        action="employee.updated",
        entity_type="employee",
        entity_id=emp.id,
    )
    db.commit()
    db.refresh(emp)

    doc_count = db.scalar(
        select(func.count(Document.id)).where(Document.employee_id == emp.id)
    ) or 0

    can_see_sensitive = user.role in HR_WRITE_ROLES or emp.user_id == user.id
    summary = _to_summary(emp)
    return EmployeeDetailOut(
        **summary.model_dump(),
        salary=emp.salary if can_see_sensitive else None,
        currency=emp.currency,
        notes=(emp.notes or "") if can_see_sensitive else "",
        user_id=emp.user_id,
        termination_date=emp.termination_date,
        document_count=doc_count,
    )


@router.get("/{employee_id}/documents", response_model=list[DocumentSummaryOut])
def get_employee_documents(
    employee_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[DocumentSummaryOut]:
    """Retrieve all personnel and contract documents linked to an employee."""
    emp = db.get(Employee, employee_id)
    same_company(emp, user.company_id or "", "Employee")

    docs = db.scalars(
        select(Document)
        .where(Document.employee_id == emp.id)
        .order_by(Document.created_at.desc())
    ).all()

    # Unified personnel file: repository uploads linked to the employee
    # (contracts, IDs, signed docs, transferred CVs) appear alongside
    # authored documents, newest first.
    files = db.scalars(
        select(UploadedFile)
        .where(
            UploadedFile.employee_id == emp.id,
            UploadedFile.deleted_at.is_(None),
        )
        .order_by(UploadedFile.created_at.desc())
    ).all()

    out: list[DocumentSummaryOut] = [
        DocumentSummaryOut(
            id=d.id,
            title=d.title,
            status=d.status,
            template_id=d.template_id,
            employee_id=d.employee_id,
            candidate_id=d.candidate_id,
            category=d.category or "general",
            document_type=d.document_type or "custom",
            word_count=d.word_count or 0,
            version_count=len(d.versions),
            kind="document",
            created_at=d.created_at,
            updated_at=d.updated_at,
        )
        for d in docs
    ]
    out.extend(
        DocumentSummaryOut(
            id=f.id,
            title=f.title or f.original_filename,
            status="file",
            template_id=None,
            employee_id=f.employee_id,
            candidate_id=f.candidate_id,
            category=f.category_slug or "general",
            document_type="file",
            word_count=0,
            version_count=f.version_counter or 1,
            kind="file",
            created_at=f.created_at,
            updated_at=f.updated_at,
        )
        for f in files
    )
    out.sort(key=lambda d: d.created_at, reverse=True)
    return out


@router.delete("/{employee_id}", status_code=204)
def delete_employee(
    employee_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> None:
    emp = db.get(Employee, employee_id)
    same_company(emp, user.company_id or "", "Employee")

    record_audit(
        db,
        actor_id=user.id,
        company_id=user.company_id or "",
        action="employee.deleted",
        entity_type="employee",
        entity_id=emp.id,
    )
    db.delete(emp)
    db.commit()
