"""Employee Self-Service (ESS) dashboard and permitted profile updates."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import get_db
from app.deps import get_current_user, require_csrf
from app.models import (
    Employee,
    LeaveBalance,
    LeaveRequest,
    Notification,
    OnboardingChecklist,
    User,
)
from app.tenancy import DIRECTORY_READ_ROLES, enforce_tenant, record_audit

router = APIRouter(prefix="/api/ess", tags=["ess"])


class _EssProfileUpdateIn(BaseModel):
    phone: str | None = None


@router.get("/dashboard")
def ess_dashboard(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    company = enforce_tenant(user, db, roles=DIRECTORY_READ_ROLES)
    emp = db.scalar(
        select(Employee).where(Employee.company_id == company.id, Employee.user_id == user.id)
    )
    if emp is None:
        return {
            "employee": None,
            "onboarding": None,
            "leave_balances": [],
            "leave_requests": [],
            "notifications": [],
        }

    checklist = db.scalar(
        select(OnboardingChecklist).where(
            OnboardingChecklist.company_id == company.id,
            OnboardingChecklist.employee_id == emp.id,
        )
    )
    if checklist is not None:
        from app.routes.onboarding import upgrade_checklist

        if upgrade_checklist(db, checklist):
            db.commit()
            db.expire_all()
            checklist = db.scalar(
                select(OnboardingChecklist).where(
                    OnboardingChecklist.company_id == company.id,
                    OnboardingChecklist.employee_id == emp.id,
                )
            )
    balances = db.scalars(
        select(LeaveBalance).where(
            LeaveBalance.company_id == company.id,
            LeaveBalance.employee_id == emp.id,
        )
    ).all()
    requests = db.scalars(
        select(LeaveRequest)
        .where(LeaveRequest.company_id == company.id, LeaveRequest.employee_id == emp.id)
        .order_by(LeaveRequest.created_at.desc())
        .limit(20)
    ).all()
    notifications = db.scalars(
        select(Notification)
        .where(Notification.company_id == company.id, Notification.user_id == user.id)
        .order_by(Notification.created_at.desc())
        .limit(20)
    ).all()

    return {
        "employee": {
            "id": emp.id,
            "employee_code": emp.employee_code,
            "first_name": emp.first_name,
            "last_name": emp.last_name,
            "email": emp.email,
            "phone": emp.phone,
            "job_title": emp.job_title,
            "employment_status": emp.employment_status,
            "employment_type": emp.employment_type,
        },
        "onboarding": _ess_onboarding(checklist) if checklist else None,
        "leave_balances": [
            {
                "id": b.id,
                "leave_type_id": b.leave_type_id,
                "year": b.year,
                "entitled_days": b.entitled_days,
                "used_days": b.used_days,
                "pending_days": b.pending_days,
                "available_days": max(0, b.entitled_days - b.used_days - b.pending_days),
            }
            for b in balances
        ],
        "leave_requests": [
            {
                "id": r.id,
                "days_requested": r.days_requested,
                "status": r.status,
                "reason": r.reason,
            }
            for r in requests
        ],
        "notifications": [
            {
                "id": n.id,
                "title": n.title,
                "message": n.message,
                "is_read": n.is_read,
            }
            for n in notifications
        ],
    }


def _ess_onboarding(checklist: OnboardingChecklist) -> dict[str, Any]:
    from app.routes.onboarding import checklist_to_dict

    data = checklist_to_dict(checklist)
    return {
        "id": data["id"],
        "status": data["status"],
        "completion_percentage": data["completion_percentage"],
        "total_tasks": data["total_tasks"],
        "completed_tasks": data["completed_tasks"],
        "tasks": data["tasks"],
    }


@router.patch("/profile", dependencies=[Depends(require_csrf)])
def update_ess_profile(
    payload: _EssProfileUpdateIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    company = enforce_tenant(user, db, roles=DIRECTORY_READ_ROLES)
    emp = db.scalar(
        select(Employee).where(Employee.company_id == company.id, Employee.user_id == user.id)
    )
    if emp is None:
        raise HTTPException(status_code=404, detail="Employee profile not found")

    if payload.phone is not None:
        emp.phone = payload.phone.strip()

    record_audit(
        db,
        actor_id=user.id,
        company_id=company.id,
        action="employee.ess_profile_updated",
        entity_type="employee",
        entity_id=emp.id,
    )
    db.commit()
    return {"id": emp.id, "phone": emp.phone}
