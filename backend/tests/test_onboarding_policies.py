"""E3: Handbook & policy assignment, acknowledgement, defaults, monitoring."""

from __future__ import annotations

import base64

from fastapi.testclient import TestClient

from tests.conftest import csrf_headers, register

TINY_PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
)


def _login(client: TestClient, email: str, password: str = "correct-horse-battery") -> dict:
    res = client.post(
        "/api/auth/login",
        headers=csrf_headers(client),
        json={"email": email, "password": password},
    )
    assert res.status_code == 200, res.text
    return csrf_headers(client)


def _create_employee(client: TestClient, csrf: dict, code: str, email: str, first: str) -> str:
    res = client.post(
        "/api/employees",
        headers=csrf,
        json={
            "employeeCode": code,
            "firstName": first,
            "lastName": "Doe",
            "email": email,
            "jobTitle": "Engineer",
        },
    )
    assert res.status_code == 201, res.text
    return res.json()["id"]


def _invite_and_activate(client: TestClient, csrf: dict, emp_id: str, password: str) -> None:
    # NOTE: each GET /csrf rotates the cookie, so always fetch fresh headers.
    inv = client.post(
        "/api/onboarding/invitations", headers=csrf_headers(client), json={"employee_id": emp_id}
    )
    assert inv.status_code == 201, inv.text
    token = inv.json()["activation_token"]
    act = client.post(
        "/api/onboarding/activate",
        headers=csrf_headers(client),
        json={"token": token, "password": password},
    )
    assert act.status_code == 200, act.text


def _policy_template(client: TestClient) -> dict:
    templates = client.get("/api/templates").json()
    policy = next(t for t in templates if t["category"] == "Company Policies")
    return policy


