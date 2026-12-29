"""Super-admin routes for companies, people, and audit events."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import get_db
from app.deps import require_csrf, require_super_admin
from app.models import AuditEvent, Company, Employee, User
from app.routes.company import company_out
from app.schemas import (
    AuditEventOut,
    CompanyCreateIn,
    CompanyDetailOut,
    CompanyOut,
    CompanyUpdateIn,
    CompanyUserUpdateIn,
    PlatformEmployeeOut,
    UserOut,
)
from app.security import hash_password
from app.tenancy import delete_company, record_audit, unique_company_slug, user_payload

router = APIRouter(
    prefix="/api/platform",
    tags=["platform"],
    dependencies=[Depends(require_csrf), Depends(require_super_admin)],
)


def _detail(db: Session, company: Company) -> CompanyDetailOut:
    base = company_out(db, company)
    users = db.scalars(
        select(User).where(User.company_id == company.id).order_by(User.created_at.asc())
    ).all()
    return CompanyDetailOut(
        **base.model_dump(),
        users=[UserOut.model_validate(user_payload(row)) for row in users],
    )


@router.get("/companies", response_model=list[CompanyOut])
def list_companies(
    status: str | None = Query(default=None),
    db: Session = Depends(get_db),
) -> list[CompanyOut]:
    stmt = select(Company).order_by(Company.created_at.desc())
    if status:
        stmt = stmt.where(Company.status == status)
    return [company_out(db, company) for company in db.scalars(stmt).all()]


@router.post("/companies", response_model=CompanyDetailOut, status_code=201)
def create_company(
    payload: CompanyCreateIn,
    actor: User = Depends(require_super_admin),
    db: Session = Depends(get_db),
) -> CompanyDetailOut:
    company = Company(
        name=payload.name.strip(),
        slug=unique_company_slug(db, payload.name),
        contact_email=(payload.contact_email or "").strip().lower(),
        phone=(payload.phone or "").strip(),
        address=(payload.address or "").strip(),
        industry=(payload.industry or "").strip(),
        status="active",
    )
    db.add(company)
    db.flush()
    if payload.admin_email:
        email = payload.admin_email.strip().lower()
        if db.scalar(select(User).where(User.email == email)) is not None:
            raise HTTPException(status_code=409, detail="An account with that email already exists")
        if not payload.admin_password:
            raise HTTPException(status_code=422, detail="Admin password is required")
        db.add(
            User(
                email=email,
                password_hash=hash_password(payload.admin_password),
                name=(payload.admin_name or email.split("@")[0]).strip(),
                role="company_admin",
                company_id=company.id,
                company=company,
            )
        )
    record_audit(
        db,
        actor_id=actor.id,
        company_id=company.id,
        action="company.created",
        entity_type="company",
        entity_id=company.id,
    )
    db.commit()
    db.refresh(company)
    return _detail(db, company)


@router.get("/companies/{company_id}", response_model=CompanyDetailOut)
def get_company(
    company_id: str,
    db: Session = Depends(get_db),
) -> CompanyDetailOut:
    company = db.get(Company, company_id)
    if company is None:
        raise HTTPException(status_code=404, detail="Company not found")
    return _detail(db, company)


@router.patch("/companies/{company_id}", response_model=CompanyDetailOut)
def update_company(
    company_id: str,
    payload: CompanyUpdateIn,
    actor: User = Depends(require_super_admin),
    db: Session = Depends(get_db),
) -> CompanyDetailOut:
    company = db.get(Company, company_id)
    if company is None:
        raise HTTPException(status_code=404, detail="Company not found")
    data = payload.model_dump(exclude_unset=True)
    if data.get("name"):
        company.name = data["name"].strip()
    if "contact_email" in data and data["contact_email"] is not None:
        company.contact_email = data["contact_email"].strip().lower()
    if "phone" in data and data["phone"] is not None:
        company.phone = data["phone"].strip()
    if "address" in data and data["address"] is not None:
        company.address = data["address"].strip()
    if "industry" in data and data["industry"] is not None:
        company.industry = data["industry"].strip()
    for flag in ("employees_enabled", "recruitment_enabled", "documents_enabled"):
        if flag in data and data[flag] is not None:
            setattr(company, flag, data[flag])
    record_audit(
        db,
        actor_id=actor.id,
        company_id=company.id,
        action="company.updated",
        entity_type="company",
        entity_id=company.id,
    )
    db.commit()
    db.refresh(company)
    return _detail(db, company)


def _set_status(
    company_id: str, status: str, action: str, actor: User, db: Session
) -> CompanyDetailOut:
    company = db.get(Company, company_id)
    if company is None:
        raise HTTPException(status_code=404, detail="Company not found")
    company.status = status
    record_audit(
        db,
        actor_id=actor.id,
        company_id=company.id,
        action=action,
        entity_type="company",
        entity_id=company.id,
    )
    db.commit()
    db.refresh(company)
    return _detail(db, company)


@router.post("/companies/{company_id}/approve", response_model=CompanyDetailOut)
def approve_company(
    company_id: str,
    actor: User = Depends(require_super_admin),
    db: Session = Depends(get_db),
) -> CompanyDetailOut:
    return _set_status(company_id, "active", "company.approved", actor, db)


@router.post("/companies/{company_id}/suspend", response_model=CompanyDetailOut)
def suspend_company(
    company_id: str,
    actor: User = Depends(require_super_admin),
    db: Session = Depends(get_db),
) -> CompanyDetailOut:
    return _set_status(company_id, "suspended", "company.suspended", actor, db)


@router.delete("/companies/{company_id}", status_code=204)
def remove_company(
    company_id: str,
    actor: User = Depends(require_super_admin),
    db: Session = Depends(get_db),
) -> None:
    company = db.get(Company, company_id)
    if company is None:
        raise HTTPException(status_code=404, detail="Company not found")
    record_audit(
        db,
        actor_id=actor.id,
        company_id=None,
        action="company.deleted",
        entity_type="company",
        entity_id=company.id,
    )
    delete_company(db, company)
    db.commit()


@router.patch("/users/{user_id}", response_model=UserOut)
def update_platform_user(
    user_id: str,
    payload: CompanyUserUpdateIn,
    actor: User = Depends(require_super_admin),
    db: Session = Depends(get_db),
) -> UserOut:
    member = db.get(User, user_id)
    if member is None or member.role == "super_admin":
        raise HTTPException(status_code=404, detail="User not found")
    data = payload.model_dump(exclude_unset=True)
    if data.get("is_active") is not None:
        member.is_active = data["is_active"]
        if data["is_active"] is False:
            record_audit(
                db,
                actor_id=actor.id,
                company_id=member.company_id,
                action="user.deactivated",
                entity_type="user",
                entity_id=member.id,
            )
    if data.get("role") is not None:
        member.role = data["role"]
    db.commit()
    db.refresh(member)
    return UserOut.model_validate(user_payload(member))


@router.get("/users", response_model=list[UserOut])
def list_platform_users(
    q: str | None = Query(default=None, max_length=200),
    account_type: str | None = Query(default=None, max_length=30),
    db: Session = Depends(get_db),
) -> list[UserOut]:
    stmt = select(User).order_by(User.created_at.desc())
    if account_type:
        stmt = stmt.where(User.account_type == account_type)
    if q:
        term = f"%{q.strip()}%"
        stmt = stmt.where(
            User.name.ilike(term) | User.email.ilike(term) | User.role.ilike(term)
        )
    users = db.scalars(stmt.limit(300)).all()
    return [UserOut.model_validate(user_payload(u)) for u in users]


@router.post("/users/{user_id}/promote-owner", response_model=UserOut)
def promote_user_to_owner(
    user_id: str,
    db: Session = Depends(get_db),
) -> UserOut:
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=404, detail="User not found")
    user.account_type = "owner"
    if user.company_id:
        company = db.get(Company, user.company_id)
        if company is not None:
            company.owner_id = user.id
    db.commit()
    db.refresh(user)
    return UserOut.model_validate(user_payload(user))


@router.get("/employees", response_model=list[PlatformEmployeeOut])
def list_employees(
    q: str | None = Query(default=None, max_length=200),
    db: Session = Depends(get_db),
) -> list[PlatformEmployeeOut]:
    stmt = (
        select(Employee, Company.name)
        .join(Company, Company.id == Employee.company_id)
        .order_by(Company.name.asc(), Employee.last_name.asc())
    )
    if q:
        term = f"%{q.strip()}%"
        stmt = stmt.where(
            Employee.first_name.ilike(term)
            | Employee.last_name.ilike(term)
            | Employee.email.ilike(term)
            | Company.name.ilike(term)
        )
    rows = db.execute(stmt.limit(200)).all()
    return [
        PlatformEmployeeOut(
            id=employee.id,
            company_id=employee.company_id,
            company_name=company_name,
            employee_code=employee.employee_code,
            first_name=employee.first_name,
            last_name=employee.last_name,
            email=employee.email,
            job_title=employee.job_title,
            employment_status=employee.employment_status,
            created_at=employee.created_at,
        )
        for employee, company_name in rows
    ]


@router.get("/audit", response_model=list[AuditEventOut])
def list_audit(
    db: Session = Depends(get_db),
) -> list[AuditEventOut]:
    rows = db.scalars(select(AuditEvent).order_by(AuditEvent.created_at.desc()).limit(200)).all()
    items: list[AuditEventOut] = []
    for event in rows:
        actor = db.get(User, event.actor_id) if event.actor_id else None
        company = db.get(Company, event.company_id) if event.company_id else None
        items.append(
            AuditEventOut(
                id=event.id,
                actor_id=event.actor_id,
                actor_email=actor.email if actor else None,
                company_id=event.company_id,
                company_name=company.name if company else None,
                action=event.action,
                entity_type=event.entity_type,
                entity_id=event.entity_id,
                created_at=event.created_at,
            )
        )
    return items
