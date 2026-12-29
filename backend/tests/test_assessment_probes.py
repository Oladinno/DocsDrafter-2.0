"""Assessment probes: targeted tests for PRD requirements not covered by the
existing suite. Each test asserts the behaviour the PRD requires; a failing
test is evidence of a confirmed gap/defect (see the assessment report).
"""

from __future__ import annotations

from fastapi.testclient import TestClient

from app.db import SessionLocal
from app.models import AuditEvent, Template
from tests.conftest import csrf_headers, register


def _csrf(client: TestClient) -> dict[str, str]:
    return csrf_headers(client)


def _create_member(
    client: TestClient, csrf: dict[str, str], email: str, role: str
) -> dict:
    r = client.post(
        "/api/company/users",
        headers=csrf,
        json={
            "email": email,
            "name": "Member",
            "password": "Password123!",
            "role": role,
        },
    )
    assert r.status_code == 201, r.text
    return r.json()


def _login(client: TestClient, email: str, password: str = "Password123!") -> dict[str, str]:
    r = client.post(
        "/api/auth/login",
        headers=_csrf(client),
        json={"email": email, "password": password},
    )
    assert r.status_code == 200, r.text
    return _csrf(client)


def _employee_payload(**overrides) -> dict:
    payload = {
        "employeeCode": "EMP-001",
        "firstName": "Ada",
        "lastName": "Lovelace",
        "email": "ada@example.com",
        "jobTitle": "Engineer",
    }
    payload.update(overrides)
    return payload


def _create_cross_tenant(client: TestClient, path: str, payload: dict) -> None:
    """POST as a second tenant; an unhandled IntegrityError propagates through
    the default TestClient (HTTP 500 in production), so capture it as evidence."""
    try:
        response = client.post(path, headers=_csrf(client), json=payload)
    except Exception as exc:  # unhandled server error -> 500
        raise AssertionError(
            f"second tenant request {path} raised unhandled server error "
            f"{type(exc).__name__}: {str(exc)[:200]}"
        ) from exc
    assert response.status_code == 201, (
        f"second tenant rejected: {response.status_code} {response.text[:200]}"
    )


# ---------------------------------------------------------------------------
# Multi-tenancy acceptance criteria (PRD 4.1)
# ---------------------------------------------------------------------------


def test_probe_departments_with_same_name_across_companies(client: TestClient) -> None:
    """AC: two companies can create departments with identical names."""
    register(client, email="a@example.com", company_name="Alpha Co")
    r_a = client.post(
        "/api/departments",
        headers=_csrf(client),
        json={"name": "Engineering", "code": "ENG"},
    )
    assert r_a.status_code == 201

    register(client, email="b@example.com", company_name="Beta Co")
    _create_cross_tenant(
        client, "/api/departments", {"name": "Engineering", "code": "ENG"}
    )


def test_probe_employees_with_same_code_and_email_across_companies(
    client: TestClient,
) -> None:
    """AC: employee codes/emails are unique per company, not globally."""
    register(client, email="a2@example.com", company_name="Gamma Co")
    r_a = client.post("/api/employees", headers=_csrf(client), json=_employee_payload())
    assert r_a.status_code == 201, r_a.text

    register(client, email="b2@example.com", company_name="Delta Co")
    _create_cross_tenant(client, "/api/employees", _employee_payload())


def test_probe_department_duplicate_within_company_still_blocked(
    client: TestClient,
) -> None:
    register(client, email="a3@example.com", company_name="Epsilon Co")
    csrf = _csrf(client)
    first = client.post(
        "/api/departments", headers=csrf, json={"name": "Finance", "code": "FIN"}
    )
    assert first.status_code == 201
    dup = client.post(
        "/api/departments", headers=csrf, json={"name": "Finance", "code": "FIN2"}
    )
    assert dup.status_code == 400


# ---------------------------------------------------------------------------
# Template / AI Drafter tenant boundaries (FR-084, FR-085)
# ---------------------------------------------------------------------------


