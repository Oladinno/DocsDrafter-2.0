"""Recruitment & ATS (Applicant Tracking System) routes."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db import get_db
from app.deps import get_current_user, require_csrf, require_recruitment
from app.tenancy import same_company
from app.models import (
    Candidate,
    CandidateApplication,
    Department,
    Document,
    Employee,
    JobPosting,
    Template,
    User,
)
from app.routes.documents import snapshot_version
from app.schemas import (
    ApplicationOut,
    ApplicationStageUpdateIn,
    CandidateCreateIn,
    CandidateOut,
    CandidateUpdateIn,
    DocumentOut,
    GenerateOfferLetterIn,
    JobPostingCreateIn,
    JobPostingOut,
    JobPostingUpdateIn,
)
from app.services.content import empty_doc, fill_placeholders, parse_content, word_count

router = APIRouter(
    prefix="/api/recruitment",
    tags=["recruitment"],
    dependencies=[Depends(require_csrf), Depends(require_recruitment)],
)


# ============================================================================
# Job Postings
# ============================================================================


@router.get("/jobs", response_model=list[JobPostingOut])
def list_jobs(
    status: str | None = Query(None),
    department_id: str | None = Query(None),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[JobPostingOut]:
    query = (
        select(JobPosting, func.count(CandidateApplication.id).label("applicant_count"))
        .outerjoin(CandidateApplication, CandidateApplication.job_posting_id == JobPosting.id)
        .where(JobPosting.company_id == user.company_id)
        .group_by(JobPosting.id)
        .order_by(JobPosting.created_at.desc())
    )
    if status:
        query = query.where(JobPosting.status == status)
    if department_id:
        query = query.where(JobPosting.department_id == department_id)

    results = db.execute(query).all()
    out = []
    for job, count in results:
        dept_name = job.department.name if job.department else None
        out.append(
            JobPostingOut(
                id=job.id,
                title=job.title,
                department_id=job.department_id,
                department_name=dept_name,
                employment_type=job.employment_type,
                location=job.location,
                salary_range=job.salary_range,
                description=job.description,
                requirements=job.requirements,
                status=job.status,
                created_at=job.created_at,
                updated_at=job.updated_at,
                applicant_count=count,
            )
        )
    return out


@router.post("/jobs", response_model=JobPostingOut, status_code=201)
def create_job(
    payload: JobPostingCreateIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> JobPostingOut:
    if payload.department_id:
        same_company(
            db.get(Department, payload.department_id), user.company_id or "", "Department"
        )
    job = JobPosting(
        company_id=user.company_id,
        title=payload.title.strip(),
        department_id=payload.department_id,
        employment_type=payload.employment_type,
        location=payload.location.strip(),
        salary_range=payload.salary_range.strip() if payload.salary_range else None,
        description=payload.description or "",
        requirements=payload.requirements or "",
        status=payload.status,
    )
    db.add(job)
    db.commit()
    db.refresh(job)

    dept_name = job.department.name if job.department else None
    return JobPostingOut(
        id=job.id,
        title=job.title,
        department_id=job.department_id,
        department_name=dept_name,
        employment_type=job.employment_type,
        location=job.location,
        salary_range=job.salary_range,
        description=job.description,
        requirements=job.requirements,
        status=job.status,
        created_at=job.created_at,
        updated_at=job.updated_at,
        applicant_count=0,
    )


@router.patch("/jobs/{job_id}", response_model=JobPostingOut)
def update_job(
    job_id: str,
    payload: JobPostingUpdateIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> JobPostingOut:
    job = db.get(JobPosting, job_id)
    same_company(job, user.company_id or "", "Job posting")

    data = payload.model_dump(exclude_unset=True)
    for field, val in data.items():
        setattr(job, field, val)

    db.commit()
    db.refresh(job)

    count = db.scalar(
        select(func.count(CandidateApplication.id)).where(
            CandidateApplication.job_posting_id == job.id
        )
    ) or 0

    dept_name = job.department.name if job.department else None
    return JobPostingOut(
        id=job.id,
        title=job.title,
        department_id=job.department_id,
        department_name=dept_name,
        employment_type=job.employment_type,
        location=job.location,
        salary_range=job.salary_range,
        description=job.description,
        requirements=job.requirements,
        status=job.status,
        created_at=job.created_at,
        updated_at=job.updated_at,
        applicant_count=count,
    )


# ============================================================================
# Candidates & Applications Pipeline
# ============================================================================


def _to_candidate_out(c: Candidate) -> CandidateOut:
    apps = [
        ApplicationOut(
            id=a.id,
            candidate_id=a.candidate_id,
            job_posting_id=a.job_posting_id,
            job_title=a.job_posting.title if a.job_posting else None,
            stage=a.stage,
            rating=a.rating,
            notes=a.notes or "",
            offer_document_id=a.offer_document_id,
            created_at=a.created_at,
            updated_at=a.updated_at,
        )
        for a in c.applications
    ]
    return CandidateOut(
        id=c.id,
        first_name=c.first_name,
        last_name=c.last_name,
        email=c.email,
        phone=c.phone,
        resume_url=c.resume_url,
        linkedin_url=c.linkedin_url,
        source=c.source,
        notes=c.notes or "",
        created_at=c.created_at,
        applications=apps,
    )


@router.get("/candidates", response_model=list[CandidateOut])
def list_candidates(
    job_id: str | None = Query(None),
    stage: str | None = Query(None),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[CandidateOut]:
    stmt = select(Candidate).where(Candidate.company_id == user.company_id).order_by(
        Candidate.created_at.desc()
    )
    candidates = db.scalars(stmt).all()

    filtered = []
    for c in candidates:
        if job_id and not any(a.job_posting_id == job_id for a in c.applications):
            continue
        if stage and not any(a.stage == stage for a in c.applications):
            continue
        filtered.append(_to_candidate_out(c))
    return filtered


@router.post("/candidates", response_model=CandidateOut, status_code=201)
def create_candidate(
    payload: CandidateCreateIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CandidateOut:
    if payload.job_posting_id:
        same_company(
            db.get(JobPosting, payload.job_posting_id), user.company_id or "", "Job posting"
        )
    c = Candidate(
        company_id=user.company_id,
        first_name=payload.first_name.strip(),
        last_name=payload.last_name.strip(),
        email=payload.email.strip().lower(),
        phone=payload.phone.strip() if payload.phone else None,
        resume_url=payload.resume_url,
        linkedin_url=payload.linkedin_url,
        source=payload.source,
        notes=payload.notes or "",
    )
    db.add(c)
    db.flush()

    if payload.job_posting_id:
        job = db.get(JobPosting, payload.job_posting_id)
        same_company(job, user.company_id or "", "Job posting")
        app = CandidateApplication(
            candidate_id=c.id,
            job_posting_id=job.id,
            stage="applied",
        )
        db.add(app)

    db.commit()
    db.refresh(c)
    return _to_candidate_out(c)


@router.patch("/applications/{application_id}/stage", response_model=ApplicationOut)
def update_application_stage(
    application_id: str,
    payload: ApplicationStageUpdateIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ApplicationOut:
    app = db.get(CandidateApplication, application_id)
    if app is None:
        raise HTTPException(status_code=404, detail="Application not found")
    same_company(app.candidate, user.company_id or "", "Application")

    ALLOWED_STAGES = {"applied", "screening", "interview", "offer", "hired", "rejected", "withdrawn"}
    if payload.stage not in ALLOWED_STAGES:
        raise HTTPException(status_code=422, detail=f"Invalid stage '{payload.stage}'")

    old_stage = app.stage
    app.stage = payload.stage
    if payload.notes is not None:
        app.notes = payload.notes
    if payload.rating is not None:
        app.rating = payload.rating

    if old_stage != payload.stage:
        from app.models import ApplicationStageHistory
        db.add(
            ApplicationStageHistory(
                application_id=app.id,
                from_stage=old_stage,
                to_stage=payload.stage,
                changed_by_id=user.id,
            )
        )

    db.commit()
    db.refresh(app)

    return ApplicationOut(
        id=app.id,
        candidate_id=app.candidate_id,
        job_posting_id=app.job_posting_id,
        job_title=app.job_posting.title if app.job_posting else None,
        stage=app.stage,
        rating=app.rating,
        notes=app.notes or "",
        offer_document_id=app.offer_document_id,
        created_at=app.created_at,
        updated_at=app.updated_at,
    )


# ============================================================================
# DocsDrafter HR Bridge: Offer Letter Generation
# ============================================================================


@router.post("/generate-offer-letter", response_model=DocumentOut)
def generate_offer_letter(
    payload: GenerateOfferLetterIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> DocumentOut:
    """Generate an official offer letter document bound to Candidate record."""
    candidate = db.get(Candidate, payload.candidate_id)
    same_company(candidate, user.company_id or "", "Candidate")

    # Locate template: specific template_id or default offer letter template
    template: Template | None = None
    if payload.template_id:
        template = db.get(Template, payload.template_id)
        if template is None or (
            template.company_id is not None and template.company_id != user.company_id
        ):
            raise HTTPException(status_code=404, detail="Template not found")
    if not template:
        template = db.scalar(
            select(Template).where(
                (Template.slug == "offer-letter") | (Template.name.ilike("%offer letter%"))
            )
        )

    # Prepare values for placeholders
    source_data: dict[str, Any] = {
        "candidate_name": f"{candidate.first_name} {candidate.last_name}",
        "candidate_email": candidate.email,
        "candidate_phone": candidate.phone or "",
        "job_title": payload.job_title,
        "salary": f"{payload.currency} {payload.salary:,}",
        "start_date": payload.start_date,
        "department": payload.department_name or "Operations",
        "manager_name": payload.manager_name or "Hiring Manager",
        **payload.custom_fields,
    }

    if template:
        parsed_structure = parse_content(template.structure)
        content = fill_placeholders(parsed_structure, source_data)
        title = f"Offer Letter - {candidate.first_name} {candidate.last_name}"
    else:
        content = empty_doc()
        title = f"Offer Letter - {candidate.first_name} {candidate.last_name}"

    # Create the document in DocsDrafter engine
    doc = Document(
        owner_id=user.id,
        company_id=user.company_id,
        template_id=template.id if template else None,
        candidate_id=candidate.id,
        category="recruitment",
        document_type="offer_letter",
        title=title,
        content=content.model_dump(exclude_none=True),
        source=source_data,
        word_count=word_count(content),
    )
    db.add(doc)
    db.flush()

    # Link document to the candidate's latest application if exists
    latest_app = db.scalar(
        select(CandidateApplication)
        .where(CandidateApplication.candidate_id == candidate.id)
        .order_by(CandidateApplication.created_at.desc())
    )
    if latest_app:
        latest_app.offer_document_id = doc.id
        latest_app.stage = "offer"

    db.commit()
    db.refresh(doc)
    snapshot_version(db, doc, kind="manual", note="Generated Offer Letter")
    db.commit()

    return DocumentOut(
        id=doc.id,
        title=doc.title,
        status=doc.status,
        template_id=doc.template_id,
        employee_id=doc.employee_id,
        candidate_id=doc.candidate_id,
        category=doc.category,
        document_type=doc.document_type,
        word_count=doc.word_count,
        version_count=1,
        created_at=doc.created_at,
        updated_at=doc.updated_at,
        content=doc.content,
        source=doc.source,
    )


# ============================================================================
# Recruitment Completion: Publish, Notes, Interviews, Offer Status, Hire->Employee
# ============================================================================

import re as _re
import uuid as _uuid
from pydantic import BaseModel as _BaseModel, Field as _Field
from sqlalchemy import or_ as _or_

from app.models import (
    ApplicationNote,
    ApplicationStageHistory,
    Interview,
    InterviewFeedback,
    Notification,
    utcnow,
)
from app.tenancy import record_audit


class _InterviewCreateIn(_BaseModel):
    application_id: str
    title: str = _Field(min_length=1, max_length=160)
    interview_type: str = "technical"
    scheduled_date: str
    start_time: str
    end_time: str
    format: str = "video"
    location_or_link: str = ""
    interviewer_ids: list[str] = _Field(default_factory=list)
    instructions: str = ""


class _InterviewFeedbackIn(_BaseModel):
    comments: str = ""
    strengths: str = ""
    concerns: str = ""
    recommendation: str = "yes"
    rating: int | None = _Field(default=None, ge=1, le=5)


class _NoteIn(_BaseModel):
    content: str = _Field(min_length=1, max_length=4000)


class _OfferStatusIn(_BaseModel):
    offer_status: str = _Field(pattern="^(draft|sent|accepted|declined|withdrawn)$")


class _ConvertEmployeeIn(_BaseModel):
    job_title: str | None = None
    department_id: str | None = None
    employment_type: str = "full_time"
    salary: int | None = None
    currency: str = "USD"


@router.post("/jobs/{job_id}/publish")
def publish_job(
    job_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    job = db.get(JobPosting, job_id)
    same_company(job, user.company_id or "", "Job posting")
    if job.status != "open":
        raise HTTPException(status_code=400, detail="Only open job postings can be published")
    if not job.slug:
        base = _re.sub(r"[^a-z0-9]+", "-", job.title.lower()).strip("-")[:60] or "job"
        job.slug = f"{base}-{job.id[:6]}"
    job.is_published = True
    job.published_at = utcnow()
    record_audit(db, actor_id=user.id, company_id=user.company_id, action="job.published", entity_type="job_posting", entity_id=job.id)
    db.commit()
    company_slug = user.company.slug if user.company else ""
    return {"id": job.id, "is_published": True, "slug": job.slug, "public_url": f"/careers/{company_slug}/jobs/{job.slug}"}


@router.post("/jobs/{job_id}/unpublish")
def unpublish_job(
    job_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    job = db.get(JobPosting, job_id)
    same_company(job, user.company_id or "", "Job posting")
    job.is_published = False
    record_audit(db, actor_id=user.id, company_id=user.company_id, action="job.unpublished", entity_type="job_posting", entity_id=job.id)
    db.commit()
    return {"id": job.id, "is_published": False}


@router.get("/applications")
def list_applications(
    q: str = Query(default=""),
    job_posting_id: str | None = Query(default=None),
    stage: str | None = Query(default=None),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    stmt = (
        select(CandidateApplication)
        .join(Candidate, CandidateApplication.candidate_id == Candidate.id)
        .where(Candidate.company_id == user.company_id)
        .order_by(CandidateApplication.created_at.desc())
    )
    if job_posting_id:
        stmt = stmt.where(CandidateApplication.job_posting_id == job_posting_id)
    if stage:
        stmt = stmt.where(CandidateApplication.stage == stage)
    if q.strip():
        like = f"%{q.strip()}%"
        stmt = stmt.where(
            _or_(
                Candidate.first_name.ilike(like),
                Candidate.last_name.ilike(like),
                Candidate.email.ilike(like),
                CandidateApplication.reference_code.ilike(like),
            )
        )
    apps = db.scalars(stmt).all()
    return [
        {
            "id": a.id,
            "reference_code": a.reference_code,
            "candidate_id": a.candidate_id,
            "candidate_name": f"{a.candidate.first_name} {a.candidate.last_name}".strip(),
            "candidate_email": a.candidate.email,
            "job_posting_id": a.job_posting_id,
            "job_title": a.job_posting.title if a.job_posting else "",
            "stage": a.stage,
            "offer_status": a.offer_status,
            "cv_file_id": a.cv_file_id,
            "converted_employee_id": a.converted_employee_id,
            "created_at": a.created_at,
        }
        for a in apps
    ]


@router.get("/applications/{application_id}")
def get_application_detail(
    application_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    app = db.get(CandidateApplication, application_id)
    if app is None:
        raise HTTPException(status_code=404, detail="Application not found")
    same_company(app.candidate, user.company_id or "", "Application")

    history = db.scalars(
        select(ApplicationStageHistory)
        .where(ApplicationStageHistory.application_id == app.id)
        .order_by(ApplicationStageHistory.created_at.desc())
    ).all()
    notes = db.scalars(
        select(ApplicationNote)
        .where(ApplicationNote.application_id == app.id)
        .order_by(ApplicationNote.created_at.desc())
    ).all()
    interviews = db.scalars(
        select(Interview)
        .where(Interview.application_id == app.id)
        .order_by(Interview.scheduled_date.desc())
    ).all()

    return {
        "id": app.id,
        "reference_code": app.reference_code,
        "stage": app.stage,
        "offer_status": app.offer_status,
        "offer_document_id": app.offer_document_id,
        "cv_file_id": app.cv_file_id,
        "cover_letter": app.cover_letter,
        "rejection_reason": app.rejection_reason,
        "converted_employee_id": app.converted_employee_id,
        "candidate": {
            "id": app.candidate.id,
            "first_name": app.candidate.first_name,
            "last_name": app.candidate.last_name,
            "email": app.candidate.email,
            "phone": app.candidate.phone,
            "location": app.candidate.location,
        },
        "job": {
            "id": app.job_posting.id,
            "title": app.job_posting.title,
        } if app.job_posting else None,
        "history": [
            {"id": h.id, "from_stage": h.from_stage, "to_stage": h.to_stage, "note": h.note, "created_at": h.created_at}
            for h in history
        ],
        "notes": [
            {"id": n.id, "author_id": n.author_id, "content": n.content, "created_at": n.created_at}
            for n in notes
        ],
        "interviews": [
            {
                "id": iv.id,
                "title": iv.title,
                "interview_type": iv.interview_type,
                "scheduled_date": iv.scheduled_date,
                "start_time": iv.start_time,
                "end_time": iv.end_time,
                "format": iv.format,
                "location_or_link": iv.location_or_link,
                "status": iv.status,
            }
            for iv in interviews
        ],
    }


@router.post("/applications/{application_id}/notes", status_code=201)
def add_application_note(
    application_id: str,
    payload: _NoteIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    app = db.get(CandidateApplication, application_id)
    if app is None:
        raise HTTPException(status_code=404, detail="Application not found")
    same_company(app.candidate, user.company_id or "", "Application")
    note = ApplicationNote(application_id=app.id, author_id=user.id, content=payload.content.strip())
    db.add(note)
    db.commit()
    db.refresh(note)
    return {"id": note.id, "author_id": note.author_id, "content": note.content, "created_at": note.created_at}


@router.post("/interviews", status_code=201)
def schedule_interview(
    payload: _InterviewCreateIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    app = db.get(CandidateApplication, payload.application_id)
    if app is None:
        raise HTTPException(status_code=404, detail="Application not found")
    same_company(app.candidate, user.company_id or "", "Application")
    iv = Interview(
        company_id=user.company_id or "",
        application_id=app.id,
        title=payload.title.strip(),
        interview_type=payload.interview_type,
        scheduled_date=payload.scheduled_date,
        start_time=payload.start_time,
        end_time=payload.end_time,
        format=payload.format,
        location_or_link=payload.location_or_link,
        interviewer_ids=payload.interviewer_ids,
        instructions=payload.instructions,
        created_by_id=user.id,
    )
    db.add(iv)
    db.commit()
    db.refresh(iv)
    return {"id": iv.id, "title": iv.title, "scheduled_date": iv.scheduled_date, "status": iv.status}


@router.get("/interviews")
def list_interviews(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    rows = db.scalars(
        select(Interview)
        .where(Interview.company_id == user.company_id)
        .order_by(Interview.scheduled_date.desc())
    ).all()
    return [
        {
            "id": iv.id,
            "application_id": iv.application_id,
            "title": iv.title,
            "interview_type": iv.interview_type,
            "scheduled_date": iv.scheduled_date,
            "start_time": iv.start_time,
            "end_time": iv.end_time,
            "format": iv.format,
            "location_or_link": iv.location_or_link,
            "status": iv.status,
        }
        for iv in rows
    ]


@router.post("/interviews/{interview_id}/feedback", status_code=201)
def submit_interview_feedback(
    interview_id: str,
    payload: _InterviewFeedbackIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    iv = db.get(Interview, interview_id)
    same_company(iv, user.company_id or "", "Interview")
    fb = InterviewFeedback(
        interview_id=iv.id,
        interviewer_id=user.id,
        comments=payload.comments,
        strengths=payload.strengths,
        concerns=payload.concerns,
        recommendation=payload.recommendation,
        rating=payload.rating,
    )
    iv.status = "completed"
    db.add(fb)
    db.commit()
    db.refresh(fb)
    return {"id": fb.id, "interview_id": iv.id, "recommendation": fb.recommendation, "rating": fb.rating}


@router.patch("/applications/{application_id}/offer-status")
def update_offer_status(
    application_id: str,
    payload: _OfferStatusIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    app = db.get(CandidateApplication, application_id)
    if app is None:
        raise HTTPException(status_code=404, detail="Application not found")
    same_company(app.candidate, user.company_id or "", "Application")
    app.offer_status = payload.offer_status
    db.commit()
    return {"id": app.id, "offer_status": app.offer_status}


@router.post("/applications/{application_id}/convert-to-employee", status_code=201)
def convert_to_employee(
    application_id: str,
    payload: _ConvertEmployeeIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    app = db.get(CandidateApplication, application_id)
    if app is None:
        raise HTTPException(status_code=404, detail="Application not found")
    same_company(app.candidate, user.company_id or "", "Application")
    if app.stage != "hired":
        raise HTTPException(status_code=400, detail="Candidate must be in 'hired' stage before conversion")
    if app.converted_employee_id:
        raise HTTPException(status_code=409, detail="This application has already been converted to an employee")

    cand = app.candidate
    existing_emp = db.scalar(
        select(Employee).where(Employee.company_id == cand.company_id, Employee.email == cand.email)
    )
    if existing_emp is not None:
        raise HTTPException(status_code=409, detail="An employee with this email already exists")

    emp = Employee(
        company_id=cand.company_id,
        employee_code=f"EMP-{_uuid.uuid4().hex[:6].upper()}",
        first_name=cand.first_name,
        last_name=cand.last_name,
        email=cand.email,
        phone=cand.phone,
        job_title=payload.job_title or (app.job_posting.title if app.job_posting else "New Hire"),
        department_id=payload.department_id or (app.job_posting.department_id if app.job_posting else None),
        employment_status="onboarding",
        employment_type=payload.employment_type,
        hire_date=utcnow(),
        salary=payload.salary,
        currency=payload.currency,
    )
    db.add(emp)
    db.flush()
    app.converted_employee_id = emp.id

    from app.models import Company, OnboardingChecklist, OnboardingTask
    from app.routes.onboarding import (
        DEFAULT_ONBOARDING_TASKS,
        _assign_company_defaults,
    )

    checklist = OnboardingChecklist(
        company_id=cand.company_id,
        employee_id=emp.id,
        status="in_progress",
    )
    db.add(checklist)
    db.flush()
    for title, desc, role, req_doc in DEFAULT_ONBOARDING_TASKS:
        db.add(
            OnboardingTask(
                checklist_id=checklist.id,
                company_id=cand.company_id,
                title=title,
                description=desc,
                assignee_role=role,
                requires_document=req_doc,
            )
        )

    company_row = db.get(Company, cand.company_id)
    if company_row is not None:
        _assign_company_defaults(db, company_row, emp, user.id, checklist.id)

    record_audit(db, actor_id=user.id, company_id=cand.company_id, action="candidate.converted_to_employee", entity_type="employee", entity_id=emp.id)
    db.commit()
    db.refresh(emp)
    return {"employee_id": emp.id, "employee_code": emp.employee_code, "employment_status": emp.employment_status}


@router.get("/stats")
def recruitment_stats(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    cid = user.company_id or ""
    total_jobs = db.scalar(select(func.count()).select_from(JobPosting).where(JobPosting.company_id == cid)) or 0
    open_jobs = db.scalar(select(func.count()).select_from(JobPosting).where(JobPosting.company_id == cid, JobPosting.status == "open")) or 0
    closed_jobs = db.scalar(select(func.count()).select_from(JobPosting).where(JobPosting.company_id == cid, JobPosting.status == "closed")) or 0

    apps = db.scalars(
        select(CandidateApplication)
        .join(Candidate, CandidateApplication.candidate_id == Candidate.id)
        .where(Candidate.company_id == cid)
    ).all()
    by_stage: dict[str, int] = {}
    for a in apps:
        by_stage[a.stage] = by_stage.get(a.stage, 0) + 1

    return {
        "total_jobs": total_jobs,
        "open_jobs": open_jobs,
        "closed_jobs": closed_jobs,
        "total_applications": len(apps),
        "by_stage": by_stage,
        "hired": by_stage.get("hired", 0),
        "rejected": by_stage.get("rejected", 0),
    }


@router.get("/notifications")
def list_notifications(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    rows = db.scalars(
        select(Notification)
        .where(Notification.company_id == user.company_id, Notification.user_id == user.id)
        .order_by(Notification.created_at.desc())
        .limit(30)
    ).all()
    return [
        {
            "id": n.id,
            "title": n.title,
            "message": n.message,
            "link": n.link,
            "is_read": n.is_read,
            "created_at": n.created_at,
        }
        for n in rows
    ]
