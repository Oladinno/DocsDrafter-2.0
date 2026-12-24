"""Tenant helpers: role gates, company scoping, and audit rows."""

from __future__ import annotations

import re

from fastapi import HTTPException
from sqlalchemy import delete, select, update
from sqlalchemy.orm import Session

from app.models import (
    AuditEvent,
    AuthSession,
    Candidate,
    CandidateApplication,
    Company,
    Department,
    Document,
    DocumentVersion,
    Employee,
    Export,
    Job,
    JobPosting,
    Template,
    User,
    utcnow,
)

DIRECTORY_READ_ROLES = frozenset(
    {"company_admin", "hr_admin", "manager", "employee"}
)
HR_WRITE_ROLES = frozenset({"company_admin", "hr_admin"})
RECRUITMENT_ROLES = frozenset({"company_admin", "hr_admin", "recruiter"})
DOCUMENT_ROLES = frozenset({"company_admin", "hr_admin"})
COMPANY_ADMIN_ROLES = frozenset({"company_admin", "hr_admin"})
ASSIGNABLE_ROLES = frozenset(
    {"company_admin", "hr_admin", "recruiter", "manager", "employee"}
)

_SERVICE_ATTR = {
    "employees": "employees_enabled",
    "recruitment": "recruitment_enabled",
    "documents": "documents_enabled",
}


def company_brief(company: Company) -> dict:
    return {
        "id": company.id,
        "name": company.name,
        "status": company.status,
        "employees_enabled": company.employees_enabled,
        "recruitment_enabled": company.recruitment_enabled,
        "documents_enabled": company.documents_enabled,
    }


def user_payload(user: User) -> dict:
    company = user.company
    return {
        "id": user.id,
        "email": user.email,
        "name": user.name,
        "role": user.role,
        "company_id": user.company_id,
        "company": company_brief(company) if company is not None else None,
        "is_active": user.is_active,
        "created_at": user.created_at,
    }


def slugify(name: str) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", name.strip().lower()).strip("-")
    return (base or "company")[:48]


def unique_company_slug(db: Session, name: str) -> str:
    base = slugify(name)
    slug = base
    suffix = 2
    while db.scalar(select(Company.id).where(Company.slug == slug)) is not None:
        slug = f"{base}-{suffix}"
        suffix += 1
    return slug


def record_audit(
    db: Session,
    *,
    actor_id: str | None,
    company_id: str | None,
    action: str,
    entity_type: str,
    entity_id: str | None,
) -> None:
    db.add(
        AuditEvent(
            actor_id=actor_id,
            company_id=company_id,
            action=action,
            entity_type=entity_type,
            entity_id=entity_id,
            created_at=utcnow(),
        )
    )


def load_company(db: Session, user: User) -> Company:
    if not user.is_active:
        raise HTTPException(status_code=403, detail="Account is deactivated")
    if not user.company_id:
        raise HTTPException(status_code=403, detail="No company workspace")
    company = db.get(Company, user.company_id)
    if company is None:
        raise HTTPException(status_code=403, detail="Company not found")
    return company


def enforce_tenant(
    user: User,
    db: Session,
    *,
    roles: frozenset[str],
    service: str | None = None,
) -> Company:
    """Require an active company and an enabled service."""
    if user.role not in roles:
        raise HTTPException(status_code=403, detail="You do not have access to this action")
    company = load_company(db, user)
    if company.status != "active":
        raise HTTPException(
            status_code=403, detail=f"Company is {company.status}"
        )
    if service is not None and not getattr(company, _SERVICE_ATTR[service]):
        raise HTTPException(status_code=403, detail="This HR service is disabled")
    return company


def same_company(row: object, company_id: str, label: str = "Record") -> None:
    if row is None or getattr(row, "company_id", None) != company_id:
        raise HTTPException(status_code=404, detail=f"{label} not found")


def delete_company(db: Session, company: Company) -> None:
    """Remove a company and the rows that belong to it."""
    cid = company.id
    doc_ids = list(db.scalars(select(Document.id).where(Document.company_id == cid)).all())
    if doc_ids:
        db.execute(
            update(CandidateApplication)
            .where(CandidateApplication.offer_document_id.in_(doc_ids))
            .values(offer_document_id=None)
        )
        db.execute(delete(Export).where(Export.document_id.in_(doc_ids)))
        db.execute(delete(DocumentVersion).where(DocumentVersion.document_id.in_(doc_ids)))
        db.execute(delete(Document).where(Document.id.in_(doc_ids)))

    job_ids = list(db.scalars(select(JobPosting.id).where(JobPosting.company_id == cid)).all())
    candidate_ids = list(
        db.scalars(select(Candidate.id).where(Candidate.company_id == cid)).all()
    )
    if job_ids or candidate_ids:
        filters = []
        if job_ids:
            filters.append(CandidateApplication.job_posting_id.in_(job_ids))
        if candidate_ids:
            filters.append(CandidateApplication.candidate_id.in_(candidate_ids))
        clause = filters[0] if len(filters) == 1 else filters[0] | filters[1]
        db.execute(delete(CandidateApplication).where(clause))

    db.execute(delete(Candidate).where(Candidate.company_id == cid))
    db.execute(delete(JobPosting).where(JobPosting.company_id == cid))
    db.execute(
        update(Employee).where(Employee.company_id == cid).values(manager_id=None)
    )
    db.execute(
        update(Department).where(Department.company_id == cid).values(manager_id=None)
    )
    db.execute(delete(Employee).where(Employee.company_id == cid))
    db.execute(delete(Department).where(Department.company_id == cid))
    db.execute(delete(Template).where(Template.company_id == cid))

    user_ids = list(db.scalars(select(User.id).where(User.company_id == cid)).all())
    if user_ids:
        db.execute(delete(AuthSession).where(AuthSession.user_id.in_(user_ids)))
        db.execute(delete(Job).where(Job.owner_id.in_(user_ids)))
        db.execute(
            update(AuditEvent)
            .where(AuditEvent.actor_id.in_(user_ids))
            .values(actor_id=None)
        )
        db.execute(delete(User).where(User.id.in_(user_ids)))

    db.execute(
        update(AuditEvent).where(AuditEvent.company_id == cid).values(company_id=None)
    )
    db.delete(company)
