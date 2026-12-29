"""Assessment probes (set 2): residual permission, integration, branding and audit checks.

Each test asserts the behaviour required by the PRD. A failing test is
executed evidence of a confirmed defect or gap. Run against the current
working tree with the normal pytest fixture (SQLite, inline tasks, local
storage, mock AI).
"""

from __future__ import annotations

import base64
import io
import zipfile

from fastapi.testclient import TestClient

from app.db import SessionLocal
from app.models import Company, User
from tests.conftest import csrf_headers, register

TINY_PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
)


def _csrf(c: TestClient) -> dict[str, str]:
    return csrf_headers(c)


def _login(c: TestClient, email: str, password: str = "Password123!") -> dict[str, str]:
    r = c.post("/api/auth/login", headers=_csrf(c), json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    return _csrf(c)


def _member(c: TestClient, csrf: dict[str, str], email: str, role: str) -> dict:
    r = c.post(
        "/api/company/users",
        headers=csrf,
        json={"email": email, "name": "Member", "password": "Password123!", "role": role},
    )
    assert r.status_code == 201, r.text
    return r.json()


def _upload(
    c: TestClient,
    csrf: dict[str, str],
    *,
    access_level: str = "restricted",
    employee_id: str | None = None,
    name: str = "doc.pdf",
) -> str:
    data = {"access_level": access_level}
    if employee_id:
        data["employee_id"] = employee_id
    r = c.post(
        "/api/repository/files/upload",
        headers=csrf,
        data=data,
        files={"files": (name, b"%PDF-1.4\nassessment file body\n%%EOF\n", "application/pdf")},
    )
    assert r.status_code == 201, r.text
    return r.json()[0]["id"]


def _employee(c: TestClient, csrf: dict[str, str], **overrides) -> dict:
    payload = {
        "employeeCode": "EMP-001",
        "firstName": "Ada",
        "lastName": "Lovelace",
        "email": "ada@example.com",
        "jobTitle": "Engineer",
        "salary": 123456,
        "notes": "PRIVATE NOTE",
    }
    payload.update(overrides)
    r = c.post("/api/employees", headers=csrf, json=payload)
    assert r.status_code == 201, r.text
    return r.json()


# ---------------------------------------------------------------------------
# FR-068/069: download permissions
# ---------------------------------------------------------------------------


def test_probe_view_only_permission_allows_metadata_but_blocks_download(client: TestClient) -> None:
    """can_view=True/can_download=False must allow metadata view and block download."""
    register(client, email="p2-view@example.com", company_name="View Co")
    csrf = _csrf(client)
    _member(client, csrf, "viewer@example.com", "employee")
    file_id = _upload(client, csrf, access_level="restricted")
    r = client.put(
        f"/api/repository/files/{file_id}/permissions",
        headers=csrf,
        json=[{"role": "employee", "can_view": True, "can_download": False}],
    )
    assert r.status_code == 200, r.text

    _login(client, "viewer@example.com")
    meta = client.get(f"/api/repository/files/{file_id}")
    assert meta.status_code == 200, f"view-only permission cannot read metadata: {meta.status_code}"
    dl = client.get(f"/api/repository/files/{file_id}/download")
    assert dl.status_code == 403, f"can_download=False bypassed: download returned {dl.status_code}"


def test_probe_company_level_file_respects_can_download_false(client: TestClient) -> None:
    """An explicit employee-role can_download=False must restrict company-level files."""
    register(client, email="p2-co@example.com", company_name="Company File Co")
    csrf = _csrf(client)
    _member(client, csrf, "cofile@example.com", "employee")
    file_id = _upload(client, csrf, access_level="company")
    r = client.put(
        f"/api/repository/files/{file_id}/permissions",
        headers=csrf,
        json=[{"role": "employee", "can_view": True, "can_download": False}],
    )
    assert r.status_code == 200, r.text

    _login(client, "cofile@example.com")
    dl = client.get(f"/api/repository/files/{file_id}/download")
    assert dl.status_code == 403, (
        f"explicit can_download=False ignored for company-level file: download returned {dl.status_code}"
    )


def test_probe_employee_level_file_respects_can_download_false(client: TestClient) -> None:
    """Even the linked employee must respect an explicit can_download=False."""
    register(client, email="p2-emp@example.com", company_name="Employee File Co")
    csrf = _csrf(client)
    member = _member(client, csrf, "ownfile@example.com", "employee")
    emp = _employee(client, csrf, userId=member["id"])
    file_id = _upload(client, csrf, access_level="employee", employee_id=emp["id"])
    r = client.put(
        f"/api/repository/files/{file_id}/permissions",
        headers=csrf,
        json=[{"role": "employee", "can_view": True, "can_download": False}],
    )
    assert r.status_code == 200, r.text

    _login(client, "ownfile@example.com")
    dl = client.get(f"/api/repository/files/{file_id}/download")
    assert dl.status_code == 403, (
        f"explicit can_download=False ignored for employee-level file: download returned {dl.status_code}"
    )


def test_probe_share_can_download_false_is_enforced(client: TestClient) -> None:
    """A share created with can_download=False must not permit downloads."""
    register(client, email="p2-share@example.com", company_name="Share Co")
    csrf = _csrf(client)
    member = _member(client, csrf, "sharee@example.com", "employee")
    file_id = _upload(client, csrf, access_level="restricted")
    r = client.post(
        f"/api/repository/files/{file_id}/share",
        headers=csrf,
        json={"shared_with_user_id": member["id"], "can_download": False},
    )
    assert r.status_code == 201, r.text

    _login(client, "sharee@example.com")
    dl = client.get(f"/api/repository/files/{file_id}/download")
    assert dl.status_code == 403, (
        f"share can_download=False bypassed: download returned {dl.status_code}"
    )


# ---------------------------------------------------------------------------
# Employee <-> user link / recruiter CV access / employee personnel file
# ---------------------------------------------------------------------------


def test_probe_patch_employee_rejects_foreign_user_link(client: TestClient) -> None:
    """FR-022 / FR-008: PATCH employee must not link a user from another company."""
    register(client, email="p2-alpha@example.com", company_name="Link Alpha")
    foreign = client.get("/api/auth/me").json()["id"]

    register(client, email="p2-beta@example.com", company_name="Link Beta")
    csrf = _csrf(client)
    emp = _employee(client, csrf, employeeCode="B-1", email="b1@example.com")
    res = client.patch(
        f"/api/employees/{emp['id']}",
        headers=csrf,
        json={"userId": foreign},
    )
    assert res.status_code in (400, 404, 422), (
        f"foreign user linked to employee via PATCH: {res.status_code} {res.text[:160]}"
    )


def test_probe_recruiter_can_access_application_cv(client: TestClient) -> None:
    """Recruitment <-> Repository: recruiters must be able to open applicant CVs."""
    register(client, email="p2-rec@example.com", company_name="Recruit Repo Co")
    csrf = _csrf(client)
    _member(client, csrf, "recteam@example.com", "recruiter")

    job = client.post(
        "/api/recruitment/jobs", headers=csrf, json={"title": "Backend Engineer", "status": "open"}
    )
    assert job.status_code == 201, job.text
    job_id = job.json()["id"]
    pub = client.post(f"/api/recruitment/jobs/{job_id}/publish", headers=csrf)
    assert pub.status_code == 200, pub.text
    job_slug = pub.json()["slug"]

    with SessionLocal() as db:
        admin = db.query(User).filter(User.email == "p2-rec@example.com").one()
        company_slug = db.get(Company, admin.company_id).slug

    applied = client.post(
        f"/api/careers/{company_slug}/jobs/{job_slug}/apply",
        data={"full_name": "Cv Applicant", "email": "cv@applicant.example", "phone": "123"},
        files={"cv": ("cv.pdf", b"%PDF-1.4\ncandidate cv\n%%EOF\n", "application/pdf")},
    )
    assert applied.status_code == 201, applied.text

    rec_csrf = _login(client, "recteam@example.com")
    apps = client.get("/api/recruitment/applications", headers=rec_csrf)
    assert apps.status_code == 200, apps.text
    app = next(a for a in apps.json() if a["candidate_email"] == "cv@applicant.example")
    cv_file_id = app.get("cv_file_id")
    assert cv_file_id, "application has no CV file id"

    meta = client.get(f"/api/repository/files/{cv_file_id}", headers=rec_csrf)
    assert meta.status_code == 200, f"recruiter cannot view applicant CV metadata: {meta.status_code}"
    dl = client.get(f"/api/repository/files/{cv_file_id}/download", headers=rec_csrf)
    assert dl.status_code == 200, f"recruiter cannot download applicant CV: {dl.status_code}"


def test_probe_employee_documents_include_repository_uploads(client: TestClient) -> None:
    """FR-019/FR-064: the employee personnel file shows repository uploads for the employee."""
    register(client, email="p2-docs@example.com", company_name="Personnel File Co")
    csrf = _csrf(client)
    emp = _employee(client, csrf)
    file_id = _upload(client, csrf, access_level="employee", employee_id=emp["id"], name="contract.pdf")
    docs = client.get(f"/api/employees/{emp['id']}/documents", headers=csrf)
    assert docs.status_code == 200, docs.text
    ids = {d.get("id") for d in docs.json()}
    assert file_id in ids, f"repository upload missing from employee documents: {docs.json()}"


# ---------------------------------------------------------------------------
# FR-079: template auto-population; FR-090: template letterhead (API contract)
# ---------------------------------------------------------------------------


def test_probe_template_populates_employee_information(client: TestClient) -> None:
    """FR-079: HR templates auto-populate employee information when linked to an employee."""
    register(client, email="p2-pop@example.com", company_name="Populate Co")
    csrf = _csrf(client)
    emp = _employee(
        client, csrf, firstName="Grace", lastName="Hopper", email="grace@example.com", jobTitle="Admiral"
    )
    tpl = client.post(
        "/api/templates",
        headers=csrf,
        json={
            "name": "Appointment Letter",
            "category": "HR",
            "structure": {
                "type": "doc",
                "content": [
                    {
                        "type": "paragraph",
                        "content": [
                            {
                                "type": "text",
                                "text": "{{employee_name}} - {{job_title}} - {{email}}",
                            }
                        ],
                    }
                ],
            },
        },
    )
    assert tpl.status_code == 201, tpl.text
    doc = client.post(
        "/api/documents",
        headers=csrf,
        json={"templateId": tpl.json()["id"], "employeeId": emp["id"], "title": ""},
    )
    assert doc.status_code == 201, doc.text
    text = str(doc.json().get("content"))
    assert "Grace" in text and "Admiral" in text, (
        f"employee data not auto-populated into template: {text[:240]}"
    )


def test_probe_template_patch_accepts_camel_case_letterhead(client: TestClient) -> None:
    """NFR-029: request casing must be consistent with the camelCase API convention."""
    register(client, email="p2-case@example.com", company_name="Case Co")
    csrf = _csrf(client)
    lh = client.post(
        "/api/company/branding/letterheads", headers=csrf, json={"name": "Case LH"}
    )
    assert lh.status_code == 201, lh.text
    tpl = client.post(
        "/api/templates",
        headers=csrf,
        json={
            "name": "Case Template",
            "category": "HR",
            "structure": {"type": "doc", "content": [{"type": "paragraph", "content": [{"type": "text", "text": "x"}]}]},
        },
    )
    assert tpl.status_code == 201, tpl.text
    patched = client.patch(
        f"/api/templates/{tpl.json()['id']}",
        headers=csrf,
        json={"letterheadId": lh.json()["id"]},
    )
    assert patched.status_code == 200
    body = patched.json()
    assert (body.get("letterheadId") or body.get("letterhead_id")) == lh.json()["id"], (
        f"camelCase letterheadId silently ignored: {body}"
    )


# ---------------------------------------------------------------------------
# FR-071: generated documents registered in repository
# ---------------------------------------------------------------------------


def test_probe_repository_exposes_generated_document_registration(client: TestClient) -> None:
    """FR-071/FR-082: generated documents can be registered/stored in the repository."""
    register(client, email="p2-reg@example.com", company_name="Register Co")
    paths = list(client.get("/openapi.json").json()["paths"].keys())
    assert any("repository" in p.lower() and "document" in p.lower() for p in paths), (
        "no API route exists to register generated documents in the repository"
    )


# ---------------------------------------------------------------------------
# FR-105: notification read state
# ---------------------------------------------------------------------------


def test_probe_notifications_support_mark_as_read(client: TestClient) -> None:
    """FR-105: users can mark notifications as read."""
    paths = list(client.get("/openapi.json").json()["paths"].keys())
    notification_paths = [p for p in paths if "notification" in p.lower()]
    assert any(("read" in p.lower()) or ("mark" in p.lower()) for p in notification_paths), (
        f"no mark-as-read endpoint among notification routes: {notification_paths}"
    )


# ---------------------------------------------------------------------------
# FR-119/FR-123: audit coverage of sensitive actions
# ---------------------------------------------------------------------------


def test_probe_audit_records_updates_permission_changes_and_downloads(client: TestClient) -> None:
    """FR-119/FR-123: employee changes, permission changes and document access are audited."""
    register(client, email="p2-audit@example.com", company_name="Audit Coverage Co")
    csrf = _csrf(client)
    emp = _employee(client, csrf)
    file_id = _upload(client, csrf, access_level="restricted")

    upd = client.patch(f"/api/employees/{emp['id']}", headers=csrf, json={"jobTitle": "Staff Engineer"})
    assert upd.status_code == 200, upd.text
    perm = client.put(
        f"/api/repository/files/{file_id}/permissions",
        headers=csrf,
        json=[{"role": "employee", "can_view": True, "can_download": False}],
    )
    assert perm.status_code == 200, perm.text
    dl = client.get(f"/api/repository/files/{file_id}/download", headers=csrf)
    assert dl.status_code == 200, dl.status_code

    audit = client.get("/api/company/audit", headers=csrf)
    assert audit.status_code == 200, audit.text
    actions = [row["action"].lower() for row in audit.json()]
    joined = " ".join(actions)
    assert "update" in joined, f"employee update not audited: {actions}"
    assert "permission" in joined, f"permission change not audited: {actions}"
    assert "download" in joined, f"file download not audited: {actions}"


# ---------------------------------------------------------------------------
# FR-086/FR-089/FR-090/FR-091: branding and letterhead rendered in exports
# ---------------------------------------------------------------------------


def test_probe_docx_export_renders_logo_letterhead_and_colors(client: TestClient) -> None:
    """FR-086..FR-091: DOCX export must render configured logo, letterhead and colours."""
    register(client, email="p2-brand@example.com", company_name="Brand Export Co")
    csrf = _csrf(client)
    br = client.patch(
        "/api/company/branding",
        headers=csrf,
        json={
            "company_name": "Brand Export Co",
            "email": "hello@brand.example",
            "phone": "+1-555-0100",
            "primary_color": "#123456",
            "secondary_color": "#abcdef",
        },
    )
    assert br.status_code == 200, br.text
    logo = client.post(
        "/api/company/branding/logo",
        headers=csrf,
        files={"file": ("logo.png", TINY_PNG, "image/png")},
    )
    assert logo.status_code == 200, logo.text
    lh = client.post(
        "/api/company/branding/letterheads",
        headers=csrf,
        json={
            "name": "Main Letterhead",
            "is_default": True,
            "footer_text": "CONFIDENTIAL FOOTER TEXT",
            "header_layout": "logo_left",
            "show_page_numbers": True,
        },
    )
    assert lh.status_code == 201, lh.text

    doc = client.post(
        "/api/documents",
        headers=csrf,
        json={
            "title": "Brand Check Letter",
            "content": {
                "type": "doc",
                "content": [
                    {"type": "heading", "attrs": {"level": 1}, "content": [{"type": "text", "text": "Appointment"}]},
                    {"type": "paragraph", "content": [{"type": "text", "text": "Body paragraph."}]},
                ],
            },
        },
    )
    assert doc.status_code == 201, doc.text
    exp = client.post(
        f"/api/documents/{doc.json()['id']}/exports",
        headers=csrf,
        json={"format": "docx", "snapshot": True},
    )
    assert exp.status_code == 201, exp.text
    export = client.get(f"/api/exports/{exp.json()['id']}", headers=csrf)
    assert export.status_code == 200 and export.json()["status"] == "succeeded", export.text
    dl = client.get(f"/api/exports/{exp.json()['id']}/download", headers=csrf)
    assert dl.status_code == 200, dl.text

    with zipfile.ZipFile(io.BytesIO(dl.content)) as z:
        names = z.namelist()
        media = [n for n in names if n.startswith("word/media/")]
        hf_xml = "".join(
            z.read(n).decode("utf-8", "ignore")
            for n in names
            if n.startswith("word/header") or n.startswith("word/footer")
        )
        doc_xml = z.read("word/document.xml").decode("utf-8", "ignore")
    assert media, "company logo not embedded in DOCX export"
    assert "CONFIDENTIAL FOOTER TEXT" in hf_xml, "letterhead footer not rendered in DOCX header/footer"
    assert "123456" in (doc_xml + hf_xml).lower(), "configured primary colour not applied in DOCX export"