def test_policy_assignment_acknowledgement_and_isolation(client: TestClient) -> None:
    register(client, email="hr@policy.co", company_name="PolicyCo")
    csrf = csrf_headers(client)
    emp1 = _create_employee(client, csrf, "P-1", "ada@policy.co", "Ada")
    emp2 = _create_employee(client, csrf, "P-2", "bob@policy.co", "Bob")

    template = _policy_template(client)

    # Assign (template source)
    res = client.post(
        "/api/onboarding/policies",
        headers=csrf,
        json={"employee_id": emp1, "template_id": template["id"], "kind": "policy"},
    )
    assert res.status_code == 201, res.text
    assignment = res.json()
    assert assignment["status"] == "assigned"
    assert assignment["template_version"] == 1

    # Idempotent: same source+version returns the same assignment
    res2 = client.post(
        "/api/onboarding/policies",
        headers=csrf,
        json={"employee_id": emp1, "template_id": template["id"], "kind": "policy"},
    )
    assert res2.json()["id"] == assignment["id"]

    # Exactly one source required
    both = client.post(
        "/api/onboarding/policies",
        headers=csrf,
        json={"employee_id": emp1, "template_id": template["id"], "uploaded_file_id": "x"},
    )
    assert both.status_code == 422
    neither = client.post(
        "/api/onboarding/policies", headers=csrf, json={"employee_id": emp1}
    )
    assert neither.status_code == 422

    # Cross-company template is not assignable
    register(client, email="other@policy.co", company_name="OtherCo")
    csrf2 = csrf_headers(client)
    foreign = client.post(
        "/api/templates",
        headers=csrf2,
        json={
            "name": "Foreign Policy",
            "category": "Company Policies",
            "structure": {
                "type": "doc",
                "content": [
                    {"type": "paragraph", "content": [{"type": "text", "text": "x"}]}
                ],
            },
            "fields": [],
        },
    )
    assert foreign.status_code == 201, foreign.text
    csrf = _login(client, "hr@policy.co")
    cross = client.post(
        "/api/onboarding/policies",
        headers=csrf,
        json={"employee_id": emp1, "template_id": foreign.json()["id"]},
    )
    assert cross.status_code == 404, cross.text

    # Activate both employees, then act as emp1
    _invite_and_activate(client, csrf, emp1, "ada-password-123")
    _invite_and_activate(client, csrf, emp2, "bob-password-123")

    emp1_csrf = _login(client, "ada@policy.co", "ada-password-123")
    mine = client.get("/api/onboarding/policies", headers=emp1_csrf)
    assert mine.status_code == 200, mine.text
    assert [a["id"] for a in mine.json()] == [assignment["id"]]

    detail = client.get(f"/api/onboarding/policies/{assignment['id']}", headers=emp1_csrf)
    assert detail.status_code == 200, detail.text
    assert detail.json()["content"]["type"] == "doc"
    assert detail.json()["plain_text"]

    ack = client.post(
        f"/api/onboarding/policies/{assignment['id']}/acknowledge", headers=emp1_csrf
    )
    assert ack.status_code == 200, ack.text
    assert ack.json()["status"] == "acknowledged"
    assert ack.json()["acknowledged_at"]

    # Idempotent acknowledgement
    ack2 = client.post(
        f"/api/onboarding/policies/{assignment['id']}/acknowledge", headers=emp1_csrf
    )
    assert ack2.status_code == 200
    assert ack2.json()["acknowledged_at"] == ack.json()["acknowledged_at"]

    # emp2 cannot read or acknowledge emp1's assignment
    emp2_csrf = _login(client, "bob@policy.co", "bob-password-123")
    assert client.get("/api/onboarding/policies", headers=emp2_csrf).json() == []
    assert (
        client.get(f"/api/onboarding/policies/{assignment['id']}", headers=emp2_csrf).status_code
        == 403
    )
    assert (
        client.post(
            f"/api/onboarding/policies/{assignment['id']}/acknowledge", headers=emp2_csrf
        ).status_code
        == 403
    )

    # HR monitoring
    hr_csrf = _login(client, "hr@policy.co")
    listed = client.get(
        "/api/onboarding/policies", params={"employee_id": emp1}, headers=hr_csrf
    )
    assert listed.status_code == 200
    assert listed.json()[0]["status"] == "acknowledged"
    status = client.get("/api/onboarding/policies/status", headers=hr_csrf)
    assert status.status_code == 200, status.text
    assert status.json()["total_assignments"] == 1
    assert status.json()["acknowledged"] == 1
    assert status.json()["outstanding"] == 0
    assert status.json()["by_employee"][0]["acknowledged"] == 1