def _create_company_template(client: TestClient, csrf: dict[str, str], marker: str) -> str:
    r = client.post(
        "/api/templates",
        headers=csrf,
        json={
            "name": "Alpha Secret Template",
            "description": "internal",
            "category": "HR",
            "structure": {
                "type": "doc",
                "content": [
                    {
                        "type": "paragraph",
                        "content": [{"type": "text", "text": f"{marker} {{{{job_title}}}}"}],
                    }
                ],
            },
        },
    )
    assert r.status_code == 201, r.text
    return r.json()["id"]


def test_probe_offer_letter_cannot_use_foreign_company_template(
    client: TestClient,
) -> None:
    """FR-085: AI/recruitment operations must respect company data boundaries."""
    register(client, email="alpha@example.com", company_name="Alpha Inc")
    csrf = _csrf(client)
    secret_template_id = _create_company_template(client, csrf, "ALPHA-SECRET-MARKER")

    register(client, email="beta@example.com", company_name="Beta Inc")
    csrf_b = _csrf(client)
    cand = client.post(
        "/api/recruitment/candidates",
        headers=csrf_b,
        json={
            "firstName": "Bob",
            "lastName": "Beta",
            "email": "bob@beta.example",
        },
    )
    assert cand.status_code == 201, cand.text
    candidate_id = cand.json()["id"]

    leaked = client.post(
        "/api/recruitment/generate-offer-letter",
        headers=csrf_b,
        json={
            "candidateId": candidate_id,
            "templateId": secret_template_id,
            "salary": 1000,
            "startDate": "2027-01-01",
            "jobTitle": "Engineer",
        },
    )
    assert leaked.status_code == 404, (
        f"foreign template accepted: {leaked.status_code}; content="
        f"{str(leaked.json().get('content'))[:200]}"
    )


def test_probe_template_cannot_reference_foreign_letterhead(
    client: TestClient,
) -> None:
    """FR-084/FR-092: template templates/letterheads stay tenant-scoped."""
    register(client, email="alpha2@example.com", company_name="Alpha Two")
    csrf = _csrf(client)
    lh = client.post(
        "/api/company/branding/letterheads",
        headers=csrf,
        json={"name": "Alpha Letterhead"},
    )
    assert lh.status_code == 201, lh.text
    foreign_lh_id = lh.json()["id"]

    register(client, email="beta2@example.com", company_name="Beta Two")
    csrf_b = _csrf(client)
    tpl = _create_company_template(client, csrf_b, "BETA")
    patched = client.patch(
        f"/api/templates/{tpl}",
        headers=csrf_b,
        json={"letterhead_id": foreign_lh_id},
    )
    assert patched.status_code in (400, 404, 422), "foreign letterhead id accepted"
    with SessionLocal() as db:
        row = db.get(Template, tpl)
        assert row is not None and row.letterhead_id is None


# ---------------------------------------------------------------------------
# Employee data confidentiality (PRD 3, FR-021, FR-093..095)
# ---------------------------------------------------------------------------


def test_probe_employee_role_cannot_read_salary_or_private_notes(
    client: TestClient,
) -> None:
    register(client, email="boss@example.com", company_name="Confidential Co")
    csrf = _csrf(client)
    emp = client.post(
        "/api/employees",
        headers=csrf,
        json=_employee_payload(
            employeeCode="C-1",
            email="worker@example.com",
            salary=250000,
            notes="PRIVATE: performance concerns",
        ),
    )
    assert emp.status_code == 201, emp.text
    employee_id = emp.json()["id"]

    _create_member(client, csrf, "worker@example.com", "employee")
    emp_csrf = _login(client, "worker@example.com")
    detail = client.get(f"/api/employees/{employee_id}", headers=emp_csrf)
    assert detail.status_code == 200
    body = detail.json()
    assert body.get("salary") is None, f"salary exposed to employee: {body.get('salary')}"
    assert "PRIVATE" not in (body.get("notes") or ""), "private HR notes exposed"


def test_probe_employee_role_list_hides_salary(client: TestClient) -> None:
    register(client, email="boss2@example.com", company_name="Confidential Two")
    csrf = _csrf(client)
    emp = client.post(
        "/api/employees",
        headers=csrf,
        json=_employee_payload(
            employeeCode="C-2", email="worker2@example.com", salary=99999
        ),
    )
    assert emp.status_code == 201
    _create_member(client, csrf, "worker2@example.com", "employee")
    _login(client, "worker2@example.com")
    listing = client.get("/api/employees")
    assert listing.status_code == 200
    assert "salary" not in str(listing.json()).lower()


