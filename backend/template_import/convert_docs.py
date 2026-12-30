"""Convert the Word/PDF documents in ``ALL DOC +  POLICIES`` into app templates.

Output: ``backend/template_import/docs_templates.json``. Each row contains the
metadata, a Tiptap/ProseMirror ``structure`` (doc JSON) and the ``fields`` that
the template dialog renders. Bracketed placeholders such as ``[Company Name]``
are normalised into ``{{company_name}}`` markers.

Run from the backend directory:

    python template_import/convert_docs.py

The source folder can be overridden with ``DOCS_TEMPLATES_DIR`` or ``--source``.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import uuid
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from docx import Document
from docx.oxml.ns import qn
from docx.table import Table
from docx.text.paragraph import Paragraph

BACKEND_ROOT = Path(__file__).resolve().parent.parent
REPO_ROOT = BACKEND_ROOT.parent
sys.path.insert(0, str(BACKEND_ROOT))

from app.services.content import parse_content  # noqa: E402

DEFAULT_SOURCE = Path(
    os.environ.get("DOCS_TEMPLATES_DIR", str(REPO_ROOT / "ALL DOC +  POLICIES"))
)
OUT_PATH = BACKEND_ROOT / "template_import" / "docs_templates.json"

PLACEHOLDER_RE = re.compile(r"\[([^\[\]\n]{1,300})[\]\}]")
FIELD_RE = re.compile(r"\{\{\s*([a-zA-Z0-9_]+)\s*\}\}")
LETTERHEAD_RE = re.compile(
    r"\[\s*(?:your\s+)?company\s+letter\s*head\s*\]", re.IGNORECASE
)

# Folder name -> (category, icon, slug prefix)
FOLDER_META: list[tuple[str, str, str, str]] = [
    ("(SIMPLE) Business Agreements", "Legal & Contracts", "briefcase", "legal"),
    ("(SIMPLE) Growth Plan", "Growth & Strategy", "chart", "growth"),
    ("COMPANY POLICY DETAILED", "Company Policies", "shield", "policy"),
    ("HR Letters & Forms for SMEs", "HR Letters & Forms", "mail", "hr"),
    (
        "Staff Emploment Documents & Agreements",
        "Employment Documents",
        "file-text",
        "employment",
    ),
    ("Staff Recruitement Pack", "Recruitment", "users", "recruitment"),
]
FOLDER_BY_NAME = {row[0]: row for row in FOLDER_META}

NAME_OVERRIDES = {
    "JOB DECRIPTIONS & WORKING CONDITIONS": "Job Descriptions & Working Conditions",
    "NON-DISCLOSURE AGREEMENT (NDA)": "Non-Disclosure Agreement (NDA)",
    "NON-COMPETE AGREEMENT": "Non-Compete Agreement",
    "EMPLOYMENT CONTRACT": "Employment Contract Agreement",
    "GROWTH PLAN SELF SHEET": "Yearly Strategic Plan (Self Sheet)",
    "INTERNAL MEMO TEMPLATE": "Internal Memo Template",
    "BRING YOUR OWN DEVICE": "Bring Your Own Device (BYOD) Policy",
    "EMPLOYEE ASSISTANCE PROGRAM": "Employee Assistance Program (EAP) Policy",
}

SMALL_WORDS = {
    "a", "an", "and", "as", "at", "but", "by", "for", "from", "in", "into",
    "nor", "of", "on", "or", "per", "the", "to", "via", "with",
}
ACRONYMS = {"HR", "IP", "NDA", "IT", "BYOD", "SME", "SMEs", "Q1", "Q2", "Q3", "Q4"}

# ---------------------------------------------------------------------------
# Placeholder canonicalisation
# ---------------------------------------------------------------------------

# Natural-language placeholder -> canonical snake_case key. Keys are normalised
# through ``_norm_phrase`` when this module loads so curly apostrophes and
# casing differences do not need to be repeated here.
RAW_PLACEHOLDER_KEYS: dict[str, str] = {
    # Company / letterhead / dates
    "Company Name": "company_name",
    "Your Company Name": "company_name",
    "Name of Company": "company_name",
    "NAME OF COMPANY": "company_name",
    "insert company name": "company_name",
    "-Insert Company Name-": "company_name",
    "Company Address": "company_address",
    "insert company address": "company_address",
    "Company's Official Ref No.": "company_ref_no",
    "Date": "date",
    "DATE": "date",
    "date": "date",
    "Insert Date": "date",
    "YEAR": "year",
    "-year-": "year",
    "Insert Month": "month",
    "Effective Date": "effective_date",
    "Start Date": "start_date",
    "End Date": "end_date",
    "Return Date": "return_date",
    "Date of Joining": "date_of_joining",
    "Resumption Date": "resumption_date",
    "Probation End Date": "probation_end_date",
    "Promotion Date": "promotion_date",
    "Interview Date": "interview_date",
    "termination date": "termination_date",
    # Employee details
    "Employee Name": "employee_name",
    "Employee name": "employee_name",
    "Employee's Name": "employee_name",
    "Employee’s Name": "employee_name",
    "Employee's Full Name": "employee_name",
    "Name of Employee": "employee_name",
    "insert employee name": "employee_name",
    "Insert Name": "employee_name",
    "STAFF NAME": "employee_name",
    "Employee's First Name": "employee_first_name",
    "Employee’s First Name": "employee_first_name",
    "Employee's Address": "employee_address",
    "Employee’s Address": "employee_address",
    "Employee Address": "employee_address",
    "Address of Employee": "employee_address",
    "insert employee address": "employee_address",
    "Address": "address",
    "Department": "department",
    "Insert Department": "department",
    "Designation": "designation",
    "Designation/ Department": "designation_department",
    "Employee's Position": "employee_position",
    "Job Title": "job_title",
    "insert job title": "job_title",
    "Position": "position",
    "Insert Position": "position",
    "Position Title": "position_title",
    "POSITION TITLE": "position_title",
    "New Job Title": "new_job_title",
    "Title": "title",
    "Position to Report to": "position_to_report_to",
    "Contact Number": "contact_number",
    "Email Address": "email_address",
    "Contact Information": "contact_information",
    "Your Contact Information": "your_contact_information",
    "HR contact information": "hr_contact_information",
    "Working Hours/Month": "working_hours",
    "Resumption Time": "resumption_time",
    "Closing Time": "closing_time",
    "Days of the week": "work_days",
    "Period of Time": "lunch_window",
    "time frame": "probation_period",
    "insert time frame": "probation_period",
    "insert duration, e.g., 60 days": "improvement_period",
    "timeframe, e.g., 30 days": "improvement_timeframe",
    "Number of Months": "number_of_months",
    "Number of Days": "inspection_days",
    "Number": "number",
    "insert number": "insert_number",
    "Insert Number": "insert_number",
    "Insert Percentage": "insert_percentage",
    "Length of Time": "length_of_time",
    "length of time": "length_of_time",
    # Money / pay / benefits
    "Salary Amount": "salary_amount",
    "Amount": "salary_amount",
    "Amount in N": "salary_amount",
    "insert amount": "amount",
    "Insert Amount": "amount",
    "Insert Amount in Numbers": "amount_in_numbers",
    "Insert Amount in Words": "amount_in_words",
    "Total Amount": "total_amount",
    "State Amount": "price_amount",
    "Pay Frequency": "pay_frequency",
    "Year/Month/Week": "pay_period",
    "annum/month/week": "pay_period",
    "quarterly/annual": "review_frequency",
    "Employee Benefits, such as health insurance, paid time off, etc.": "employee_benefits",
    "list benefits, if any": "benefits",
    # Signatories / contacts / letter fields
    "Authorized Person Name": "company_representative_name",
    "Name of Authorized Person": "company_representative_name",
    "Company Representative Name": "company_representative_name",
    "COMPANY REPRESENTATIVE NAME": "company_representative_name",
    "name of representative": "company_representative_name",
    "Name of -company representative-": "company_representative_name",
    "Name of colleague": "colleague_name",
    "Contact Person": "contact_person",
    "Insert Candidate Full Names": "candidate_names",
    "Sender’s Name": "sender_name",
    "Recipient’s Name": "recipient_name",
    "Memo Subject": "memo_subject",
    "Your Name": "your_name",
    "Your Position": "your_position",
    "Your Title": "your_title",
    "Your Title/Position": "your_title_position",
    "Signature": "signature",
    "Insert opening statement/paragraph": "opening_paragraph",
    "Insert body paragraphs to provide details, explain the reason for the memo, and outline any action required": "body_paragraph",
    "Insert closing paragraph": "closing_paragraph",
    # Parties
    "Franchisor's Name": "franchisor_name",
    "Franchisee's Name": "franchisee_name",
    "Franchise Name": "franchise_name",
    "Seller’s Name": "seller_name",
    "Sellers Name": "seller_name",
    "Sellers Address": "seller_address",
    "Buyer Name": "buyer_name",
    "Buyers Name": "buyer_name",
    "Buyer Address": "buyer_address",
    "Supplier Name": "supplier_name",
    "Suppliers Name": "supplier_name",
    "Supplier Address": "supplier_address",
    "Party A": "party_a",
    "Name of Party A": "party_a",
    "Party B": "party_b",
    "Name of Party B": "party_b",
    "Partner 1 Name": "partner_1_name",
    "Partner 2 Name": "partner_2_name",
    "Partnership Name": "partnership_name",
    # Agreement terms / descriptions
    "Describe Collaboration": "collaboration_description",
    "Brief Description of Collaboration": "collaboration_summary",
    "Brief Description of Business Activities": "business_activities",
    "Description of Supplier's Business": "supplier_business_description",
    "Description of Contribution": "contribution_description",
    "Describe Purpose": "license_purpose",
    "Describe goods/services": "goods_services_description",
    "describe type of business": "business_description",
    "Jurisdiction": "jurisdiction",
    "country": "country",
    "State Country": "country",
    "state Country": "country",
    "Specify Termination Clause": "termination_clause",
    "OR state your preferred ownership structure of this intellectual property": "ip_ownership_terms",
    "OR state your preferred licensing structure of this intellectual property if any": "ip_licensing_terms",
    "provide an extensive and comprehensive description of the goods/services, meticulously detailing their features, models, versions, and unique attributes": "goods_description",
    "provide the quantity of the goods/services": "goods_quantity",
    "provide the Total Amount in Naira": "total_amount_ngn",
    "provide the scheduling of payment": "payment_schedule",
    "provide deposit": "deposit_amount",
    "provide final payment, and date": "final_payment_details",
    "Provide bank details": "bank_details",
    "provide address": "delivery_address",
    "provides dates of delivery": "delivery_date",
    "define what constitutes a material breach": "material_breach_definition",
    "specify any grace period for curing a breach": "cure_period",
    "Specify Payment Method": "payment_method",
    "Specify Payment Term days": "payment_term_days",
    "state where/location the product would be delivered": "delivery_location",
    "Specify Notice Period": "notice_period",
    # HR / recruitment / employment specifics
    "State issues": "issue_summary",
    "state issue": "issue_summary",
    "specific issues/concerns": "specific_issues",
    "provide again  detailed description of  issues, including specific examples, dates, and relevant details": "issue_details",
    "specific actions or behaviors that need to improve, with clear guidelines and expectations": "improvement_actions",
    "mention specific instances or areas of poor performance, using objective and measurable criteria where possible": "performance_issues",
    "mention any training, mentorship, or support resources available to assist you in improving your performance": "support_resources",
    "Briefly outline the reasons for the suspension, such as allegations of misconduct, violation of company policies, or pending investigation into specific incidents.": "suspension_reasons",
    "If applicable, specify whether the suspension is with or without pay.": "suspension_pay_status",
    "Include any specific instructions or conditions relevant to the circumstances of the suspension.": "suspension_instructions",
    "describe the misconduct in detail": "misconduct_details",
    "reason for termination": "termination_reason",
    "specific incidents or performance issues": "performance_issues",
    "Insert Job Descriptions": "job_descriptions",
    "SPECIFIC SOFTWARE OR TOOL RELEVANT TO THE ROLE": "relevant_software",
    "Interview Time": "interview_time",
    "Interview Location": "interview_location",
}

# Per-document overrides that depend on order of occurrence (e.g. two parties'
# addresses in the same agreement) or on context for an otherwise generic word.
OCCURRENCE_KEYS: list[tuple[str, dict[str, list[str]]]] = [
    (
        "franchise agreement",
        {
            "address": ["franchisor_address", "franchisee_address"],
            "insert percentage": ["royalty_fee_percentage", "marketing_fee_percentage"],
            "insert amount": ["initial_franchise_fee"],
        },
    ),
    (
        "partnership agreement",
        {
            "address": ["partner_1_address", "partner_2_address"],
            "description of contribution": [
                "partner_1_contribution",
                "partner_2_contribution",
            ],
            "number": ["non_compete_period"],
            "insert number": ["non_compete_period"],
        },
    ),
    (
        "intellectual property agreement",
        {"address": ["party_a_address", "party_b_address"]},
    ),
    ("promotion letter", {"address": ["employee_address"]}),
    ("termination of employment letter", {"address": ["employee_address"]}),
    ("employee contract agreement", {"insert amount": ["salary_amount"]}),
    ("non compete template", {"length of time": ["non_compete_period"]}),
    ("non disclosure agreement template", {"insert number": ["confidentiality_period"]}),
    (
        "job descriptions templates",
        {
            "length of time": ["lunch_duration"],
            "period of time": ["lunch_window"],
        },
    ),
    ("employee payslip", {"insert number": ["worked_days"]}),
]


def _norm_phrase(text: str) -> str:
    text = text.replace("’", "'").replace("‘", "'")
    text = re.sub(r"\s+", " ", text).strip().lower()
    if text.endswith("."):
        text = text[:-1]
    return text


PLACEHOLDER_KEYS = {_norm_phrase(k): v for k, v in RAW_PLACEHOLDER_KEYS.items()}
OCCURRENCE_MAP = [
    (needle, {_norm_phrase(k): v for k, v in mapping.items()})
    for needle, mapping in OCCURRENCE_KEYS
]


def _auto_key(phrase: str) -> str:
    text = _norm_phrase(phrase)
    key = re.sub(r"[^a-z0-9]+", "_", text).strip("_")
    if not key:
        key = "field"
    if key[0].isdigit():
        key = "field_" + key
    return key[:80].rstrip("_")


def _canonical_key(
    phrase: str,
    filename: str,
    occurrence_counts: dict[str, int],
) -> str:
    norm = _norm_phrase(phrase)
    lower_file = filename.lower()
    for needle, mapping in OCCURRENCE_MAP:
        if needle in lower_file and norm in mapping:
            options = mapping[norm]
            index = occurrence_counts.get(f"{needle}:{norm}", 0)
            occurrence_counts[f"{needle}:{norm}"] = index + 1
            if index < len(options):
                return options[index]
    if norm in PLACEHOLDER_KEYS:
        return PLACEHOLDER_KEYS[norm]
    index = occurrence_counts.get(f"auto:{norm}", 0)
    occurrence_counts[f"auto:{norm}"] = index + 1
    return _auto_key(phrase)


def normalize_ws(text: str) -> str:
    text = (
        text.replace("\xa0", " ")
        .replace("\u200b", "")
        .replace("\u200c", "")
        .replace("\uf0b7", "•")
        .replace("\t", " ")
    )
    text = re.sub(r"\s+", " ", text).strip()
    text = re.sub(r"\s+([,.;:!?])", r"\1", text)
    text = re.sub(r"\(\s+", "(", text)
    text = re.sub(r"\s+\)", ")", text)
    return text.strip()


def clean_source_text(text: str, filename: str, occurrence_counts: dict[str, int]) -> str:
    """Normalise whitespace, strip letterhead markers and convert placeholders."""
    if not text:
        return ""
    text = text.replace("\ufeff", "")
    # Missing opening bracket in the source warning-letter template.
    if "warning letter" in filename.lower() and "[" not in text:
        text = re.sub(r"^\s*(Employee'?s Name\])\s*$", r"[\1", text)
    # Drop standalone web-copy artefacts.
    if text.strip() in {"Top of Form", "Bottom of Form"}:
        return ""
    # Fix a recurring source typo in the job-description title.
    text = re.sub(
        r"(?i)\bdecriptions\b",
        lambda m: "DESCRIPTIONS" if m.group(0).isupper() else "descriptions",
        text,
    )
    # Remove the letterhead placeholder wherever it appears and strip the
    # paragraph entirely when nothing else remains.
    text = LETTERHEAD_RE.sub(" ", text)
    text = normalize_ws(text)
    if not text:
        return ""
    if text.strip().upper() in {"COMPANY LETTER HEAD", "YOUR COMPANY LETTERHEAD"}:
        return ""

    def replace(match: re.Match[str]) -> str:
        phrase = normalize_ws(match.group(1))
        if not phrase:
            return ""
        key = _canonical_key(phrase, filename, occurrence_counts)
        return "{{" + key + "}}"

    text = PLACEHOLDER_RE.sub(replace, text)
    # Remove any leftover empty/broken bracket pair introduced by the source.
    text = text.replace("[]", "")
    # Source tables use doubled colons in labels such as "Task 1:: Description".
    text = re.sub(r":{2,}", ":", text)
    return normalize_ws(text)


# ---------------------------------------------------------------------------
# Block builders
# ---------------------------------------------------------------------------


def _text(text: str) -> dict[str, Any]:
    return {"type": "text", "text": text}


def heading_block(text: str, level: int) -> dict[str, Any]:
    return {
        "type": "heading",
        "attrs": {"level": max(1, min(int(level), 6))},
        "content": [_text(text)],
    }


def paragraph_block(text: str) -> dict[str, Any]:
    if not text:
        return {"type": "paragraph"}
    return {"type": "paragraph", "content": [_text(text)]}


def list_block(kind: str, items: list[str]) -> dict[str, Any]:
    block_type = "bulletList" if kind == "bullet" else "orderedList"
    block: dict[str, Any] = {
        "type": block_type,
        "content": [
            {
                "type": "listItem",
                "content": [paragraph_block(item)],
            }
            for item in items
            if item
        ],
    }
    if kind == "ordered":
        block["attrs"] = {"start": 1}
    return block


# ---------------------------------------------------------------------------
# DOCX extraction
# ---------------------------------------------------------------------------


@dataclass
class RawItem:
    text: str
    style: str = "Normal"
    all_bold: bool = False
    all_italic: bool = False
    alignment: Any = None
    source: str = "p"  # "p" | "table" | "table_title"
    table_idx: int = -1
    meta: dict[str, Any] = field(default_factory=dict)


def _dedupe_row_cells(row: Any) -> list[str]:
    cells: list[str] = []
    seen: set[int] = set()
    for cell in row.cells:
        tc_id = id(cell._tc)
        if tc_id in seen:
            continue
        seen.add(tc_id)
        cells.append(cell.text)
    return cells


def _cell_lines(cell_text: str) -> list[str]:
    lines: list[str] = []
    for raw_line in cell_text.replace("\r", "\n").split("\n"):
        line = normalize_ws(raw_line)
        if line:
            lines.append(line)
    return lines


def flatten_table(
    matrix: list[list[str]], filename: str, occurrence_counts: dict[str, int]
) -> list[tuple[str, bool]]:
    """Flatten a table into readable paragraphs.

    Returns ``(text, is_title_candidate)`` tuples. Tables are not supported by
    the editor/content model, so key/value tables, form rows and checklist
    grids are turned into paragraphs/labels while keeping all source text.
    """
    lines_matrix: list[list[list[str]]] = []
    for row in matrix:
        row_lines: list[list[str]] = []
        for cell in row:
            lines: list[str] = []
            for raw_line in cell.replace("\r", "\n").split("\n"):
                cleaned = clean_source_text(raw_line, filename, occurrence_counts)
                if cleaned:
                    lines.append(cleaned)
            row_lines.append(lines)
        if any(lines for lines in row_lines):
            lines_matrix.append(row_lines)
    if not lines_matrix:
        return []

    ncols = max(len(row) for row in lines_matrix)
    out: list[tuple[str, bool]] = []
    if ncols == 1:
        for row_lines in lines_matrix:
            for text in row_lines[0]:
                is_title = (
                    not out and not text.endswith(":") and "{{" not in text
                )
                out.append((text, is_title))
        return out

    processed = [
        [" / ".join(lines) for lines in row_lines]
        + [""] * (ncols - len(row_lines))
        for row_lines in lines_matrix
    ]

    if ncols == 2:
        for row in processed:
            left, right = row[0], row[1]
            if left and right:
                if left.endswith(":"):
                    text = f"{left} {right}"
                else:
                    text = f"{left}: {right}"
            else:
                text = left or right
            if text:
                out.append((text, False))
        return out

    # 3+ columns: detect the first row with at least two populated cells as
    # the header row. Rows above it are title/instruction lines.
    header_idx = -1
    for idx, row in enumerate(processed):
        if sum(1 for cell in row if cell) >= 2:
            header_idx = idx
            break
    if header_idx < 0:
        for row in processed:
            text = " | ".join(cell for cell in row if cell)
            if text:
                out.append((text, False))
        return out

    for row in processed[:header_idx]:
        text = " | ".join(cell for cell in row if cell)
        if text:
            out.append((text, False))

    headers = processed[header_idx]
    data_rows = processed[header_idx + 1 :]
    # Rating grids such as 5 / 4 / 3 / 2 / 1 are rendered as a compact prompt.
    nonempty_headers = [cell for cell in headers[1:] if cell]
    numeric_scale = bool(nonempty_headers) and all(
        cell.strip().isdigit() for cell in nonempty_headers
    )
    if numeric_scale:
        scale = "/".join(nonempty_headers)
        for row in data_rows:
            label = row[0]
            vals = [cell for cell in row[1:] if cell]
            if label:
                out.append((f"{label} (rate {scale}): ____", False))
            elif vals:
                out.append((" | ".join(vals), False))
        return out

    for row in data_rows:
        label = row[0]
        parts: list[str] = []
        for col in range(1, ncols):
            header = headers[col]
            if not header:
                continue
            value = row[col]
            if value:
                parts.append(f"{header}: {value}")
            elif label:
                parts.append(f"{header}: ____")
        if label and parts:
            prefix = label if label.endswith(":") else f"{label}:"
            text = f"{prefix} " + "; ".join(parts)
        elif label:
            text = label
        elif parts:
            text = "; ".join(parts)
        else:
            text = " | ".join(cell for cell in row if cell)
        if text:
            out.append((text, False))
    return out


def extract_docx_items(path: Path) -> list[RawItem]:
    doc = Document(str(path))
    filename = path.name
    occurrence_counts: dict[str, int] = {}
    items: list[RawItem] = []
    table_counter = 0
    first_body_element = True

    for child in doc.element.body.iterchildren():
        if child.tag == qn("w:p"):
            paragraph = Paragraph(child, doc)
            raw_text = paragraph.text
            # A couple of source letters use a bare "Date" line instead of
            # [Date]; only rewrite standalone paragraph text, never table labels.
            if re.fullmatch(r"Date", raw_text.strip(), flags=re.IGNORECASE):
                raw_text = "[Date]"
            runs = [r for r in paragraph.runs if r.text.strip()]
            all_bold = bool(runs) and all(bool(r.bold) for r in runs)
            all_italic = bool(runs) and all(bool(r.italic) for r in runs)
            text = clean_source_text(raw_text, filename, occurrence_counts)
            if not text:
                continue
            items.append(
                RawItem(
                    text=text,
                    style=paragraph.style.name if paragraph.style else "Normal",
                    all_bold=all_bold,
                    all_italic=all_italic,
                    alignment=paragraph.alignment,
                    source="p",
                )
            )
            first_body_element = False
        elif child.tag == qn("w:tbl"):
            table = Table(child, doc)
            matrix = [_dedupe_row_cells(row) for row in table.rows]
            # A single-column form whose very first body element is the table
            # carries its own title in the first row.
            flattened = flatten_table(matrix, filename, occurrence_counts)
            for line_index, (text, is_title) in enumerate(flattened):
                source = "table"
                if (
                    is_title
                    and first_body_element
                    and table_counter == 0
                    and line_index == 0
                ):
                    source = "table_title"
                items.append(
                    RawItem(text=text, source=source, table_idx=table_counter)
                )
            table_counter += 1
            first_body_element = False
    return items


# ---------------------------------------------------------------------------
# Heading/list classification
# ---------------------------------------------------------------------------


def _letters_only(text: str) -> str:
    stripped = re.sub(r"\{\{[^}]*\}\}", "", text)
    return "".join(ch for ch in stripped if ch.isalpha())


def _is_all_caps(text: str) -> bool:
    letters = _letters_only(text)
    return len(letters) >= 4 and letters.upper() == letters


def _is_placeholder_only(text: str) -> bool:
    return bool(re.fullmatch(r"\{\{[a-zA-Z0-9_]+\}\}[,.;:]?", text.strip()))


def _is_title_candidate(item: RawItem) -> bool:
    if item.source == "table_title":
        return True
    if item.source != "p":
        return False
    text = item.text
    if not text or _is_placeholder_only(text):
        return False
    if "___" in text or len(text) > 120:
        return False
    if re.match(r"^\d\s*:", text):
        return False
    lowered = text.lower().strip()
    if lowered in NON_HEADING_WORDS or lowered in {"sincerely,", "thanks,"}:
        return False
    if lowered.startswith(("dear ", "to ", "from ", "attention:")):
        return False
    if item.style in {"Title", "Heading 1"}:
        return True
    if re.search(r"[\[\]]", text):
        return False
    if item.all_bold or _is_all_caps(text):
        if text.endswith(".") and not _is_all_caps(text):
            return False
        return True
    return False


def _find_title_index(items: list[RawItem]) -> int:
    for idx, item in enumerate(items[:8]):
        if _is_title_candidate(item):
            return idx
    return -1


NON_HEADING_WORDS = {
    "and",
    "or",
    "to",
    "from",
    "date",
    "date:",
    "position",
    "position:",
    "signature:",
    "supervisor name:",
}


def _bullet_or_ordered(item: RawItem) -> tuple[str, str] | None:
    if item.source != "p":
        return None
    text = item.text
    match = re.match(r"^[•\-*–—]\s+(.+)$", text)
    if match:
        return ("bullet", match.group(1).strip())
    match = re.match(r"^\(([a-z])\)\s+(.+)$", text, re.IGNORECASE)
    if match:
        return ("ordered", match.group(2).strip())
    if item.style and item.style.lower() == "list paragraph":
        return ("bullet", text)
    return None


def _split_numbered_heading(text: str) -> tuple[str, str] | None:
    match = re.match(r"^(\d+)\.\s+(.+)$", text)
    if not match:
        return None
    body = match.group(2).strip()
    if ": " in body:
        label, rest = body.split(": ", 1)
        if len(label) <= 80 and rest:
            return (f"{match.group(1)}. {label}:", rest.strip())
    return (text, "")


def convert_items_to_blocks(items: list[RawItem], fallback_title: str) -> list[dict[str, Any]]:
    title_index = _find_title_index(items)
    # Some documents open with a long introductory paragraph before the title.
    # Hoist the title above such lead-ins so the document starts with its H1.
    if title_index > 0 and all(
        item.source == "p" and len(item.text) > 120
        for item in items[:title_index]
    ):
        items = [items[title_index]] + items[:title_index] + items[title_index + 1 :]
        title_index = 0
    blocks: list[dict[str, Any]] = []
    pending_list_kind: str | None = None
    pending_list_items: list[str] = []

    def flush_list() -> None:
        nonlocal pending_list_kind, pending_list_items
        if pending_list_kind and pending_list_items:
            blocks.append(list_block(pending_list_kind, pending_list_items))
        pending_list_kind = None
        pending_list_items = []

    def add_block(block: dict[str, Any]) -> None:
        flush_list()
        blocks.append(block)

    for idx, item in enumerate(items):
        text = item.text
        if not text:
            continue

        if idx == title_index:
            add_block(heading_block(text.rstrip(":").strip(), 1))
            continue

        list_info = _bullet_or_ordered(item)
        if list_info is not None:
            kind, item_text = list_info
            if not item_text:
                continue
            if pending_list_kind is not None and pending_list_kind != kind:
                flush_list()
            pending_list_kind = kind
            # Repeated placeholder-only bullets collapse to one item; filling a
            # single field should not duplicate the same text many times.
            if _is_placeholder_only(item_text) and item_text in pending_list_items:
                continue
            pending_list_items.append(item_text)
            continue

        if item.source != "p":
            add_block(paragraph_block(text))
            continue

        if item.style and item.style.lower().startswith("heading"):
            digits = re.findall(r"\d+", item.style)
            level = int(digits[0]) if digits else 2
            add_block(heading_block(text, level))
            continue
        if item.style == "Title":
            add_block(heading_block(text, 1))
            continue

        numbered = _split_numbered_heading(text)
        if numbered is not None:
            label, rest = numbered
            # Whole numbered lines that read like sentences are left as body
            # paragraphs unless they contain a short label before a colon.
            if rest:
                add_block(heading_block(label, 2))
                if rest:
                    add_block(paragraph_block(rest))
                continue
            if len(text) <= 100 and not text.endswith("."):
                add_block(heading_block(text, 2))
                continue

        lowered = text.lower().strip()
        if (
            "___" not in text
            and lowered not in NON_HEADING_WORDS
            and len(text) <= 140
            and not text.startswith(("Dear ", "To "))
            and not _is_placeholder_only(text)
        ):
            if _is_all_caps(text):
                roman_section = bool(re.match(r"^[IVX]+\.\s+", text))
                if not text.endswith(".") or (
                    roman_section and len(text) <= 70
                ):
                    level = (
                        3
                        if (text.endswith("?") or (item.all_bold and len(text) > 95))
                        else 2
                    )
                    add_block(heading_block(text, level))
                    continue
            if (
                item.all_bold
                and len(_letters_only(text)) >= 4
                and len(text) <= 100
                and not text.endswith((".", ",", ";"))
                and not text.lower().startswith("dear ")
                and not re.match(r"^\d+\s*:", text)
            ):
                level = 3 if text.endswith("?") else 2
                add_block(heading_block(text, level))
                continue

        add_block(paragraph_block(text))

    flush_list()

    if not any(
        block.get("type") == "heading"
        and block.get("attrs", {}).get("level") == 1
        for block in blocks
    ):
        blocks.insert(0, heading_block(fallback_title, 1))
    if not blocks:
        blocks = [heading_block(fallback_title, 1), paragraph_block("")]
    return blocks


# ---------------------------------------------------------------------------
# Metadata / fields / validation
# ---------------------------------------------------------------------------


def _cap_piece(piece: str) -> str:
    if piece.upper() in ACRONYMS:
        return piece.upper()
    if not piece:
        return piece
    return piece[:1].upper() + piece[1:].lower()


def _smart_title_word(word: str, is_first: bool, is_last: bool) -> str:
    match = re.match(r"^([^\w]*)(.*?)([^\w]*)$", word)
    if not match:
        return word
    pre, core, post = match.groups()
    if not core:
        return word
    if core.upper() in ACRONYMS:
        return pre + core.upper() + post
    pieces = re.split(r"([\-/])", core)
    capped_pieces: list[str] = []
    for piece in pieces:
        if piece in {"-", "/"}:
            capped_pieces.append(piece)
            continue
        sub_parts = piece.split("'")
        sub_out: list[str] = []
        for index, sub in enumerate(sub_parts):
            if index > 0 and sub.lower() in {"s", "t", "re", "ve", "ll", "d"}:
                sub_out.append(sub.lower())
            else:
                sub_out.append(_cap_piece(sub))
        capped = "'".join(sub_out)
        if (
            not is_first
            and not is_last
            and capped.lower() in SMALL_WORDS
            and "-" not in piece
        ):
            capped = capped.lower()
        capped_pieces.append(capped)
    return pre + "".join(capped_pieces) + post


def smart_title(text: str) -> str:
    words = normalize_ws(text).split(" ")
    if not words:
        return text
    out = []
    for idx, word in enumerate(words):
        out.append(_smart_title_word(word, idx == 0, idx == len(words) - 1))
    return " ".join(out)


def clean_document_name(filename: str) -> str:
    stem = Path(filename).stem
    stem = normalize_ws(stem)
    # Strip trailing bracketed source tags such as (TR), (TOPREG SME).
    while True:
        updated = re.sub(
            r"\s*\(\s*(?:TR|TOPREG(?:\s+SME)?)\s*\)\s*$",
            "",
            stem,
            flags=re.IGNORECASE,
        )
        updated = normalize_ws(updated)
        if updated == stem:
            break
        stem = updated
    override = NAME_OVERRIDES.get(stem.upper())
    if override:
        return override
    return smart_title(stem)


def slugify(text: str) -> str:
    text = text.replace("’", "").replace("'", "").replace("&", " and ")
    slug = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")
    return slug or "template"


def unique_slug(base: str, used: set[str]) -> str:
    base = base[:76].rstrip("-")
    slug = base
    counter = 2
    while slug in used:
        suffix = f"-{counter}"
        slug = base[: 76 - len(suffix)].rstrip("-") + suffix
        counter += 1
    used.add(slug)
    return slug


def description_for(category: str, name: str, folder: str) -> str:
    lower_name = name.lower()
    if category == "Growth & Strategy":
        if "detailed" in lower_name:
            return (
                "A four-quarter growth plan covering objectives, key results, "
                "tactics/action items and timelines."
            )
        return (
            "A fillable yearly strategic planning worksheet for capturing your "
            "mission, focus, objectives, actions and quarterly performance indicators."
        )
    if category == "Company Policies":
        return (
            f"Ready-to-edit company policy template for {lower_name}, covering "
            "purpose, scope, responsibilities and enforcement."
        )
    if category == "Legal & Contracts":
        return (
            f"Editable {lower_name} template with fillable placeholders for parties, "
            "terms and signatures."
        )
    if category == "HR Letters & Forms":
        return f"Ready-to-use HR template for {lower_name} with fillable placeholders."
    if category == "Employment Documents":
        if "one year company strategic plan" in lower_name:
            return (
                "A one-year strategic plan worksheet covering mission, strategic "
                "focus, objectives, actions and quarterly performance indicators."
            )
        return f"Editable employment document template for {lower_name}."
    if category == "Recruitment":
        return f"Recruitment template for {lower_name}."
    return f"Editable template for {lower_name}."


def collect_placeholder_keys(blocks: list[dict[str, Any]]) -> list[str]:
    keys: list[str] = []

    def visit(node: Any) -> None:
        if isinstance(node, list):
            for item in node:
                visit(item)
        elif isinstance(node, dict):
            if node.get("type") == "text":
                for match in FIELD_RE.finditer(str(node.get("text", ""))):
                    key = match.group(1)
                    if key not in keys:
                        keys.append(key)
            for child in node.get("content", []) or []:
                visit(child)

    visit(blocks)
    return keys


LABEL_OVERRIDES = {
    "company_name": "Company Name",
    "company_address": "Company Address",
    "company_ref_no": "Company Reference Number",
    "employee_name": "Employee Name",
    "employee_first_name": "Employee First Name",
    "employee_address": "Employee Address",
    "employee_position": "Employee Position",
    "date_of_joining": "Date of Joining",
    "resumption_date": "Resumption Date",
    "probation_end_date": "Probation End Date",
    "immediate_start": "Immediate Start",
    "hr_contact_information": "HR Contact Information",
    "company_representative_name": "Company Representative Name",
    "supplier_business_description": "Supplier's Business Description",
    "goods_services_description": "Goods / Services Description",
    "goods_description": "Goods / Services Description",
    "goods_quantity": "Goods / Services Quantity",
    "total_amount_ngn": "Total Amount (Naira)",
    "amount_in_numbers": "Amount in Numbers",
    "amount_in_words": "Amount in Words",
    "payment_term_days": "Payment Term (Days)",
    "ip_ownership_terms": "IP Ownership Terms",
    "ip_licensing_terms": "IP Licensing Terms",
    "working_hours": "Working Hours per Month",
    "employee_benefits": "Employee Benefits",
    "suspension_reasons": "Suspension Reasons",
    "suspension_pay_status": "Suspension Pay Status",
    "suspension_instructions": "Suspension Instructions",
    "performance_issues": "Performance Issues",
    "support_resources": "Support Resources",
    "improvement_actions": "Improvement Actions",
    "improvement_period": "Improvement Period",
    "improvement_timeframe": "Improvement Timeframe",
    "issue_summary": "Issue Summary",
    "specific_issues": "Specific Issues / Concerns",
    "issue_details": "Issue Details",
    "misconduct_details": "Misconduct Details",
    "termination_reason": "Reason for Termination",
    "review_frequency": "Review Frequency",
    "pay_period": "Pay Period (Year / Month / Week)",
    "probation_period": "Probation Period",
    "lunch_duration": "Lunch Duration",
    "lunch_window": "Lunch Window",
    "non_compete_period": "Non-Compete Period",
    "confidentiality_period": "Confidentiality Period",
    "royalty_fee_percentage": "Royalty Fee Percentage",
    "marketing_fee_percentage": "Marketing Fee Percentage",
    "initial_franchise_fee": "Initial Franchise Fee",
    "franchisor_address": "Franchisor Address",
    "franchisee_address": "Franchisee Address",
    "partner_1_address": "Partner 1 Address",
    "partner_2_address": "Partner 2 Address",
    "partner_1_contribution": "Partner 1 Contribution",
    "partner_2_contribution": "Partner 2 Contribution",
    "party_a_address": "Party A Address",
    "party_b_address": "Party B Address",
    "seller_address": "Seller Address",
    "supplier_address": "Supplier Address",
    "buyer_address": "Buyer Address",
    "payment_schedule": "Payment Schedule",
    "deposit_amount": "Deposit Amount",
    "final_payment_details": "Final Payment & Date",
    "inspection_days": "Inspection Period (Days)",
    "material_breach_definition": "Material Breach Definition",
    "cure_period": "Cure Period",
    "price_amount": "Price / Amount",
    "delivery_address": "Delivery Address",
    "delivery_date": "Delivery Date",
    "delivery_location": "Delivery Location",
    "payment_method": "Payment Method",
    "notice_period": "Notice Period",
    "relevant_software": "Relevant Software / Tool",
    "job_descriptions": "Job Descriptions",
    "designation_department": "Designation / Department",
    "position_to_report_to": "Position to Report To",
    "total_amount": "Total Amount",
    "amount": "Amount",
    "salary_amount": "Salary Amount",
    "work_days": "Work Days",
    "resumption_time": "Resumption Time",
    "closing_time": "Closing Time",
    "interview_time": "Interview Time",
    "interview_location": "Interview Location",
    "candidate_names": "Candidate Full Names",
    "id": "ID",
    "country": "Country",
}

NUMBER_KEYS = {
    "year",
    "number",
    "insert_number",
    "insert_percentage",
    "royalty_fee_percentage",
    "marketing_fee_percentage",
    "number_of_months",
    "number_of_days",
    "inspection_days",
    "worked_days",
    "non_compete_period",
    "confidentiality_period",
    "payment_term_days",
}


def label_for_key(key: str) -> str:
    if key in LABEL_OVERRIDES:
        return LABEL_OVERRIDES[key]
    words = key.split("_")
    out: list[str] = []
    for word in words:
        lower = word.lower()
        if lower in {"hr", "ip", "nda", "id", "ngn"}:
            out.append(lower.upper())
        else:
            out.append(word.capitalize())
    label = " ".join(out)
    label = re.sub(r"\bQ1 Q2\b", "Q1 - Q2", label)
    label = re.sub(r"\bQ3 Q4\b", "Q3 - Q4", label)
    return label


STRING_KEYS = {"contact_number", "work_days"}


def kind_for_key(key: str) -> str:
    if key in STRING_KEYS:
        return "string"
    if key in NUMBER_KEYS:
        return "number"
    if key.endswith(("_number", "_percentage", "_count")):
        return "number"
    return "string"


def build_fields(blocks: list[dict[str, Any]]) -> list[dict[str, Any]]:
    fields: list[dict[str, Any]] = []
    for key in collect_placeholder_keys(blocks):
        fields.append(
            {
                "key": key,
                "label": label_for_key(key),
                "kind": kind_for_key(key),
                "required": False,
                "placeholder": "",
                "default": "",
            }
        )
    return fields


def doc(blocks: list[dict[str, Any]]) -> dict[str, Any]:
    return {"type": "doc", "content": blocks}


def _bullets(*items: str) -> dict[str, Any]:
    return {
        "type": "bulletList",
        "content": [
            {"type": "listItem", "content": [paragraph_block(item)]}
            for item in items
        ],
    }


# ---------------------------------------------------------------------------
# Hand-structured Growth Plan templates (PDF sources + the matching DOCX)
# ---------------------------------------------------------------------------


def build_detailed_growth_plan_blocks() -> list[dict[str, Any]]:
    objectives: list[tuple[str, list[str], list[str]]] = [
        (
            "Increase brand awareness among target audience",
            [
                "Revamp/rebrand social media accounts",
                "Increase social media engagements",
                "Post informative videos about your brand and service",
            ],
            [
                "Launch targeted online advertising campaigns",
                "Leverage influencer partnerships to reach a wider audience",
                "Develop and distribute valuable content through partnered social media channels",
            ],
        ),
        (
            "Generate leads and increase sales",
            [
                "Increase in qualified leads",
                "Increase in sales revenue",
            ],
            [
                "Implement a lead generation strategy, including targeted online ads, email marketing, and content marketing",
                "Build a referral program to incentivize customers to refer new business",
                "Offer limited-time promotions to encourage sales",
                "Improve the sales process with adequate customer relationship management",
            ],
        ),
        (
            "Expand distribution channels",
            [
                "Launch new product lines",
                "Increase in distribution partnerships",
            ],
            [
                "Research and identify potential new distribution partners",
                "Attend industry trade shows and events to build relationships with distributors",
                "Develop new products that complement existing offerings",
                "Offer promotions to incentivize distribution partners to promote new products",
            ],
        ),
        (
            "Improve customer retention and loyalty",
            [
                "Increase in repeat customers",
                "Increase in customer satisfaction ratings",
            ],
            [
                "Build a customer loyalty program that rewards repeat business",
                "Collect and analyze customer feedback to improve products and services",
                "Offer personalized communication to customers through email and social media channels",
                "Provide exceptional customer service through multiple channels (phone, email, chat)",
            ],
        ),
    ]

    blocks: list[dict[str, Any]] = [
        heading_block("Detailed Improvement Growth Plan", 1),
        paragraph_block("Company: {{company_name}} | Year: {{year}}"),
    ]
    for index, (title, key_results, tactics) in enumerate(objectives, start=1):
        blocks.append(heading_block(f"{index}. {title}", 2))
        blocks.append(heading_block("Key Results", 3))
        blocks.append(_bullets(*key_results))
        blocks.append(heading_block("Tactics / Action Items", 3))
        blocks.append(_bullets(*tactics))
        blocks.append(heading_block("Timeline", 3))
        blocks.append(paragraph_block("Q1 - Q4"))
    return blocks


SELF_SHEET_SECTIONS: list[tuple[str, str]] = [
    ("Increase brand awareness among target audience", "brand_awareness"),
    ("Generate leads and increase sales", "lead_generation"),
    ("Expand distribution or affiliate sales agent channels", "distribution"),
    ("Improve customer retention and loyalty", "retention"),
]


def build_self_sheet_blocks(title: str = "Yearly Strategic Plan") -> list[dict[str, Any]]:
    blocks: list[dict[str, Any]] = [
        heading_block(title, 1),
        paragraph_block("{{company_name}} Strategic Plan for {{year}}"),
        heading_block("Mission", 2),
        paragraph_block("{{mission}}"),
        heading_block("{{year}} Strategic Focus", 2),
        paragraph_block("{{strategic_focus}}"),
    ]
    for objective, prefix in SELF_SHEET_SECTIONS:
        blocks.append(heading_block(objective, 2))
        blocks.append(heading_block("Actions to Take", 3))
        blocks.append(paragraph_block("{{" + prefix + "_actions}}"))
        blocks.append(heading_block("Performance Indicators", 3))
        blocks.append(paragraph_block("Q1 - Q2: {{" + prefix + "_q1_q2}}"))
        blocks.append(paragraph_block("Q3 - Q4: {{" + prefix + "_q3_q4}}"))
    return blocks


# ---------------------------------------------------------------------------
# Row assembly / validation
# ---------------------------------------------------------------------------


def make_row(
    name: str,
    slug: str,
    description: str,
    category: str,
    icon: str,
    blocks: list[dict[str, Any]],
) -> dict[str, Any]:
    structure = doc(blocks)
    fields = build_fields(blocks)
    return {
        "id": str(uuid.uuid5(uuid.NAMESPACE_URL, f"docsdrafter-template:{slug}")),
        "slug": slug,
        "name": name,
        "description": description,
        "category": category,
        "icon": icon,
        "is_builtin": True,
        "structure": structure,
        "fields": fields,
    }


def prefixed_slug(prefix: str, name: str) -> str:
    name_slug = slugify(name)
    if name_slug.startswith(prefix + "-"):
        return name_slug
    return f"{prefix}-{name_slug}"


def build_docx_row(path: Path, folder: str, prefix: str, used_slugs: set[str]) -> dict[str, Any]:
    category, icon, _ = FOLDER_META_BY_FOLDER[folder]
    name = clean_document_name(path.name)
    slug = unique_slug(prefixed_slug(prefix, name), used_slugs)
    lower_name = path.name.lower()
    if "one year company strategic plan" in lower_name:
        blocks = build_self_sheet_blocks("One Year Company Strategic Plan")
    else:
        items = extract_docx_items(path)
        blocks = convert_items_to_blocks(items, name)
    description = description_for(category, name, folder)
    return make_row(name, slug, description, category, icon, blocks)


FOLDER_META_BY_FOLDER = {
    folder: (category, icon, prefix)
    for folder, category, icon, prefix in FOLDER_META
}


def build_pdf_row(
    path: Path, folder: str, prefix: str, used_slugs: set[str]
) -> dict[str, Any] | None:
    category, icon, _ = FOLDER_META_BY_FOLDER[folder]
    upper = path.name.upper()
    if "DETAILED GROWTH PLAN" in upper:
        name = "Detailed Improvement Growth Plan"
        blocks = build_detailed_growth_plan_blocks()
    elif "GROWTH PLAN SELF SHEET" in upper:
        name = "Yearly Strategic Plan (Self Sheet)"
        blocks = build_self_sheet_blocks("Yearly Strategic Plan")
    else:
        return None
    slug = unique_slug(prefixed_slug(prefix, name), used_slugs)
    description = description_for(category, name, folder)
    return make_row(name, slug, description, category, icon, blocks)


def validate_row(row: dict[str, Any]) -> None:
    structure = row["structure"]
    parse_content(structure)

    empty_texts: list[str] = []

    def check_empty(node: Any, path: str = "doc") -> None:
        if isinstance(node, list):
            for index, child in enumerate(node):
                check_empty(child, f"{path}[{index}]")
        elif isinstance(node, dict):
            if node.get("type") == "text" and not str(node.get("text", "")):
                empty_texts.append(path)
            for child in node.get("content", []) or []:
                check_empty(child, path)

    check_empty(structure)
    if empty_texts:
        raise ValueError(f"empty text nodes: {empty_texts[:5]}")

    keys = collect_placeholder_keys(structure["content"])
    field_keys = [field["key"] for field in row["fields"]]
    if keys != field_keys:
        raise ValueError(
            f"placeholder/field mismatch: placeholders={keys} fields={field_keys}"
        )
    if not row["name"] or not row["slug"] or not row["structure"]["content"]:
        raise ValueError("template metadata/structure is incomplete")
    if len(row["slug"]) > 80:
        raise ValueError(f"slug too long: {row['slug']}")
    if len(row["name"]) > 160:
        raise ValueError(f"name too long: {row['name']}")


def convert_all(source: Path) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    used_slugs: set[str] = set()
    category_order = {
        category: index for index, (_, category, _, _) in enumerate(FOLDER_META)
    }
    for folder, category, icon, prefix in FOLDER_META:
        folder_path = source / folder
        if not folder_path.exists():
            print(f"WARN missing folder: {folder_path}")
            continue
        paths = sorted(
            (p for p in folder_path.iterdir() if p.is_file()),
            key=lambda p: p.name.lower(),
        )
        for path in paths:
            suffix = path.suffix.lower()
            if suffix == ".docx":
                if path.name.startswith("~$"):
                    continue
                row = build_docx_row(path, folder, prefix, used_slugs)
            elif suffix == ".pdf":
                row = build_pdf_row(path, folder, prefix, used_slugs)
                if row is None:
                    print(f"WARN unsupported PDF skipped: {path.name}")
                    continue
            else:
                print(f"WARN unsupported file skipped: {path.name}")
                continue
            validate_row(row)
            rows.append(row)
    rows.sort(key=lambda r: (category_order.get(r["category"], 99), r["name"].lower()))
    return rows


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE)
    parser.add_argument("--out", type=Path, default=OUT_PATH)
    args = parser.parse_args()

    if not args.source.exists():
        print(f"Source folder not found: {args.source}")
        return 1

    rows = convert_all(args.source)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    with open(args.out, "w", encoding="utf-8") as handle:
        json.dump(rows, handle, ensure_ascii=False, indent=2)

    print(f"Wrote {len(rows)} templates to {args.out}")
    counts: dict[str, int] = {}
    for row in rows:
        counts[row["category"]] = counts.get(row["category"], 0) + 1
        print(
            f"OK  {row['category']:<22} {row['name']:<58} "
            f"fields={len(row['fields']):>2} blocks={len(row['structure']['content']):>3} "
            f"slug={row['slug']}"
        )
    print("Category totals:", counts)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
