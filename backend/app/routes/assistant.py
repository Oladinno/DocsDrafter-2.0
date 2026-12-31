"""Permission-aware HR AI assistant.

The assistant answers questions from workspace data only after applying the
same tenant, role, and service-enablement rules as the underlying HR routes.
It never calls an external model with company data; responses are assembled
deterministically from authorized records.
"""

from __future__ import annotations

import re
from typing import Any

from fastapi import APIRouter, Depends
from pydantic import Field
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.db import get_db
from app.deps import get_current_session, require_csrf
from app.models import (
    Company,
    CompanyMembership,
    Department,
    Employee,
    LeaveRequest,
    LeaveType,
    OnboardingChecklist,
    OnboardingTask,
    User,
)
from app.schemas import APIModel
from app.tenancy import (
    DIRECTORY_READ_ROLES,
    DOCUMENT_ROLES,
    HR_WRITE_ROLES,
    RECRUITMENT_ROLES,
    enforce_tenant,
)

router = APIRouter(
    prefix="/api/assistant",
    tags=["assistant"],
    dependencies=[Depends(require_csrf)],
)

APPROVER_ROLES = frozenset({"company_admin", "hr_admin", "manager"})
ALL_WORKSPACE_ROLES = DIRECTORY_READ_ROLES | RECRUITMENT_ROLES

_STOPWORDS = {
    "a",
    "an",
    "and",
    "are",
    "as",
    "at",
    "be",
    "by",
    "can",
    "company",
    "company's",
    "do",
    "does",
    "employee",
    "employees",
    "for",
    "from",
    "how",
    "i",
    "in",
    "is",
    "it",
    "me",
    "my",
    "of",
    "on",
    "our",
    "please",
    "show",
    "status",
    "team",
    "the",
    "their",
    "there",
    "to",
    "what",
    "which",
    "who",
    "whose",
    "with",
}


class AssistantAskIn(APIModel):
    question: str = Field(min_length=1, max_length=500)


class AssistantItem(APIModel):
    label: str
    detail: str | None = None
    href: str | None = None


class AssistantLink(APIModel):
    label: str
    href: str


class AssistantAnswerOut(APIModel):
    answer: str
    items: list[AssistantItem] = Field(default_factory=list)
    links: list[AssistantLink] = Field(default_factory=list)
    intent: str = "general"


def _effective_role(db: Session, user: User, company: Company) -> str:
    # Owners have full workspace access in enforce_tenant, matching company_admin.
    if user.account_type == "owner":
        return "company_admin"
    membership = db.scalar(
        select(CompanyMembership).where(
            CompanyMembership.user_id == user.id,
            CompanyMembership.company_id == company.id,
            CompanyMembership.is_active.is_(True),
        )
    )
    return membership.role if membership is not None else user.role


def _normalize(question: str) -> str:
    return re.sub(r"\s+", " ", question.lower()).strip()


def _tokens(question: str) -> list[str]:
    return re.findall(r"[a-z0-9@._-]+", _normalize(question))


def _find_department(question: str, departments: list[Department]) -> Department | None:
    q = _normalize(question)
    compact_q = re.sub(r"[^a-z0-9]+", "", q)
    tokens = set(_tokens(question))
    best: tuple[int, Department] | None = None
    for dept in departments:
        name = dept.name.strip().lower()
        if not name:
            continue
        score = 0
        if name in q or re.sub(r"[^a-z0-9]+", "", name) in compact_q:
            score = 3
        elif dept.code and dept.code.lower() in tokens and len(dept.code) >= 2:
            score = 2
        else:
            name_tokens = {
                token
                for token in re.findall(r"[a-z0-9]+", name)
                if len(token) >= 3 and token not in _STOPWORDS
            }
            overlap = len(name_tokens & tokens)
            if overlap:
                score = overlap
        if score and (best is None or score > best[0]):
            best = (score, dept)
    return best[1] if best else None