# ---------------------------------------------------------------------------
# Document security: download permission + cross-tenant document links
# ---------------------------------------------------------------------------


def test_probe_download_requires_can_download_permission(client: TestClient) -> None:
    """FR-069: document permissions (can_download) must be enforced."""
    register(client, email="docboss@example.com", company_name="Docs Co")
    csrf = _csrf(client)
    _create_member(client, csrf, "docworker@example.com", "employee")

    up = client.post(
        "/api/repository/files/upload",
        headers=csrf,
        files={
            "files": (
                "secret.pdf",
                b"%PDF-1.4\nprivate\n",
                "application/pdf",
            )
        },
        data={"access_level": "restricted"},
    )
    assert up.status_code == 201, up.text
    file_id = up.json()[0]["id"]

    perms = client.put(
        f"/api/repository/files/{file_id}/permissions",
        headers=csrf,
        json=[
            {
                "role": "employee",
                "can_view": True,
                "can_download": False,
                "can_edit": False,
                "can_delete": False,
                "can_share": False,
            }
        ],
    )
    assert perms.status_code == 200, perms.text

    emp_csrf = _login(client, "docworker@example.com")
    view = client.get(f"/api/repository/files/{file_id}", headers=emp_csrf)
    assert view.status_code == 200

    download = client.get(
        f"/api/repository/files/{file_id}/download", headers=emp_csrf
    )
    assert download.status_code == 403, (
        f"can_download=False bypassed: download returned {download.status_code}"
    )


def test_probe_employee_user_link_must_be_same_company(client: TestClient) -> None:
    """FR-022: employee <-> user account link must stay inside the tenant."""
    register(client, email="other@example.com", company_name="Other Co")
    other_user_id = register(
        client, email="owner2@example.com", company_name="Owner Two"
    )["id"]

    register(client, email="linkadmin@example.com", company_name="Link Co")
    csrf = _csrf(client)
    res = client.post(
        "/api/employees",
        headers=csrf,
        json=_employee_payload(
            employeeCode="L-1", email="link@example.com", userId=other_user_id
        ),
    )
    assert res.status_code in (400, 404, 422), (
        f"employee linked to foreign user: {res.status_code}"
    )


# ---------------------------------------------------------------------------
# Role escalation (PRD 3 "Roles must determine what users can access")
# ---------------------------------------------------------------------------


def test_probe_hr_admin_cannot_escalate_to_company_admin(client: TestClient) -> None:
    register(client, email="ca@example.com", company_name="Roles Co")
    csrf = _csrf(client)
    _create_member(client, csrf, "hradmin@example.com", "hr_admin")

    hr_csrf = _login(client, "hradmin@example.com")
    escalated = client.post(
        "/api/company/users",
        headers=hr_csrf,
        json={
            "email": "planted@example.com",
            "name": "Planted",
            "password": "Password123!",
            "role": "company_admin",
        },
    )
    assert escalated.status_code == 403, (
        f"hr_admin could create company_admin: {escalated.status_code}"
    )


# ---------------------------------------------------------------------------
# Recruitment state integrity (FR-030, FR-039)
# ---------------------------------------------------------------------------


def _job_and_application(client: TestClient, csrf: dict[str, str]):
    job = client.post(
        "/api/recruitment/jobs",
        headers=csrf,
        json={"title": "Engineer", "status": "open"},
    )
    assert job.status_code == 201, job.text
    job_id = job.json()["id"]
    cand = client.post(
        "/api/recruitment/candidates",
        headers=csrf,
        json={
            "firstName": "Cara",
            "lastName": "Candidate",
            "email": "cara@example.com",
            "jobPostingId": job_id,
        },
    )
    assert cand.status_code == 201, cand.text
    app_id = cand.json()["applications"][0]["id"]
    return job_id, cand.json()["id"], app_id


def test_probe_application_stage_is_validated(client: TestClient) -> None:
    register(client, email="rec@example.com", company_name="Recruit Co")
    csrf = _csrf(client)
    _, _, app_id = _job_and_application(client, csrf)
    res = client.patch(
        f"/api/recruitment/applications/{app_id}/stage",
        headers=csrf,
        json={"stage": "dropped_out"},
    )
    assert res.status_code == 422, f"invalid stage accepted: {res.status_code}"


