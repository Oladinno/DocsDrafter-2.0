"""Public Career Portal & Job Application endpoints (unauthenticated)."""

from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import (
    ApplicationStageHistory,
    Candidate,
    CandidateApplication,
    Company,
    CompanyBranding,
    JobPosting,
    Notification,
    UploadedFile,
    UploadedFileVersion,
    User,
    utcnow,
)
from app.services.file_validation import validate_upload
from app.services.storage import get_storage

router = APIRouter(prefix="/api/careers", tags=["careers"])


def _active_company_by_slug(db: Session, slug: str) -> Company:
    company = db.scalar(select(Company).where(Company.slug == slug, Company.status == "active"))
    if company is None or not company.recruitment_enabled:
        raise HTTPException(status_code=404, detail="Career portal not found")
    return company


def _is_job_accepting(job: JobPosting) -> bool:
    if not job.is_published or job.status != "open":
        return False
    if job.application_deadline is not None:
        dl = job.application_deadline
        if dl.tzinfo is None:
            from datetime import timezone
            dl = dl.replace(tzinfo=timezone.utc)
        if dl < utcnow():
            return False
    return True


@router.get("")
def list_all_public_jobs(
    q: str = "",
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    """List published, open jobs across all active companies for the landing page."""
    rows = db.execute(
        select(JobPosting, Company)
        .join(Company, JobPosting.company_id == Company.id)
        .where(
            Company.status == "active",
            Company.recruitment_enabled.is_(True),
            JobPosting.is_published.is_(True),
            JobPosting.status == "open",
        )
        .order_by(JobPosting.published_at.desc(), JobPosting.created_at.desc())
        .limit(20)
    ).all()

    out = []
    needle = q.strip().lower()
    for j, c in rows:
        if not _is_job_accepting(j):
            continue
        if needle and needle not in j.title.lower() and needle not in c.name.lower() and needle not in j.location.lower():
            continue
        out.append(
            {
                "id": j.id,
                "slug": j.slug or j.id,
                "title": j.title,
                "company_name": c.name,
                "company_slug": c.slug,
                "employment_type": j.employment_type,
                "location": j.location,
                "salary_range": j.salary_range,
            }
        )
    return out


@router.get("/{company_slug}")
def get_career_portal(
    company_slug: str,
    q: str = "",
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    company = _active_company_by_slug(db, company_slug)
    branding = db.scalar(select(CompanyBranding).where(CompanyBranding.company_id == company.id))
    jobs = db.scalars(
        select(JobPosting)
        .where(
            JobPosting.company_id == company.id,
            JobPosting.is_published.is_(True),
            JobPosting.status == "open",
        )
        .order_by(JobPosting.published_at.desc(), JobPosting.created_at.desc())
    ).all()

    open_jobs = [j for j in jobs if _is_job_accepting(j)]
    if q.strip():
        needle = q.strip().lower()
        open_jobs = [
            j
            for j in open_jobs
            if needle in j.title.lower() or needle in j.location.lower() or needle in j.description.lower()
        ]

    return {
        "company": {
            "name": branding.company_name if branding and branding.company_name else company.name,
            "slug": company.slug,
            "website": branding.website if branding else "",
            "has_logo": bool(branding and branding.logo_storage_key),
        },
        "jobs": [
            {
                "id": j.id,
                "slug": j.slug or j.id,
                "title": j.title,
                "department": j.department.name if j.department else None,
                "employment_type": j.employment_type,
                "location": j.location,
                "salary_range": j.salary_range,
                "application_deadline": j.application_deadline,
                "published_at": j.published_at,
            }
            for j in open_jobs
        ],
    }


@router.get("/{company_slug}/jobs/{job_key}")
def get_public_job_detail(
    company_slug: str,
    job_key: str,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    company = _active_company_by_slug(db, company_slug)
    job = db.scalar(
        select(JobPosting).where(
            JobPosting.company_id == company.id,
            (JobPosting.id == job_key) | (JobPosting.slug == job_key),
        )
    )
    if job is None or not job.is_published:
        raise HTTPException(status_code=404, detail="Job posting not found")

    accepting = _is_job_accepting(job)
    return {
        "id": job.id,
        "slug": job.slug or job.id,
        "company_name": company.name,
        "company_slug": company.slug,
        "title": job.title,
        "department": job.department.name if job.department else None,
        "employment_type": job.employment_type,
        "location": job.location,
        "salary_range": job.salary_range,
        "description": job.description,
        "responsibilities": job.responsibilities,
        "requirements": job.requirements,
        "application_deadline": job.application_deadline,
        "accepting_applications": accepting,
        "status_message": None if accepting else "This vacancy is no longer accepting applications.",
    }


@router.post("/{company_slug}/jobs/{job_key}/apply", status_code=201)
async def submit_public_application(
    company_slug: str,
    job_key: str,
    full_name: str = Form(...),
    email: str = Form(...),
    phone: str = Form(...),
    location: str = Form(default=""),
    cover_letter: str = Form(default=""),
    cv: UploadFile = File(...),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    company = _active_company_by_slug(db, company_slug)
    job = db.scalar(
        select(JobPosting).where(
            JobPosting.company_id == company.id,
            (JobPosting.id == job_key) | (JobPosting.slug == job_key),
        )
    )
    if job is None or not _is_job_accepting(job):
        raise HTTPException(status_code=400, detail="This vacancy is no longer accepting applications")

    norm_email = email.strip().lower()
    if not norm_email or "@" not in norm_email:
        raise HTTPException(status_code=422, detail="A valid email address is required")

    # Find or create candidate per company
    candidate = db.scalar(
        select(Candidate).where(Candidate.company_id == company.id, Candidate.email == norm_email)
    )
    if candidate is not None:
        dup = db.scalar(
            select(CandidateApplication).where(
                CandidateApplication.candidate_id == candidate.id,
                CandidateApplication.job_posting_id == job.id,
            )
        )
        if dup is not None:
            raise HTTPException(
                status_code=409,
                detail=f"You have already applied for {job.title} (Reference: {dup.reference_code or dup.id[:8]}).",
            )
    else:
        parts = full_name.strip().split(None, 1)
        first_name = parts[0] if parts else "Applicant"
        last_name = parts[1] if len(parts) > 1 else ""
        candidate = Candidate(
            company_id=company.id,
            first_name=first_name,
            last_name=last_name,
            email=norm_email,
            phone=phone.strip(),
            location=location.strip(),
            source="career_portal",
        )
        db.add(candidate)
        db.flush()

    # Validate and privately store CV
    cv_bytes = await cv.read()
    safe_name, ext, mime = validate_upload(cv_bytes, cv.filename, cv.content_type)
    if ext not in ("pdf", "doc", "docx"):
        raise HTTPException(status_code=415, detail="CV must be PDF, DOC, or DOCX")
    storage = get_storage()
    stored = storage.upload(cv_bytes, filename=safe_name, content_type=mime)

    uploaded = UploadedFile(
        company_id=company.id,
        candidate_id=candidate.id,
        category_slug="recruitment-cvs",
        title=f"CV - {full_name.strip()}",
        original_filename=safe_name,
        mime_type=mime,
        extension=ext,
        size_bytes=stored.size,
        storage_backend=storage.name,
        storage_key=stored.key,
        storage_url=stored.url,
        access_level="restricted",
        version_counter=1,
    )
    db.add(uploaded)
    db.flush()
    db.add(
        UploadedFileVersion(
            file_id=uploaded.id,
            version_number=1,
            original_filename=safe_name,
            mime_type=mime,
            size_bytes=stored.size,
            storage_backend=storage.name,
            storage_key=stored.key,
            storage_url=stored.url,
            note="Public career portal application",
        )
    )

    ref_code = f"APP-{uuid.uuid4().hex[:8].upper()}"
    app = CandidateApplication(
        candidate_id=candidate.id,
        job_posting_id=job.id,
        stage="applied",
        reference_code=ref_code,
        cover_letter=cover_letter.strip(),
        cv_file_id=uploaded.id,
    )
    db.add(app)
    db.flush()
    db.add(
        ApplicationStageHistory(
            application_id=app.id,
            from_stage="",
            to_stage="applied",
            note="Submitted via public career portal",
        )
    )

    # Notify company recruiters / HR admins (non-blocking)
    try:
        recruiters = db.scalars(
            select(User).where(
                User.company_id == company.id,
                User.is_active.is_(True),
                User.role.in_(("company_admin", "hr_admin", "recruiter")),
            )
        ).all()
        for rec_user in recruiters:
            db.add(
                Notification(
                    company_id=company.id,
                    user_id=rec_user.id,
                    title=f"New application: {job.title}",
                    message=f"{full_name.strip()} ({norm_email}) applied for {job.title}.",
                    link="/recruitment",
                )
            )
    except Exception:
        pass

    db.commit()
    return {
        "reference_code": ref_code,
        "job_title": job.title,
        "company_name": company.name,
        "submitted_at": app.created_at,
        "message": f"Thank you for applying for {job.title}. Your reference code is {ref_code}.",
    }
