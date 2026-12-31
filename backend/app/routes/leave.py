"""Leave types, balances, requests, and manager/HR approvals."""

from __future__ import annotations

from datetime import datetime
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import get_db
from app.deps import get_current_user, require_csrf
from app.models import (
    Employee,
    LeaveBalance,
    LeaveRequest,
    LeaveType,
    Notification,
    User,
    utcnow,
)
from app.tenancy import (
    DIRECTORY_READ_ROLES,
    HR_WRITE_ROLES,
    enforce_tenant,
    record_audit,
    same_company,
)

router = APIRouter(prefix="/api/leave", tags=["leave"])
APPROVER_ROLES = frozenset({"company_admin", "hr_admin", "manager"})


class _LeaveTypeIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    code: str = Field(min_length=1, max_length=30)
    default_days: int = Field(default=15, ge=0, le=365)
    is_paid: bool = True


class _LeaveRequestIn(BaseModel):
    leave_type_id: str
    start_date: datetime
    end_date: datetime
    reason: str = ""


class _RejectIn(BaseModel):
    reason: str = Field(min_length=1, max_length=500)


class _BalanceAdjustIn(BaseModel):
    employee_id: str
    leave_type_id: str
    year: int = Field(default_factory=lambda: utcnow().year)
    entitled_days: int = Field(ge=0, le=365)


def _get_or_create_balance(
    db: Session, company_id: str, employee_id: str, leave_type: LeaveType, year: int
) -> LeaveBalance:
    bal = db.scalar(
        select(LeaveBalance).where(
            LeaveBalance.company_id == company_id,
            LeaveBalance.employee_id == employee_id,
            LeaveBalance.leave_type_id == leave_type.id,
            LeaveBalance.year == year,
        )
    )
    if bal is None:
        bal = LeaveBalance(
            company_id=company_id,
            employee_id=employee_id,
            leave_type_id=leave_type.id,
            year=year,
            entitled_days=leave_type.default_days,
            used_days=0,
            pending_days=0,
        )
        db.add(bal)
        db.flush()
    return bal


