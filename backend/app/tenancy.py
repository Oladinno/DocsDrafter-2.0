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
    CompanyMembership,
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


def user_payload(
    user: User, active_company: Company | None = None
) -> dict:
    company = (
        active_company
        if active_company is not None or user.account_type == "owner"
        else user.company
    )
    owned = (
        [company_brief(c) for c in (user.owned_companies or [])]
        if user.account_type == "owner"
        else []
    )
    return {
        "id": user.id,
        "email": user.email,
        "name": user.name,
        "account_type": user.account_type,
        "role": user.role,
        "company_id": company.id if company is not None else user.company_id,
        "company": company_brief(company) if company is not None else None,
        "owned_companies": owned,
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


def resolve_active_company_id(
    db: Session, user: User, session: AuthSession | None = None
) -> str | None:
    if user.account_type == "owner":
        if session is not None and session.active_company_id:
            owned = db.scalar(
                select(Company.id).where(
                    Company.id == session.active_company_id,
                    Company.owner_id == user.id,
                )
            )
            if owned is not None:
                return owned
        # Fallback for callers that resolve the active company into
        # ``user.company_id`` first (see deps._session_from_request): honor an
        # owned company pinned there instead of always using the first owned.
        if user.company_id:
            owned = db.scalar(
                select(Company.id).where(
                    Company.id == user.company_id,
                    Company.owner_id == user.id,
                )
            )
            if owned is not None:
                return owned
        return db.scalar(
            select(Company.id)
            .where(Company.owner_id == user.id)
            .order_by(Company.created_at.asc())
        )

    membership_cid = db.scalar(
        select(CompanyMembership.company_id).where(
            CompanyMembership.user_id == user.id,
            CompanyMembership.is_active.is_(True),
        )
    )
    if membership_cid is not None:
        return membership_cid
    return user.company_id


def load_company(
    db: Session, user: User, session: AuthSession | None = None
) -> Company:
    if not user.is_active:
        raise HTTPException(status_code=403, detail="Account is deactivated")
    company_id = resolve_active_company_id(db, user, session)
    if not company_id:
        raise HTTPException(status_code=403, detail="No company workspace")
    company = db.get(Company, company_id)
    if company is None:
        raise HTTPException(status_code=403, detail="Company not found")
    return company


def enforce_tenant(
    user: User,
    db: Session,
    *,
    roles: frozenset[str],
    service: str | None = None,
    session: AuthSession | None = None,
) -> Company:
    """Require an active company and an enabled service."""
    company = load_company(db, user, session)
    if user.account_type == "owner":
        if company.owner_id != user.id:
            raise HTTPException(status_code=403, detail="You do not own this company")
    else:
        membership = db.scalar(
            select(CompanyMembership).where(
                CompanyMembership.user_id == user.id,
                CompanyMembership.company_id == company.id,
                CompanyMembership.is_active.is_(True),
            )
        )
        effective_role = membership.role if membership is not None else user.role
        if effective_role not in roles:
            raise HTTPException(status_code=403, detail="You do not have access to this action")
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

    db.execute(delete(CompanyMembership).where(CompanyMembership.company_id == cid))

    user_ids = list(db.scalars(select(User.id).where(User.company_id == cid)).all())
    for uid in user_ids:
        u = db.get(User, uid)
        if u is None:
            continue
        has_other_membership = (
            db.scalar(
                select(CompanyMembership.id).where(
                    CompanyMembership.user_id == uid,
                    CompanyMembership.company_id != cid,
                )
            )
            is not None
        )
        if u.account_type == "owner" or has_other_membership:
            u.company_id = None
            db.execute(
                update(AuthSession)
                .where(AuthSession.user_id == uid, AuthSession.active_company_id == cid)
                .values(active_company_id=None)
            )
        else:
            db.execute(delete(AuthSession).where(AuthSession.user_id == uid))
            db.execute(delete(Job).where(Job.owner_id == uid))
            db.execute(
                update(AuditEvent)
                .where(AuditEvent.actor_id == uid)
                .values(actor_id=None)
            )
            db.delete(u)

    db.execute(
        update(AuditEvent).where(AuditEvent.company_id == cid).values(company_id=None)
    )
    db.delete(company)