def test_probe_stage_change_records_history(client: TestClient) -> None:
    """FR-039: recruitment records preserve application history."""
    register(client, email="rec2@example.com", company_name="Recruit Two")
    csrf = _csrf(client)
    _, _, app_id = _job_and_application(client, csrf)
    moved = client.patch(
        f"/api/recruitment/applications/{app_id}/stage",
        headers=csrf,
        json={"stage": "interview"},
    )
    assert moved.status_code == 200, moved.text
    detail = client.get(f"/api/recruitment/applications/{app_id}", headers=csrf)
    assert detail.status_code == 200
    history = detail.json().get("history") or []
    assert any(h.get("to_stage") == "interview" for h in history), (
        f"stage transition not recorded in history: {history}"
    )


def test_probe_employment_status_is_validated(client: TestClient) -> None:
    register(client, email="empstat@example.com", company_name="Status Co")
    csrf = _csrf(client)
    emp = client.post("/api/employees", headers=csrf, json=_employee_payload())
    assert emp.status_code == 201
    res = client.patch(
        f"/api/employees/{emp.json()['id']}",
        headers=csrf,
        json={"employmentStatus": "wizard"},
    )
    assert res.status_code == 422, f"free-form employment status accepted: {res.status_code}"


# ---------------------------------------------------------------------------
# Notifications access (FR-106, FR-093..100)
# ---------------------------------------------------------------------------


def test_probe_employee_can_read_own_notifications(client: TestClient) -> None:
    register(client, email="notifboss@example.com", company_name="Notify Co")
    csrf = _csrf(client)
    _create_member(client, csrf, "notifworker@example.com", "employee")
    _login(client, "notifworker@example.com")
    res = client.get("/api/recruitment/notifications")
    assert res.status_code == 200, f"employee notifications unavailable: {res.status_code}"


# ---------------------------------------------------------------------------
# Missing modules and reporting/audit surface (should be absent → probe passes)
# ---------------------------------------------------------------------------


def test_probe_absent_modules_are_really_absent(client: TestClient) -> None:
    spec = client.get("/openapi.json").json()
    paths = list(spec["paths"].keys())
    lowered = " ".join(paths).lower()
    assert "/leave" not in lowered, [p for p in paths if "leave" in p.lower()]
    assert "/onboarding" not in lowered, [p for p in paths if "onboarding" in p.lower()]
    assert "/api/reports" not in lowered, [p for p in paths if "report" in p.lower()]


def test_probe_company_scoped_audit_endpoint_exists(client: TestClient) -> None:
    """FR-122: authorised company administrators can review audit records."""
    spec = client.get("/openapi.json").json()
    paths = list(spec["paths"].keys())
    company_audit = [p for p in paths if "audit" in p.lower() and "/platform" not in p]
    assert company_audit, f"no company-scoped audit endpoint in {paths}"


def test_probe_employee_changes_are_audited(client: TestClient) -> None:
    """FR-119/FR-123: employee changes and document access recorded."""
    register(client, email="audit@example.com", company_name="Audit Co")
    csrf = _csrf(client)
    emp = client.post("/api/employees", headers=csrf, json=_employee_payload())
    assert emp.status_code == 201
    with SessionLocal() as db:
        events = db.query(AuditEvent).filter(AuditEvent.entity_type == "employee").all()
    assert events, "no audit record written for employee creation"


# ---------------------------------------------------------------------------
# Cross-tenant IDOR matrix (must all fail → probes pass)
# ---------------------------------------------------------------------------