@router.get("/types")
def list_leave_types(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    company = enforce_tenant(user, db, roles=DIRECTORY_READ_ROLES)
    rows = db.scalars(
        select(LeaveType).where(LeaveType.company_id == company.id).order_by(LeaveType.name)
    ).all()
    return [
        {
            "id": lt.id,
            "name": lt.name,
            "code": lt.code,
            "default_days": lt.default_days,
            "is_paid": lt.is_paid,
            "is_active": lt.is_active,
        }
        for lt in rows
    ]


@router.post("/types", status_code=201, dependencies=[Depends(require_csrf)])
def create_leave_type(
    payload: _LeaveTypeIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    company = enforce_tenant(user, db, roles=HR_WRITE_ROLES)
    lt = LeaveType(
        company_id=company.id,
        name=payload.name.strip(),
        code=payload.code.strip().upper(),
        default_days=payload.default_days,
        is_paid=payload.is_paid,
    )
    db.add(lt)
    db.commit()
    db.refresh(lt)
    return {
        "id": lt.id,
        "name": lt.name,
        "code": lt.code,
        "default_days": lt.default_days,
        "is_paid": lt.is_paid,
        "is_active": lt.is_active,
    }


@router.get("/balances")
def list_balances(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    company = enforce_tenant(user, db, roles=DIRECTORY_READ_ROLES)
    stmt = select(LeaveBalance).where(LeaveBalance.company_id == company.id)
    if user.role not in HR_WRITE_ROLES:
        emp = db.scalar(
            select(Employee).where(Employee.company_id == company.id, Employee.user_id == user.id)
        )
        if emp is None:
            return []
        stmt = stmt.where(LeaveBalance.employee_id == emp.id)
    rows = db.scalars(stmt).all()
    return [
        {
            "id": b.id,
            "employee_id": b.employee_id,
            "leave_type_id": b.leave_type_id,
            "year": b.year,
            "entitled_days": b.entitled_days,
            "used_days": b.used_days,
            "pending_days": b.pending_days,
            "available_days": max(0, b.entitled_days - b.used_days - b.pending_days),
        }
        for b in rows
    ]


@router.post("/balances/adjust", dependencies=[Depends(require_csrf)])
def adjust_balance(
    payload: _BalanceAdjustIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    company = enforce_tenant(user, db, roles=HR_WRITE_ROLES)
    emp = db.get(Employee, payload.employee_id)
    same_company(emp, company.id, "Employee")
    lt = db.get(LeaveType, payload.leave_type_id)
    same_company(lt, company.id, "LeaveType")

    bal = _get_or_create_balance(db, company.id, emp.id, lt, payload.year)
    bal.entitled_days = payload.entitled_days
    record_audit(
        db,
        actor_id=user.id,
        company_id=company.id,
        action="leave.balance_adjusted",
        entity_type="leave_balance",
        entity_id=bal.id,
    )
    db.commit()
    return {
        "id": bal.id,
        "entitled_days": bal.entitled_days,
        "used_days": bal.used_days,
        "pending_days": bal.pending_days,
    }


@router.get("/requests")
def list_requests(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    company = enforce_tenant(user, db, roles=DIRECTORY_READ_ROLES)
    stmt = select(LeaveRequest).where(LeaveRequest.company_id == company.id)
    if user.role not in APPROVER_ROLES:
        emp = db.scalar(
            select(Employee).where(Employee.company_id == company.id, Employee.user_id == user.id)
        )
        if emp is None:
            return []
        stmt = stmt.where(LeaveRequest.employee_id == emp.id)
    rows = db.scalars(stmt.order_by(LeaveRequest.created_at.desc())).all()
    return [
        {
            "id": r.id,
            "employee_id": r.employee_id,
            "leave_type_id": r.leave_type_id,
            "start_date": r.start_date,
            "end_date": r.end_date,
            "days_requested": r.days_requested,
            "reason": r.reason,
            "status": r.status,
            "rejection_reason": r.rejection_reason,
            "created_at": r.created_at,
        }
        for r in rows
    ]


@router.post("/requests", status_code=201, dependencies=[Depends(require_csrf)])
def submit_request(
    payload: _LeaveRequestIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    company = enforce_tenant(user, db, roles=DIRECTORY_READ_ROLES)
    emp = db.scalar(
        select(Employee).where(Employee.company_id == company.id, Employee.user_id == user.id)
    )
    if emp is None:
        raise HTTPException(status_code=400, detail="Your user account is not linked to an employee record")
    lt = db.get(LeaveType, payload.leave_type_id)
    same_company(lt, company.id, "LeaveType")
    if not lt.is_active:
        raise HTTPException(status_code=400, detail="This leave type is inactive")
    if payload.end_date < payload.start_date:
        raise HTTPException(status_code=422, detail="End date must be on or after start date")

    # Overlap: no two pending/approved requests may cover the same days.
    overlap = db.scalar(
        select(LeaveRequest.id).where(
            LeaveRequest.company_id == company.id,
            LeaveRequest.employee_id == emp.id,
            LeaveRequest.status.in_(("pending", "approved")),
            LeaveRequest.start_date <= payload.end_date,
            LeaveRequest.end_date >= payload.start_date,
        )
    )
    if overlap is not None:
        raise HTTPException(
            status_code=409, detail="You already have a leave request overlapping these dates"
        )

    days = (payload.end_date.date() - payload.start_date.date()).days + 1
    bal = _get_or_create_balance(db, company.id, emp.id, lt, payload.start_date.year)
    available = bal.entitled_days - bal.used_days - bal.pending_days
    if days > available:
        raise HTTPException(status_code=400, detail=f"Insufficient leave balance ({available} days available)")

    req = LeaveRequest(
        company_id=company.id,
        employee_id=emp.id,
        leave_type_id=lt.id,
        start_date=payload.start_date,
        end_date=payload.end_date,
        days_requested=days,
        reason=payload.reason,
        status="pending",
    )
    bal.pending_days += days
    db.add(req)
    db.flush()
    # Notify approvers (HR + managers in this company, plus the direct
    # manager) that a request is awaiting review.
    notify_ids: set[str] = set()
    approvers = db.scalars(
        select(User).where(
            User.company_id == company.id,
            User.is_active.is_(True),
            User.role.in_(tuple(APPROVER_ROLES)),
        )
    ).all()
    notify_ids.update(a.id for a in approvers)
    if emp.manager_id:
        manager_emp = db.get(Employee, emp.manager_id)
        if manager_emp is not None and manager_emp.user_id:
            notify_ids.add(manager_emp.user_id)
    notify_ids.discard(user.id)
    for uid in notify_ids:
        db.add(
            Notification(
                company_id=company.id,
                user_id=uid,
                title="Leave request awaiting review",
                message=f"{emp.first_name} {emp.last_name} requested {days} day(s) of {lt.name}.",
                link="/leave",
            )
        )
    record_audit(
        db,
        actor_id=user.id,
        company_id=company.id,
        action="leave.requested",
        entity_type="leave_request",
        entity_id=req.id,
    )
    db.commit()
    db.refresh(req)
    return {
        "id": req.id,
        "status": req.status,
        "days_requested": req.days_requested,
    }


def _assert_can_review(db: Session, company_id: str, user: User, req: LeaveRequest) -> None:
    """HR approves anyone; managers only their direct reports."""
    if user.role != "manager":
        return
    mgr_emp = db.scalar(
        select(Employee).where(
            Employee.company_id == company_id, Employee.user_id == user.id
        )
    )
    requester = db.get(Employee, req.employee_id)
    if (
        mgr_emp is None
        or requester is None
        or requester.manager_id != mgr_emp.id
    ):
        raise HTTPException(
            status_code=403,
            detail="Managers can only review leave for their direct reports",
        )


@router.post("/requests/{request_id}/approve", dependencies=[Depends(require_csrf)])
def approve_request(
    request_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    company = enforce_tenant(user, db, roles=APPROVER_ROLES)
    req = db.get(LeaveRequest, request_id)
    same_company(req, company.id, "LeaveRequest")
    _assert_can_review(db, company.id, user, req)
    if req.status != "pending":
        raise HTTPException(status_code=400, detail="Only pending requests can be approved")

    lt = db.get(LeaveType, req.leave_type_id)
    bal = _get_or_create_balance(db, company.id, req.employee_id, lt, req.start_date.year)
    bal.pending_days = max(0, bal.pending_days - req.days_requested)
    bal.used_days += req.days_requested

    req.status = "approved"
    req.reviewed_by_id = user.id
    req.reviewed_at = utcnow()

    emp = db.get(Employee, req.employee_id)
    if emp and emp.user_id:
        db.add(
            Notification(
                company_id=company.id,
                user_id=emp.user_id,
                title="Leave Request Approved",
                message=f"Your {req.days_requested}-day leave request has been approved.",
                link="/leave",
            )
        )
    record_audit(
        db,
        actor_id=user.id,
        company_id=company.id,
        action="leave.approved",
        entity_type="leave_request",
        entity_id=req.id,
    )
    db.commit()
    return {"id": req.id, "status": req.status}


@router.post("/requests/{request_id}/reject", dependencies=[Depends(require_csrf)])
def reject_request(
    request_id: str,
    payload: _RejectIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    company = enforce_tenant(user, db, roles=APPROVER_ROLES)
    req = db.get(LeaveRequest, request_id)
    same_company(req, company.id, "LeaveRequest")
    _assert_can_review(db, company.id, user, req)
    if req.status != "pending":
        raise HTTPException(status_code=400, detail="Only pending requests can be rejected")

    lt = db.get(LeaveType, req.leave_type_id)
    bal = _get_or_create_balance(db, company.id, req.employee_id, lt, req.start_date.year)
    bal.pending_days = max(0, bal.pending_days - req.days_requested)

    req.status = "rejected"
    req.rejection_reason = payload.reason
    req.reviewed_by_id = user.id
    req.reviewed_at = utcnow()

    emp = db.get(Employee, req.employee_id)
    if emp and emp.user_id:
        db.add(
            Notification(
                company_id=company.id,
                user_id=emp.user_id,
                title="Leave Request Rejected",
                message=f"Your leave request was rejected: {payload.reason}",
                link="/leave",
            )
        )
    record_audit(
        db,
        actor_id=user.id,
        company_id=company.id,
        action="leave.rejected",
        entity_type="leave_request",
        entity_id=req.id,
    )
    db.commit()
    return {"id": req.id, "status": req.status}


@router.post("/requests/{request_id}/cancel", dependencies=[Depends(require_csrf)])
def cancel_request(
    request_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    company = enforce_tenant(user, db, roles=DIRECTORY_READ_ROLES)
    req = db.get(LeaveRequest, request_id)
    same_company(req, company.id, "LeaveRequest")
    if user.role not in APPROVER_ROLES:
        emp = db.scalar(
            select(Employee).where(Employee.company_id == company.id, Employee.user_id == user.id)
        )
        if emp is None or req.employee_id != emp.id:
            raise HTTPException(
                status_code=403, detail="You can only cancel your own leave requests"
            )
    elif user.role == "manager":
        _assert_can_review(db, company.id, user, req)
    if req.status != "pending":
        raise HTTPException(status_code=400, detail="Only pending requests can be cancelled")

    lt = db.get(LeaveType, req.leave_type_id)
    bal = _get_or_create_balance(db, company.id, req.employee_id, lt, req.start_date.year)
    bal.pending_days = max(0, bal.pending_days - req.days_requested)
    req.status = "cancelled"
    record_audit(
        db,
        actor_id=user.id,
        company_id=company.id,
        action="leave.cancelled",
        entity_type="leave_request",
        entity_id=req.id,
    )
    db.commit()
    return {"id": req.id, "status": req.status}