def _employee_matches(question: str, employees: list[Employee]) -> list[Employee]:
    q = _normalize(question)
    padded = f" {re.sub(r'[^a-z0-9@._-]+', ' ', q)} "
    tokens = set(_tokens(question))
    matches: list[tuple[int, Employee]] = []
    for emp in employees:
        first = (emp.first_name or "").strip().lower()
        last = (emp.last_name or "").strip().lower()
        full = f"{first} {last}".strip()
        email = (emp.email or "").strip().lower()
        code = (emp.employee_code or "").strip().lower()
        score = 0
        if email and email in q:
            score = 5
        elif code and code in tokens:
            score = 5
        elif full and len(full) >= 3 and f" {full} " in padded:
            score = 4
        else:
            for part in (first, last):
                if len(part) >= 3 and part in tokens and part not in _STOPWORDS:
                    score = max(score, 2)
        if score:
            matches.append((score, emp))
    if not matches:
        return []
    top = max(score for score, _ in matches)
    return [emp for score, emp in matches if score == top]


def _full_name(emp: Employee) -> str:
    return f"{emp.first_name} {emp.last_name}".strip() or emp.email


def _employee_name(emp: Employee) -> str:
    return _full_name(emp)


def _can_see_employee_directory(role: str, company: Company) -> bool:
    return role in DIRECTORY_READ_ROLES and company.employees_enabled


def _answer_employee_count(
    question: str,
    user: User,
    role: str,
    company: Company,
    db: Session,
) -> AssistantAnswerOut:
    if role not in DIRECTORY_READ_ROLES or not company.employees_enabled:
        return AssistantAnswerOut(
            intent="employee_count",
            answer=(
                "You do not have permission to view employee headcounts, or the "
                "Employees module is disabled for this workspace."
            ),
        )
    departments = list(
        db.scalars(
            select(Department)
            .where(Department.company_id == company.id)
            .order_by(Department.name.asc())
        ).all()
    )
    department = _find_department(question, departments)
    if department is not None:
        rows = list(
            db.scalars(
                select(Employee).where(
                    Employee.company_id == company.id,
                    Employee.department_id == department.id,
                )
            ).all()
        )
        active = sum(1 for emp in rows if emp.employment_status == "active")
        noun = "employee" if len(rows) == 1 else "employees"
        detail = f"{active} active" if rows else "No employees assigned yet"
        return AssistantAnswerOut(
            intent="employee_count",
            answer=(
                f"There {'is' if len(rows) == 1 else 'are'} {len(rows)} {noun} "
                f"in the {department.name} department ({detail})."
            ),
            items=[
                AssistantItem(
                    label=_full_name(emp),
                    detail=" · ".join(
                        part
                        for part in (
                            emp.job_title,
                            emp.employment_status.replace("_", " "),
                        )
                        if part
                    ),
                    href="/employees",
                )
                for emp in rows[:10]
            ],
            links=[AssistantLink(label="Open employee directory", href="/employees")],
        )

    rows = list(
        db.scalars(select(Employee).where(Employee.company_id == company.id)).all()
    )
    active = sum(1 for emp in rows if emp.employment_status == "active")
    if not rows:
        answer = "There are no employee records in this workspace yet."
    else:
        answer = (
            f"This workspace has {len(rows)} "
            f"{'employee' if len(rows) == 1 else 'employees'} "
            f"({active} active). I couldn't match a specific department in your "
            "question."
        )
        if departments:
            names = ", ".join(dept.name for dept in departments[:8])
            if len(departments) > 8:
                names += ", …"
            answer += f" Available departments: {names}."
    return AssistantAnswerOut(
        intent="employee_count",
        answer=answer,
        links=[AssistantLink(label="Open employee directory", href="/employees")],
    )