def test_probe_cross_tenant_idor_matrix(client: TestClient) -> None:
    a_admin = register(client, email="vendor-a@example.com", company_name="Vendor A")
    csrf = _csrf(client)

    dept = client.post(
        "/api/departments", headers=csrf, json={"name": "Ops", "code": "OPS"}
    ).json()
    emp = client.post("/api/employees", headers=csrf, json=_employee_payload()).json()
    job_id, _cand_id, app_id = _job_and_application(client, csrf)
    iv = client.post(
        "/api/recruitment/interviews",
        headers=csrf,
        json={
            "application_id": app_id,
            "title": "Chat",
            "scheduled_date": "2027-01-02",
            "start_time": "10:00",
            "end_time": "11:00",
        },
    ).json()
    tpl_id = _create_company_template(client, csrf, "VENDOR-A")
    lh = client.post(
        "/api/company/branding/letterheads",
        headers=csrf,
        json={"name": "Vendor A LH"},
    ).json()
    doc = client.post(
        "/api/documents",
        headers=csrf,
        json={"title": "Private doc", "content": None},
    ).json()
    up = client.post(
        "/api/repository/files/upload",
        headers=csrf,
        files={"files": ("internal.pdf", b"%PDF-1.4\nx\n", "application/pdf")},
        data={"access_level": "company"},
    ).json()
    file_id = up[0]["id"]

    register(client, email="vendor-b@example.com", company_name="Vendor B")
    b = _csrf(client)
    attempts = [
        client.get(f"/api/employees/{emp['id']}"),
        client.patch(f"/api/employees/{emp['id']}", headers=b, json={"jobTitle": "Pwn"}),
        client.delete(f"/api/employees/{emp['id']}", headers=b),
        client.get(f"/api/departments/{dept['id']}"),
        client.patch(
            f"/api/departments/{dept['id']}", headers=b, json={"name": "Pwn"}
        ),
        client.get(f"/api/documents/{doc['id']}"),
        client.patch(
            f"/api/documents/{doc['id']}", headers=b, json={"title": "Pwn"}
        ),
        client.get(f"/api/templates/{tpl_id}"),
        client.patch(f"/api/templates/{tpl_id}", headers=b, json={"name": "Pwn"}),
        client.get(f"/api/repository/files/{file_id}"),
        client.get(f"/api/repository/files/{file_id}/download"),
        client.put(
            f"/api/repository/files/{file_id}/permissions",
            headers=b,
            json=[{"role": "company_admin", "can_view": True}],
        ),
        client.post(
            f"/api/repository/files/{file_id}/share",
            headers=b,
            json={"shared_with_user_id": a_admin["id"]},
        ),
        client.patch(
            f"/api/company/branding/letterheads/{lh['id']}",
            headers=b,
            json={"name": "Pwn"},
        ),
        client.patch(
            f"/api/recruitment/jobs/{job_id}", headers=b, json={"title": "Pwn"}
        ),
        client.patch(
            f"/api/recruitment/applications/{app_id}/stage",
            headers=b,
            json={"stage": "hired"},
        ),
        client.get(f"/api/recruitment/applications/{app_id}"),
        client.post(
            f"/api/recruitment/interviews/{iv['id']}/feedback",
            headers=b,
            json={"comments": "pwn"},
        ),
    ]
    for response in attempts:
        assert response.status_code in (403, 404), (
            f"{response.request.method} {response.request.url.path} returned "
            f"{response.status_code}: cross-tenant access"
        )


def test_probe_public_careers_cannot_cross_company_slug(client: TestClient) -> None:
    register(client, email="pub-a@example.com", company_name="Public A")
    csrf = _csrf(client)
    job = client.post(
        "/api/recruitment/jobs", headers=csrf, json={"title": "Visible Role"}
    ).json()
    pub = client.post(
        f"/api/recruitment/jobs/{job['id']}/publish", headers=csrf
    ).json()
    job_slug = pub["slug"]

    register(client, email="pub-b@example.com", company_name="Public B")
    spec = client.get("/openapi.json").json()
    # use DB to read company B slug
    from app.models import Company, User

    with SessionLocal() as db:
        b_user = db.query(User).filter(User.email == "pub-b@example.com").one()
        b_slug = db.get(Company, b_user.company_id).slug

    detail = client.get(f"/api/careers/{b_slug}/jobs/{job_slug}")
    assert detail.status_code == 404
    apply_res = client.post(
        f"/api/careers/{b_slug}/jobs/{job_slug}/apply",
        data={
            "full_name": "Eve",
            "email": "eve@example.com",
            "phone": "123",
        },
        files={"cv": ("eve.pdf", b"%PDF-1.4\n", "application/pdf")},
    )
    assert apply_res.status_code in (400, 404)
    assert spec  # keep reference
