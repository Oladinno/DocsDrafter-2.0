"""The signed-in company's profile, people, and home counts."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db import get_db
from app.deps import get_current_session, get_current_user, require_csrf
from app.models import AuthSession, Company, CompanyMembership, Department, Document, Employee, JobPosting, User
from app.routes.documents import _summary, _version_counts
from app.schemas import (
    CompanyOut,
    CompanyOverviewOut,
    DepartmentSummaryOut,
    CompanySelfUpdateIn,
    CompanyUserCreateIn,
    CompanyUserCreatedOut,
    CompanyUserUpdateIn,
    UserOut,
)
from app.security import hash_password
from app.tenancy import (
    ASSIGNABLE_ROLES,
    COMPANY_ADMIN_ROLES,
    DIRECTORY_READ_ROLES,
    DOCUMENT_ROLES,
    RECRUITMENT_ROLES,
    load_company,
    record_audit,
    unique_company_slug,
    user_payload,
)

router = APIRouter(
    prefix="/api/company",
    tags=["company"],
    dependencies=[Depends(require_csrf)],
)


def company_out(db: Session, company: Company) -> CompanyOut:
    employees = (
        db.scalar(
            select(func.count()).select_from(Employee).where(Employee.company_id == company.id)
        )
        or 0
    )
    users = (
        db.scalar(select(func.count()).select_from(User).where(User.company_id == company.id))
        or 0
    )
    return CompanyOut(
        id=company.id,
        name=company.name,
        slug=company.slug,
        contact_email=company.contact_email or "",
        phone=company.phone or "",
        address=company.address or "",
        industry=company.industry or "",
        status=company.status,
        employees_enabled=company.employees_enabled,
        recruitment_enabled=company.recruitment_enabled,
        documents_enabled=company.documents_enabled,
        created_at=company.created_at,
        employee_count=employees,
        user_count=users,
    )


def _require_admin(user: User, db: Session) -> Company:
    if user.role not in COMPANY_ADMIN_ROLES:
        raise HTTPException(status_code=403, detail="Company admin access required")
    return load_company(db, user)


@router.get("", response_model=CompanyOut)
def get_company(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CompanyOut:
    return company_out(db, load_company(db, user))


@router.patch("", response_model=CompanyOut)
def update_company(
    payload: CompanySelfUpdateIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CompanyOut:
    company = _require_admin(user, db)
    if company.status == "suspended":
        raise HTTPException(status_code=403, detail="Company is suspended")
    data = payload.model_dump(exclude_unset=True)
    if "name" in data and data["name"]:
        company.name = data["name"].strip()
    if "contact_email" in data and data["contact_email"] is not None:
        company.contact_email = data["contact_email"].strip().lower()
    if "phone" in data and data["phone"] is not None:
        company.phone = data["phone"].strip()
    if "address" in data and data["address"] is not None:
        company.address = data["address"].strip()
    if "industry" in data and data["industry"] is not None:
        company.industry = data["industry"].strip()
    record_audit(
        db,
        actor_id=user.id,
        company_id=company.id,
        action="company.updated",
        entity_type="company",
        entity_id=company.id,
    )
    db.commit()
    db.refresh(company)
    return company_out(db, company)


@router.get("/overview", response_model=CompanyOverviewOut)
def overview(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CompanyOverviewOut:
    company = load_company(db, user)
    if company.status != "active":
        raise HTTPException(status_code=403, detail=f"Company is {company.status}")
    employee_count = 0
    if user.role in DIRECTORY_READ_ROLES and company.employees_enabled:
        employee_count = (
            db.scalar(
                select(func.count()).select_from(Employee).where(Employee.company_id == company.id)
            )
            or 0
        )
    open_jobs = 0
    if user.role in RECRUITMENT_ROLES and company.recruitment_enabled:
        open_jobs = (
            db.scalar(
                select(func.count())
                .select_from(JobPosting)
                .where(JobPosting.company_id == company.id, JobPosting.status == "open")
            )
            or 0
        )
    documents = []
    counts: dict[str, int] = {}
    document_count = 0
    if user.role in DOCUMENT_ROLES and company.documents_enabled:
        documents = list(
            db.scalars(
                select(Document)
                .where(Document.company_id == company.id)
                .order_by(Document.updated_at.desc())
                .limit(5)
            ).all()
        )
        counts = _version_counts(db, company.id)
        document_count = (
            db.scalar(
                select(func.count()).select_from(Document).where(Document.company_id == company.id)
            )
            or 0
        )
    departments: list[DepartmentSummaryOut] = []
    if user.role in DIRECTORY_READ_ROLES and company.employees_enabled:
        dept_rows = db.execute(
            select(Department, func.count(Employee.id).label("employee_count"))
            .outerjoin(
                Employee,
                (Employee.department_id == Department.id)
                & (Employee.company_id == Department.company_id),
            )
            .where(Department.company_id == company.id)
            .group_by(Department.id)
            .order_by(Department.name.asc())
        ).all()
        departments = [
            DepartmentSummaryOut(
                id=d.id,
                name=d.name,
                code=d.code,
                description=d.description or "",
                manager_id=d.manager_id,
                employee_count=count,
            )
            for d, count in dept_rows
        ]
    return CompanyOverviewOut(
        company=company_out(db, company),
        employee_count=employee_count,
        open_jobs=open_jobs,
        document_count=document_count,
        recent_documents=[_summary(doc, counts.get(doc.id, 0)) for doc in documents],
        departments=departments,
    )


@router.get("/users", response_model=list[UserOut])
def list_users(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[UserOut]:
    company = _require_admin(user, db)
    if company.status != "active":
        raise HTTPException(status_code=403, detail=f"Company is {company.status}")
    rows = db.scalars(
        select(User).where(User.company_id == company.id).order_by(User.created_at.asc())
    ).all()
    return [UserOut.model_validate(user_payload(row)) for row in rows]


@router.post("/users", response_model=CompanyUserCreatedOut, status_code=201)
def create_user(
    payload: CompanyUserCreateIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CompanyUserCreatedOut:
    company = _require_admin(user, db)
    if company.status != "active":
        raise HTTPException(status_code=403, detail=f"Company is {company.status}")
    if payload.role not in ASSIGNABLE_ROLES:
        raise HTTPException(status_code=422, detail="That role cannot be assigned")
    if payload.role == "company_admin" and user.role != "company_admin":
        raise HTTPException(status_code=403, detail="Only a company admin can assign the company_admin role")
    existing = db.scalar(select(User).where(User.email == payload.email))
    if existing is not None:
        raise HTTPException(status_code=409, detail="An account with that email already exists")
    member = User(
        email=payload.email,
        password_hash=hash_password(payload.password),
        name=payload.name.strip() or payload.email.split("@")[0],
        role=payload.role,
        company_id=company.id,
        company=company,
    )
    db.add(member)
    db.flush()
    db.add(
        CompanyMembership(
            user_id=member.id,
            company_id=company.id,
            role=payload.role,
            is_active=True,
        )
    )
    record_audit(
        db,
        actor_id=user.id,
        company_id=company.id,
        action="user.created",
        entity_type="user",
        entity_id=member.id,
    )
    db.commit()
    db.refresh(member)
    body = user_payload(member)
    body["temporary_password"] = payload.password
    return CompanyUserCreatedOut.model_validate(body)


@router.patch("/users/{user_id}", response_model=UserOut)
def update_user(
    user_id: str,
    payload: CompanyUserUpdateIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UserOut:
    company = _require_admin(user, db)
    if company.status != "active":
        raise HTTPException(status_code=403, detail=f"Company is {company.status}")
    member = db.get(User, user_id)
    if member is None or member.company_id != company.id:
        raise HTTPException(status_code=404, detail="User not found")
    data = payload.model_dump(exclude_unset=True)
    membership = db.scalar(
        select(CompanyMembership).where(
            CompanyMembership.user_id == member.id,
            CompanyMembership.company_id == company.id,
        )
    )
    if data.get("role") is not None:
        if data["role"] not in ASSIGNABLE_ROLES:
            raise HTTPException(status_code=422, detail="That role cannot be assigned")
        if data["role"] == "company_admin" and user.role != "company_admin":
            raise HTTPException(status_code=403, detail="Only a company admin can assign the company_admin role")
        member.role = data["role"]
        if membership is not None:
            membership.role = data["role"]
    if data.get("is_active") is False:
        if member.id == user.id:
            raise HTTPException(status_code=400, detail="You cannot deactivate your own account")
        member.is_active = False
        record_audit(
            db,
            actor_id=user.id,
            company_id=company.id,
            action="user.deactivated",
            entity_type="user",
            entity_id=member.id,
        )
    elif data.get("is_active") is True:
        member.is_active = True
    if membership is not None and "is_active" in data and data["is_active"] is not None:
        membership.is_active = bool(data["is_active"])
    db.commit()
    db.refresh(member)
    return UserOut.model_validate(user_payload(member))


@router.get("/audit")
def list_company_audit(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict]:
    if user.role not in COMPANY_ADMIN_ROLES or not user.company_id:
        raise HTTPException(status_code=403, detail="Only company administrators can view audit logs")
    from app.models import AuditEvent
    rows = db.scalars(
        select(AuditEvent)
        .where(AuditEvent.company_id == user.company_id)
        .order_by(AuditEvent.created_at.desc())
        .limit(200)
    ).all()
    return [
        {
            "id": r.id,
            "actor_id": r.actor_id,
            "company_id": r.company_id,
            "action": r.action,
            "entity_type": r.entity_type,
            "entity_id": r.entity_id,
            "created_at": r.created_at,
        }
        for r in rows
    ]


from pydantic import BaseModel, Field

companies_router = APIRouter(
    prefix="/api/companies", tags=["company"], dependencies=[Depends(require_csrf)]
)


class _OwnerCreateCompanyIn(BaseModel):
    name: str = Field(min_length=2, max_length=160)
    industry: str = Field(default="", max_length=80)


@companies_router.post("", response_model=UserOut, status_code=201)
def owner_create_company(
    payload: _OwnerCreateCompanyIn,
    session_pair: tuple[User, AuthSession] = Depends(get_current_session),
    db: Session = Depends(get_db),
) -> UserOut:
    user, session = session_pair
    if user.account_type != "owner":
        raise HTTPException(
            status_code=403, detail="Only company owners can create companies"
        )
    company = Company(
        name=payload.name.strip(),
        slug=unique_company_slug(db, payload.name),
        contact_email=user.email,
        industry=payload.industry.strip(),
        status="active",
        owner_id=user.id,
    )
    db.add(company)
    db.flush()
    session.active_company_id = company.id
    record_audit(
        db,
        actor_id=user.id,
        company_id=company.id,
        action="company.created",
        entity_type="company",
        entity_id=company.id,
    )
    db.commit()
    db.refresh(user)
    return UserOut.model_validate(user_payload(user, active_company=company))