def _answer_onboarding(
    question: str,
    user: User,
    role: str,
    company: Company,
    db: Session,
) -> AssistantAnswerOut:
    if role not in DIRECTORY_READ_ROLES:
        return AssistantAnswerOut(
            intent="onboarding_status",
            answer="You do not have permission to view onboarding information in this workspace.",
        )
    is_hr = role in HR_WRITE_ROLES
    employees = list(
        db.scalars(select(Employee).where(Employee.company_id == company.id)).all()
    )
    matches = _employee_matches(question, employees)
    if not matches:
        if not is_hr:
            own = db.scalar(
                select(Employee).where(
                    Employee.company_id == company.id,
                    Employee.user_id == user.id,
                )
            )
            if own is not None:
                matches = [own]
        if not matches:
            return AssistantAnswerOut(
                intent="onboarding_status",
                answer=(
                    "Which employee would you like onboarding status for? "
                    "Include their full name, email, or employee code."
                ),
                links=[AssistantLink(label="Open onboarding", href="/onboarding")],
            )
    if len(matches) > 1:
        return AssistantAnswerOut(
            intent="onboarding_status",
            answer=(
                "I found more than one matching employee. Please include their "
                "full name, email, or employee code."
            ),
            items=[AssistantItem(label=_full_name(emp)) for emp in matches[:5]],
        )

    emp = matches[0]
    if not is_hr and emp.user_id != user.id:
        return AssistantAnswerOut(
            intent="onboarding_status",
            answer="You can only view onboarding status for your own employee record.",
        )

    checklist = db.scalar(
        select(OnboardingChecklist)
        .where(
            OnboardingChecklist.company_id == company.id,
            OnboardingChecklist.employee_id == emp.id,
        )
        .order_by(OnboardingChecklist.created_at.desc())
    )
    if checklist is None:
        return AssistantAnswerOut(
            intent="onboarding_status",
            answer=f"{_full_name(emp)} does not have an onboarding checklist yet.",
            links=(
                [AssistantLink(label="Open onboarding", href="/onboarding")]
                if is_hr
                else []
            ),
        )

    tasks = list(
        db.scalars(
            select(OnboardingTask)
            .where(OnboardingTask.checklist_id == checklist.id)
            .order_by(OnboardingTask.created_at.asc())
        ).all()
    )
    completed = sum(1 for task in tasks if task.status in {"approved", "completed"})
    total = len(tasks)
    pct = int(round((completed / total) * 100)) if total else 0
    status_label = checklist.status.replace("_", " ").title()
    pending = [task for task in tasks if task.status not in {"approved", "completed"}]
    answer = (
        f"{_full_name(emp)}'s onboarding is {status_label} at {pct}% "
        f"({completed}/{total} tasks completed)."
    )
    if pending:
        answer += f" Next pending task: {pending[0].title}."
    return AssistantAnswerOut(
        intent="onboarding_status",
        answer=answer,
        items=[
            AssistantItem(
                label=task.title,
                detail=f"{task.status.replace('_', ' ')} · {task.assignee_role}",
            )
            for task in tasks
        ],
        links=(
            [AssistantLink(label="Open onboarding", href="/onboarding")] if is_hr else []
        ),
    )


def _answer_contracts(
    user: User,
    role: str,
    company: Company,
    db: Session,
) -> AssistantAnswerOut:
    is_hr = role in HR_WRITE_ROLES
    base_answer = (
        "Contract expiry dates are not tracked in HRPilot yet, so I can't "
        "reliably list employees whose contracts are expiring."
    )
    if role not in DIRECTORY_READ_ROLES:
        return AssistantAnswerOut(
            intent="contract_expiry",
            answer=base_answer + " You do not have permission to view employee onboarding records.",
        )
    if not is_hr:
        return AssistantAnswerOut(
            intent="contract_expiry",
            answer=base_answer + " You can check your own onboarding tasks for contract signing.",
            links=[AssistantLink(label="Open onboarding", href="/onboarding")],
        )

    rows = list(
        db.execute(
            select(OnboardingTask, OnboardingChecklist, Employee)
            .join(
                OnboardingChecklist,
                OnboardingTask.checklist_id == OnboardingChecklist.id,
            )
            .join(Employee, OnboardingChecklist.employee_id == Employee.id)
            .where(
                OnboardingChecklist.company_id == company.id,
                or_(
                    OnboardingTask.title.ilike("%contract%"),
                    OnboardingTask.title.ilike("%employment document%"),
                ),
                OnboardingTask.status.notin_(["approved", "completed"]),
                OnboardingChecklist.status != "completed",
            )
            .order_by(Employee.first_name.asc())
        ).all()
    )
    if rows:
        answer = (
            base_answer
            + " I found employees with pending contract-related onboarding tasks:"
        )
        items = [
            AssistantItem(
                label=_full_name(emp),
                detail=f"{task.title} · {task.status.replace('_', ' ')}",
                href="/onboarding",
            )
            for task, _checklist, emp in rows[:10]
        ]
    else:
        answer = base_answer + " There are no pending contract-signing onboarding tasks."
        items = []
    return AssistantAnswerOut(
        intent="contract_expiry",
        answer=answer,
        items=items,
        links=[AssistantLink(label="Open onboarding", href="/onboarding")],
    )