def test_policy_defaults_auto_assign_on_start_and_file_handbook(client: TestClient) -> None:
    register(client, email="hr@defaults.co", company_name="DefaultsCo")
    csrf = csrf_headers(client)
    emp = _create_employee(client, csrf, "D-1", "ada@defaults.co", "Ada")
    template = _policy_template(client)

    # Curated defaults: one template policy + one uploaded-file handbook
    add = client.post(
        "/api/onboarding/policies/defaults",
        headers=csrf,
        json={"template_id": template["id"], "kind": "policy"},
    )
    assert add.status_code == 201, add.text

    up = client.post(
        "/api/onboarding/policies/handbook-file",
        headers=csrf,
        files={"file": ("handbook.png", TINY_PNG, "image/png")},
    )
    assert up.status_code == 201, up.text
    file_id = up.json()["id"]

    add2 = client.post(
        "/api/onboarding/policies/defaults",
        headers=csrf,
        json={"uploaded_file_id": file_id, "kind": "handbook"},
    )
    assert add2.status_code == 201, add2.text
    defaults = client.get("/api/onboarding/policies/defaults", headers=csrf)
    assert len(defaults.json()) == 2

    # Employee (non-HR) cannot manage defaults or assign
    _invite_and_activate(client, csrf, emp, "ada-password-123")
    # Start onboarding (as HR) - defaults auto-assign with linked tasks
    csrf = _login(client, "hr@defaults.co")
    start = client.post(
        "/api/onboarding/start", headers=csrf, json={"employee_id": emp}
    )
    assert start.status_code == 201, start.text
    checklist = start.json()
    linked = [t for t in checklist["tasks"] if t["policy_assignment_id"]]
    assert len(linked) == 2, checklist["tasks"]
    # 6 six-stage base tasks + 2 policy tasks
    assert checklist["total_tasks"] == 8

    assigned = client.get(
        "/api/onboarding/policies", params={"employee_id": emp}, headers=csrf
    ).json()
    assert len(assigned) == 2
    file_assignment = next(a for a in assigned if a["kind"] == "handbook")
    assert file_assignment["uploaded_file_id"] == file_id

    # File download works for HR; acknowledge as employee completes linked task
    dl = client.get(f"/api/onboarding/policies/{file_assignment['id']}/file", headers=csrf)
    assert dl.status_code == 200, dl.text

    emp_csrf = _login(client, "ada@defaults.co", "ada-password-123")
    ack = client.post(
        f"/api/onboarding/policies/{file_assignment['id']}/acknowledge", headers=emp_csrf
    )
    assert ack.status_code == 200, ack.text
    after = client.get("/api/onboarding", headers=emp_csrf).json()
    task = next(
        t for t in after[0]["tasks"] if t["policy_assignment_id"] == file_assignment["id"]
    )
    assert task["status"] == "completed"

    # Remove a default (back as HR with a fresh CSRF token)
    hr_csrf = _login(client, "hr@defaults.co")
    del_id = [d for d in defaults.json() if d["kind"] == "handbook"][0]["id"]
    rm = client.delete(f"/api/onboarding/policies/defaults/{del_id}", headers=hr_csrf)
    assert rm.status_code == 204
    assert len(client.get("/api/onboarding/policies/defaults", headers=hr_csrf).json()) == 1


def test_policy_defaults_assigned_on_convert_to_employee(client: TestClient) -> None:
    from app.db import SessionLocal
    from app.models import Company

    register(client, email="hr@convert.co", company_name="ConvertCo")
    csrf = csrf_headers(client)
    template = _policy_template(client)
    add = client.post(
        "/api/onboarding/policies/defaults",
        headers=csrf,
        json={"template_id": template["id"], "kind": "policy"},
    )
    assert add.status_code == 201, add.text

    with SessionLocal() as db:
        me = client.get("/api/auth/me").json()
        company = db.get(Company, me["companyId"])
        slug = company.slug

    job = client.post(
        "/api/recruitment/jobs",
        headers=csrf,
        json={
            "title": "Engineer",
            "location": "Remote",
            "employment_type": "full_time",
            "description": "Build",
            "requirements": "Python",
            "status": "open",
        },
    )
    assert job.status_code == 201, job.text
    pub = client.post(f"/api/recruitment/jobs/{job.json()['id']}/publish", headers=csrf)
    assert pub.status_code == 200
    job_slug = pub.json()["slug"]

    applied = client.post(
        f"/api/careers/{slug}/jobs/{job_slug}/apply",
        data={"full_name": "Jane Convert", "email": "jane@convert.co", "phone": "+1"},
        files={"cv": ("cv.pdf", b"%PDF-1.4\nCV\n", "application/pdf")},
    )
    assert applied.status_code == 201, applied.text

    apps = client.get("/api/recruitment/applications", headers=csrf).json()
    app_id = apps[0]["id"]
    st = client.patch(
        f"/api/recruitment/applications/{app_id}/stage",
        headers=csrf,
        json={"stage": "hired"},
    )
    assert st.status_code == 200
    conv = client.post(
        f"/api/recruitment/applications/{app_id}/convert-to-employee",
        headers=csrf,
        json={"employment_type": "full_time"},
    )
    assert conv.status_code == 201, conv.text
    emp_id = conv.json()["employee_id"]

    assigned = client.get(
        "/api/onboarding/policies", params={"employee_id": emp_id}, headers=csrf
    )
    assert assigned.status_code == 200, assigned.text
    assert len(assigned.json()) == 1
    assert assigned.json()[0]["template_id"] == template["id"]
