"""Built-in template seeding.

Templates are stored in the database. Two of them also ship a ``docxtpl``
skeleton so the templated DOCX path (placeholders rendered in Word, editable
output) is exercised; the files are generated on first run if missing.
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import settings
from app.models import Template, User
from app.security import hash_password

DOCX_DIR = Path(__file__).resolve().parent / "builtin_docx"
IMPORTED_TEMPLATES_FILE = Path(__file__).resolve().parent.parent / "template_import" / "templates_import.json"
DOCS_TEMPLATES_FILE = Path(__file__).resolve().parent.parent / "template_import" / "docs_templates.json"


def _heading(text: str, level: int = 2) -> dict[str, Any]:
    if not text:
        return {"type": "heading", "attrs": {"level": level}, "content": []}
    return {
        "type": "heading",
        "attrs": {"level": level},
        "content": [{"type": "text", "text": text}],
    }


def _p(text: str) -> dict[str, Any]:
    # An empty text node is invalid in ProseMirror and crashes the editor.
    if not text:
        return {"type": "paragraph", "content": []}
    return {"type": "paragraph", "content": [{"type": "text", "text": text}]}


def _doc(*blocks: dict[str, Any]) -> dict[str, Any]:
    return {"type": "doc", "content": list(blocks)}


def _bullets(*items: str) -> dict[str, Any]:
    return {
        "type": "bulletList",
        "content": [
            {"type": "listItem", "content": [_p(item)]} for item in items
        ],
    }


BUILTIN_TEMPLATES: list[dict[str, Any]] = [
    {
        "slug": "blank",
        "name": "Blank document",
        "description": "Start from an empty page and shape it yourself.",
        "category": "Basics",
        "icon": "file",
        "fields": [],
        "structure": _doc(_p("")),
    },
    {
        "slug": "meeting-notes",
        "name": "Meeting notes",
        "description": "Agenda, attendees, decisions and follow-ups in one page.",
        "category": "Productivity",
        "icon": "users",
        "fields": [
            {"key": "topic", "label": "Meeting topic", "required": True, "placeholder": "Q4 planning"},
            {"key": "date", "label": "Date", "placeholder": "24 October 2026"},
            {"key": "attendees", "label": "Attendees", "placeholder": "Ana, Ben, Chris"},
        ],
        "structure": _doc(
            _heading("Meeting notes", 1),
            _p("Topic: {{topic}}"),
            _p("Date: {{date}}"),
            _p("Attendees: {{attendees}}"),
            _heading("Agenda", 2),
            _bullets("Item one", "Item two", "Item three"),
            _heading("Discussion", 2),
            _p(""),
            _heading("Decisions", 2),
            _bullets("Decision one", "Decision two"),
            _heading("Action items", 2),
            _p(""),
        ),
    },
    {
        "slug": "project-proposal",
        "name": "Project proposal",
        "description": "Objective, scope, timeline and budget for a new initiative.",
        "category": "Business",
        "icon": "briefcase",
        "docx": "project-proposal.docx",
        "fields": [
            {"key": "projectName", "label": "Project name", "required": True, "placeholder": "Atlas Migration"},
            {"key": "client", "label": "Client or team", "placeholder": "Platform team"},
            {"key": "author", "label": "Author", "placeholder": "Your name"},
            {"key": "date", "label": "Date", "placeholder": "24 October 2026"},
            {"key": "objective", "label": "Objective", "placeholder": "Reduce deployment time by half"},
        ],
        "structure": _doc(
            _heading("Project proposal", 1),
            _p("Project: {{projectName}}"),
            _p("Prepared for {{client}} by {{author}} - {{date}}"),
            _heading("Objective", 2),
            _p("{{objective}}"),
            _heading("Scope", 2),
            _bullets("In scope: ", "Out of scope: ", "Assumptions: "),
            _heading("Approach", 2),
            _p(""),
            _heading("Timeline", 2),
            _bullets("Week 1-2: discovery and design", "Week 3-6: implementation", "Week 7-8: rollout and review"),
            _heading("Risks", 2),
            _p(""),
            _heading("Next steps", 2),
            _p(""),
        ),
    },
    {
        "slug": "business-report",
        "name": "Business report",
        "description": "Findings, metrics and recommendations with an executive summary.",
        "category": "Business",
        "icon": "chart",
        "fields": [
            {"key": "reportTitle", "label": "Report title", "required": True, "placeholder": "Q3 performance"},
            {"key": "period", "label": "Reporting period", "placeholder": "Jul - Sep 2026"},
            {"key": "author", "label": "Prepared by", "placeholder": "Your name"},
        ],
        "structure": _doc(
            _heading("{{reportTitle}}", 1),
            _p("Period: {{period}} - Prepared by {{author}}"),
            _heading("Executive summary", 2),
            _p(""),
            _heading("Key metrics", 2),
            _bullets("Metric one: 0%", "Metric two: 0", "Metric three: 0"),
            _heading("Findings", 2),
            _p(""),
            _heading("Recommendations", 2),
            _bullets("Recommendation one", "Recommendation two"),
        ),
    },
    {
        "slug": "offer-letter",
        "name": "Employment Offer Letter",
        "description": "Standard job offer letter with salary, role, department, and start date details.",
        "category": "Human Resources",
        "icon": "mail",
        "fields": [
            {"key": "candidate_name", "label": "Candidate Name", "required": True, "placeholder": "Jane Doe"},
            {"key": "job_title", "label": "Job Title", "required": True, "placeholder": "Senior Software Engineer"},
            {"key": "department", "label": "Department", "required": True, "placeholder": "Engineering"},
            {"key": "salary", "label": "Annual Salary / Compensation", "required": True, "placeholder": "$120,000 USD"},
            {"key": "salary", "label": "Annual Salary / Compensation", "required": True, "placeholder": "₦12,000,000 NGN"},
            {"key": "start_date", "label": "Anticipated Start Date", "required": True, "placeholder": "December 1, 2026"},
            {"key": "manager_name", "label": "Reporting Manager", "placeholder": "John Smith"},
        ],
        "structure": _doc(
            _heading("Employment Offer Letter", 1),
            _p("Date: {{start_date}}"),
            _p("Dear {{candidate_name}},"),
            _p("We are pleased to extend an offer of employment for the position of {{job_title}} in our {{department}} team."),
            _heading("Role & Compensation Overview", 2),
            _p("Title: {{job_title}}"),
            _p("Department: {{department}}"),
            _p("Reporting Manager: {{manager_name}}"),
            _p("Starting Base Salary: {{salary}}"),
            _p("Start Date: {{start_date}}"),
            _heading("Terms and Contingencies", 2),
            _p("This offer is contingent upon successful completion of our standard background check and verification of right-to-work documentation."),
            _p("Please sign and return this document to formally accept this offer."),
            _p("Sincerely,"),
            _p("HR Department"),
        ),
    },
    {
        "slug": "employee-nda",
        "name": "Employee Non-Disclosure Agreement (NDA)",
        "description": "Confidentiality and proprietary rights agreement for all new hires.",
        "category": "Human Resources",
        "icon": "shield",
        "fields": [
            {"key": "employee_name", "label": "Employee Full Name", "required": True, "placeholder": "Jane Doe"},
            {"key": "company_name", "label": "Company Name", "default": "Company Inc.", "placeholder": "Acme Corp"},
            {"key": "effective_date", "label": "Effective Date", "placeholder": "November 16, 2026"},
        ],
        "structure": _doc(
            _heading("Employee Non-Disclosure & Confidentiality Agreement", 1),
            _p("Effective Date: {{effective_date}}"),
            _p("This agreement is entered between {{company_name}} and {{employee_name}}."),
            _heading("1. Confidential Information", 2),
            _p("The Employee agrees not to disclose or misappropriate any proprietary technical, financial, customer or product data during or after their employment."),
            _heading("2. Intellectual Property", 2),
            _p("All inventions, software, workflows, and documentation produced by the Employee during the course of employment remain the exclusive property of {{company_name}}."),
            _heading("Signatures", 2),
            _p("Employee Signature: ______________________"),
            _p("Date: ______________________"),
        ),
    },
    {
        "slug": "cover-letter",
        "name": "Cover letter",
        "description": "A concise letter tailored to a role and company.",
        "category": "Career",
        "icon": "mail",
        "docx": "cover-letter.docx",
        "fields": [
            {"key": "yourName", "label": "Your name", "required": True, "placeholder": "Jordan Lee"},
            {"key": "company", "label": "Company", "required": True, "placeholder": "Northwind"},
            {"key": "role", "label": "Role", "required": True, "placeholder": "Product Engineer"},
            {"key": "hiringManager", "label": "Hiring manager", "placeholder": "Alex Rivera"},
            {"key": "highlights", "label": "Key highlights", "placeholder": "shipped X, improved Y"},
        ],
        "structure": _doc(
            _heading("Cover letter", 1),
            _p("Dear {{hiringManager}},"),
            _p("I am applying for the {{role}} position at {{company}}."),
            _p("{{highlights}}"),
            _p("I would welcome the chance to discuss how I can contribute to {{company}}."),
            _p("Sincerely,"),
            _p("{{yourName}}"),
        ),
    },
]


def _write_docx_skeleton(path: Path, blocks: list[dict[str, Any]], source_fields: list[dict]) -> None:
    """Create a .docx skeleton whose text carries {{placeholder}} markers."""
    from docx import Document as DocxDocument
    from docx.shared import Pt, RGBColor

    document = DocxDocument()
    normal = document.styles["Normal"]
    normal.font.name = "Calibri"
    normal.font.size = Pt(11)

    for block in blocks:
        text = "".join(node.get("text", "") for node in block.get("content", []))
        if block["type"] == "heading":
            level = int(block.get("attrs", {}).get("level", 1))
            paragraph = document.add_heading(text, level=min(level, 4))
            for run in paragraph.runs:
                run.font.color.rgb = RGBColor(0x30, 0x2C, 0x7A)
        elif block["type"] == "bulletList":
            for item in block.get("content", []):
                inner = item.get("content", [{}])[0]
                item_text = "".join(
                    node.get("text", "") for node in inner.get("content", [])
                )
                document.add_paragraph(item_text, style="List Bullet")
        else:
            document.add_paragraph(text)
    document.save(str(path))


def _ensure_docx_files() -> None:
    DOCX_DIR.mkdir(parents=True, exist_ok=True)
    for template in BUILTIN_TEMPLATES:
        name = template.get("docx")
        if not name:
            continue
        path = DOCX_DIR / name
        if not path.exists():
            _write_docx_skeleton(
                path, template["structure"]["content"], template["fields"]
            )
            # docxtpl needs the placeholders verbatim; python-docx wrote them
            # already because each paragraph is a single run.


def seed_templates(db: Session) -> int:
    _ensure_docx_files()
    existing_slugs = set(db.scalars(select(Template.slug)).all())
    created = 0

    # 1. Seed built-in base templates (Blank, Meeting notes, etc.)
    for template in BUILTIN_TEMPLATES:
        if template["slug"] in existing_slugs:
            continue
        docx_path = None
        if template.get("docx"):
            docx_path = str(DOCX_DIR / template["docx"])
        db.add(
            Template(
                slug=template["slug"],
                name=template["name"],
                description=template["description"],
                category=template["category"],
                icon=template.get("icon", "file"),
                is_builtin=True,
                structure=template["structure"],
                fields=template["fields"],
                docx_path=docx_path,
            )
        )
        existing_slugs.add(template["slug"])
        created += 1

    # 2. Seed imported built-in templates from templates_import.json
    if IMPORTED_TEMPLATES_FILE.exists():
        try:
            with open(IMPORTED_TEMPLATES_FILE, encoding="utf-8") as f:
                imported_rows = json.load(f)
            for row in imported_rows:
                slug = re.sub(r"[^a-z0-9]+", "-", (row.get("name") or "").lower()).strip("-")
                if not slug:
                    slug = row["id"]
                if slug in existing_slugs:
                    continue
                db.add(
                    Template(
                        id=row["id"],
                        slug=slug,
                        name=row.get("name", "Untitled Template"),
                        description=row.get("description", ""),
                        category=row.get("category", "General"),
                        icon=row.get("icon", "file-text"),
                        is_builtin=True,
                        owner_id=None,
                        structure=row.get("structure") or {"type": "doc", "content": []},
                        fields=row.get("fields") or [],
                    )
                )
                existing_slugs.add(slug)
                created += 1
        except Exception:
            pass

    # 3. Seed built-in templates converted from ALL DOC + POLICIES.
    if DOCS_TEMPLATES_FILE.exists():
        try:
            with open(DOCS_TEMPLATES_FILE, encoding="utf-8") as f:
                docs_rows = json.load(f)
            for row in docs_rows:
                slug = row.get("slug") or re.sub(
                    r"[^a-z0-9]+", "-", (row.get("name") or "").lower()
                ).strip("-")
                if not slug or slug in existing_slugs:
                    continue
                db.add(
                    Template(
                        id=row.get("id") or None,
                        slug=slug,
                        name=row.get("name", "Untitled Template"),
                        description=row.get("description", ""),
                        category=row.get("category", "General"),
                        icon=row.get("icon", "file-text"),
                        is_builtin=True,
                        owner_id=None,
                        structure=row.get("structure") or {"type": "doc", "content": []},
                        fields=row.get("fields") or [],
                    )
                )
                existing_slugs.add(slug)
                created += 1
        except Exception:
            pass

    if created:
        db.commit()
    return created


def seed_superadmin(db: Session) -> None:
    """Create the platform owner when SUPERADMIN_EMAIL and PASSWORD are set."""
    email = (settings.superadmin_email or "").strip().lower()
    password = settings.superadmin_password or ""
    if not email or not password:
        return
    existing = db.scalar(select(User).where(User.email == email))
    if existing is not None:
        if existing.role != "super_admin" or existing.company_id is not None:
            existing.role = "super_admin"
            existing.company_id = None
            existing.is_active = True
            db.commit()
        return
    db.add(
        User(
            email=email,
            password_hash=hash_password(password),
            name="Super Admin",
            role="super_admin",
            company_id=None,
            is_active=True,
        )
    )
    db.commit()