def _answer_leave_policy(
    role: str,
    company: Company,
    db: Session,
) -> AssistantAnswerOut:
    if role not in DIRECTORY_READ_ROLES:
        return AssistantAnswerOut(
            intent="leave_policy",
            answer="You do not have permission to view leave policies for this workspace.",
        )
    types = list(
        db.scalars(
            select(LeaveType)
            .where(LeaveType.company_id == company.id, LeaveType.is_active.is_(True))
            .order_by(LeaveType.name.asc())
        ).all()
    )
    if not types:
        return AssistantAnswerOut(
            intent="leave_policy",
            answer=(
                "No leave types or policy allowances have been configured for "
                "this workspace yet. An HR admin can add them on the Leave page."
            ),
            links=[AssistantLink(label="Open leave management", href="/leave")],
        )
    lines = [
        f"• {leave.name}: {leave.default_days} days per year "
        f"({'paid' if leave.is_paid else 'unpaid'})"
        for leave in types
    ]
    return AssistantAnswerOut(
        intent="leave_policy",
        answer=(
            "Here is this workspace's leave policy based on the configured leave "
            "types:\n" + "\n".join(lines) + "\nIndividual balances may vary by employee."
        ),
        items=[
            AssistantItem(
                label=leave.name,
                detail=f"{leave.default_days} days/year · {'Paid' if leave.is_paid else 'Unpaid'}",
                href="/leave",
            )
            for leave in types
        ],
        links=[AssistantLink(label="Open leave management", href="/leave")],
    )


def _answer_leave_requests(
    user: User,
    role: str,
    company: Company,
    db: Session,
    question: str,
) -> AssistantAnswerOut:
    if role not in DIRECTORY_READ_ROLES:
        return AssistantAnswerOut(
            intent="leave_requests",
            answer="You do not have permission to view leave requests for this workspace.",
        )
    stmt = select(LeaveRequest).where(LeaveRequest.company_id == company.id)
    scope_note = ""
    if role not in APPROVER_ROLES:
        own = db.scalar(
            select(Employee).where(
                Employee.company_id == company.id,
                Employee.user_id == user.id,
            )
        )
        if own is None:
            return AssistantAnswerOut(
                intent="leave_requests",
                answer="Your account is not linked to an employee record, so there are no personal leave requests to show.",
                links=[AssistantLink(label="Open leave management", href="/leave")],
            )
        stmt = stmt.where(LeaveRequest.employee_id == own.id)
        scope_note = "your "
    rows = list(db.scalars(stmt.order_by(LeaveRequest.created_at.desc())).all())
    if "pending" in _normalize(question):
        rows = [row for row in rows if row.status == "pending"]
        pending_only = True
    else:
        pending_only = False
    count = len(rows)
    if pending_only:
        answer = f"You have {count} pending {scope_note}leave {'request' if count == 1 else 'requests'}."
    else:
        pending = sum(1 for row in rows if row.status == "pending")
        answer = (
            f"I found {count} {scope_note}leave {'request' if count == 1 else 'requests'} "
            f"({pending} pending)."
        )
    return AssistantAnswerOut(
        intent="leave_requests",
        answer=answer,
        items=[
            AssistantItem(
                label=f"{row.status.replace('_', ' ').title()} · {row.days_requested} day(s)",
                detail=f"{row.start_date:%Y-%m-%d} to {row.end_date:%Y-%m-%d}",
                href="/leave",
            )
            for row in rows[:10]
        ],
        links=[AssistantLink(label="Open leave management", href="/leave")],
    )


