"""Cross-module HR reporting, analytics, and CSV exports."""

from __future__ import annotations

import csv
import io
from typing import Any

from fastapi import APIRouter, Depends, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import get_db
from app.deps import get_current_user
from app.models import (
    Candidate,
    CandidateApplication,
    Employee,
    JobPosting,
    LeaveRequest,
    OnboardingChecklist,
    UploadedFile,
    User,
)
from app.tenancy import COMPANY_ADMIN_ROLES, HR_WRITE_ROLES, enforce_tenant, record_audit

router = APIRouter(prefix="/api/reports", tags=["reports"])


@router.get("/overview")
def reports_overview(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    company = enforce_tenant(user, db, roles=COMPANY_ADMIN_ROLES)
    cid = company.id

    employees = db.scalars(select(Employee).where(Employee.company_id == cid)).all()
    by_status: dict[str, int] = {}
    for e in employees:
        by_status[e.employment_status] = by_status.get(e.employment_status, 0) + 1

    jobs = db.scalars(select(JobPosting).where(JobPosting.company_id == cid)).all()
    apps = db.scalars(
        select(CandidateApplication)
        .join(Candidate, CandidateApplication.candidate_id == Candidate.id)
        .where(Candidate.company_id == cid)
    ).all()

    leave_reqs = db.scalars(select(LeaveRequest).where(LeaveRequest.company_id == cid)).all()
    leave_by_status: dict[str, int] = {}
    for lr in leave_reqs:
        leave_by_status[lr.status] = leave_by_status.get(lr.status, 0) + 1

    checklists = db.scalars(
        select(OnboardingChecklist).where(OnboardingChecklist.company_id == cid)
    ).all()
    ob_by_status: dict[str, int] = {}
    for c in checklists:
        ob_by_status[c.status] = ob_by_status.get(c.status, 0) + 1

    files = db.scalars(
        select(UploadedFile).where(
            UploadedFile.company_id == cid, UploadedFile.deleted_at.is_(None)
        )
    ).all()

    return {
        "workforce": {
            "total_employees": len(employees),
            "by_status": by_status,
        },
        "recruitment": {
            "total_jobs": len(jobs),
            "total_applications": len(apps),
        },
        "leave": {
            "total_requests": len(leave_reqs),
            "by_status": leave_by_status,
        },
        "onboarding": {
            "total_checklists": len(checklists),
            "by_status": ob_by_status,
        },
        "documents": {
            "total_active_files": len(files),
        },
    }


@router.get("/employees/export")
def export_employees_csv(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    company = enforce_tenant(user, db, roles=COMPANY_ADMIN_ROLES)
    employees = db.scalars(
        select(Employee).where(Employee.company_id == company.id).order_by(Employee.employee_code)
    ).all()

    buf = io.StringIO()
    writer = csv.writer(buf)
    include_salary = user.role in HR_WRITE_ROLES
    headers = ["employee_code", "first_name", "last_name", "email", "job_title", "employment_status"]
    if include_salary:
        headers.extend(["salary", "currency"])
    writer.writerow(headers)

    for e in employees:
        row = [
            e.employee_code,
            e.first_name,
            e.last_name,
            e.email,
            e.job_title,
            e.employment_status,
        ]
        if include_salary:
            row.extend([e.salary if e.salary is not None else "", e.currency])
        writer.writerow(row)

    record_audit(
        db,
        actor_id=user.id,
        company_id=company.id,
        action="reports.employees_exported",
        entity_type="company",
        entity_id=company.id,
    )
    db.commit()

    return Response(
        content=buf.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="employees_report.csv"'},
    )