def _answer_document_help(
    role: str,
    company: Company,
    question: str,
) -> AssistantAnswerOut:
    if role not in DOCUMENT_ROLES or not company.documents_enabled:
        if company.documents_enabled and role in DIRECTORY_READ_ROLES:
            return AssistantAnswerOut(
                intent="document_help",
                answer=(
                    "Document generation in DocsDrafter is available to company and "
                    "HR admins. You can still access shared documents in the repository."
                ),
                links=[AssistantLink(label="Open repository", href="/repository")],
            )
        return AssistantAnswerOut(
            intent="document_help",
            answer=(
                "DocsDrafter document generation is not available for your role, "
                "or the Documents module is disabled for this workspace."
            ),
        )
    q = _normalize(question)
    template_hint = "Employment Offer Letter"
    if "nda" in q or "non-disclosure" in q or "confidential" in q:
        template_hint = "Employee Non-Disclosure Agreement (NDA)"
    elif "contract" in q:
        template_hint = "Employment Contract or Offer Letter"
    return AssistantAnswerOut(
        intent="document_help",
        answer=(
            f"To generate an employment letter, open DocsDrafter, choose the "
            f"{template_hint} template (or start from a blank document), fill in "
            "the employee details, and use the AI panel to refine the wording. "
            "You can then export it as PDF or DOCX."
        ),
        links=[
            AssistantLink(label="Go to DocsDrafter", href="/documents"),
            AssistantLink(label="Browse templates", href="/templates"),
        ],
    )


@router.post("/ask", response_model=AssistantAnswerOut)
def ask_assistant(
    payload: AssistantAskIn,
    session_pair: tuple[User, Any] = Depends(get_current_session),
    db: Session = Depends(get_db),
) -> AssistantAnswerOut:
    user, session = session_pair
    company = enforce_tenant(
        user,
        db,
        roles=ALL_WORKSPACE_ROLES,
        session=session,
    )
    role = _effective_role(db, user, company)
    question = payload.question.strip()
    if not question:
        return AssistantAnswerOut(answer="Please enter a question.")
    q = _normalize(question)

    # Onboarding status
    if "onboard" in q:
        return _answer_onboarding(question, user, role, company, db)

    # Contract expiry
    if "contract" in q and any(
        word in q for word in ("expir", "renew", "ending", "end date", "expires")
    ):
        return _answer_contracts(user, role, company, db)

    # Document generation / employment letter
    if any(
        phrase in q
        for phrase in (
            "generate",
            "draft",
            "employment letter",
            "offer letter",
            "nda",
            "help me write",
        )
    ) or ("letter" in q and any(word in q for word in ("generate", "create", "make", "write", "help", "prepare"))):
        return _answer_document_help(role, company, question)

    # Leave requests / approvals before policy
    if "leave" in q and any(
        word in q for word in ("request", "requests", "approval", "approvals", "pending", "pending leave")
    ) and not any(word in q for word in ("policy", "allowance", "entitle", "days per year")):
        return _answer_leave_requests(user, role, company, db, question)

    # Leave policy
    if "leave" in q and any(
        word in q
        for word in (
            "policy",
            "policies",
            "allowance",
            "entitle",
            "days",
            "types",
            "type",
            "paid",
            "unpaid",
            "annual",
            "sick",
            "maternity",
            "paternity",
        )
    ):
        return _answer_leave_policy(role, company, db)

    # Employee headcount / directory questions
    departments = list(
        db.scalars(select(Department).where(Department.company_id == company.id)).all()
    )
    has_dept = _find_department(question, departments) is not None
    employee_words = ("employee", "employees", "staff", "headcount", "workforce", "people", "team")
    if any(word in q for word in employee_words) or (has_dept and "how many" in q):
        if any(word in q for word in ("how many", "count", "number", "total", "headcount")) or has_dept:
            return _answer_employee_count(question, user, role, company, db)

    return AssistantAnswerOut(
        intent="general",
        answer=(
            "I can help with questions about employee headcounts by department, "
            "leave policy, pending leave requests, onboarding status, contract "
            "signing tasks, and generating employment letters in DocsDrafter. "
            "Try one of the suggested questions below."
        ),
    )
