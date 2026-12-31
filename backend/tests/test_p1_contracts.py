"""P1 contracts: leave hardening, revocation, repository registration,
CV transfer, departments on company overview."""

from __future__ import annotations

import base64
from datetime import datetime, timedelta, timezone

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


def _create_member(client: TestClient, csrf: dict, email: str, role: str) -> dict:
    res = client.post(
        "/api/company/users",
        headers=csrf,
        json={"email": email, "name": "Member", "password": "Password123!", "role": role},
    )
    assert res.status_code == 201, res.text
    return res.json()


def _employee(client: TestClient, csrf: dict, code: str, email: str, first: str, **extra) -> dict:
    payload = {
        "employeeCode": code,
        "firstName": first,
        "lastName": "Doe",
        "email": email,
        "jobTitle": "Engineer",
    }
    payload.update(extra)
    res = client.post("/api/employees", headers=csrf, json=payload)
    assert res.status_code == 201, res.text
    return res.json()


def _invite_and_activate(client: TestClient, emp_id: str, password: str) -> None:
    csrf = csrf_headers(client)
    inv = client.post(
        "/api/onboarding/invitations", headers=csrf, json={"employee_id": emp_id}
    )
    assert inv.status_code == 201, inv.text
    act = client.post(
        "/api/onboarding/activate",
        headers=csrf_headers(client),
        json={"token": inv.json()["activation_token"], "password": password},
    )
    assert act.status_code == 200, act.text


def _upload(
    client: TestClient, csrf: dict, *, access_level: str = "company", employee_id: str | None = None
) -> str:
    data = {"access_level": access_level}
    if employee_id:
        data["employee_id"] = employee_id
    res = client.post(
        "/api/repository/files/upload",
        headers=csrf,
        data=data,
        files={"files": ("note.png", TINY_PNG, "image/png")},
    )
    assert res.status_code == 201, res.text
    return res.json()[0]["id"]


def test_leave_overlap_manager_scope_and_notifications(client: TestClient) -> None:
    register(client, email="hr@p1.co", company_name="P1LeaveCo")
    csrf = csrf_headers(client)

    lt = client.post(
        "/api/leave/types",
        headers=csrf,
        json={"name": "Annual", "code": "ANN", "default_days": 25, "is_paid": True},
    )
    assert lt.status_code == 201, lt.text
    lt_id = lt.json()["id"]

    # Manager: user account + linked employee record
    mgr_user = _create_member(client, csrf, "mgr@p1.co", "manager")
    mgr_emp = _employee(
        client, csrf, "M-1", "mgr.emp@p1.co", "Marge", userId=mgr_user["id"]
    )
    emp_a = _employee(
        client, csrf, "A-1", "a@p1.co", "Ann", managerId=mgr_emp["id"]
    )
    emp_b = _employee(client, csrf, "B-1", "b@p1.co", "Ben")
    _invite_and_activate(client, emp_a["id"], "ann-password-123")
    _invite_and_activate(client, csrf and emp_b["id"], "ben-password-123")

    start = datetime.now(timezone.utc) + timedelta(days=7)
    end = start + timedelta(days=2)

    ann_csrf = _login(client, "a@p1.co", "ann-password-123")
    req_a = client.post(
        "/api/leave/requests",
        headers=ann_csrf,
        json={
            "leave_type_id": lt_id,
            "start_date": start.isoformat(),
            "end_date": end.isoformat(),
            "reason": "trip",
        },
    )
    assert req_a.status_code == 201, req_a.text
    req_a_id = req_a.json()["id"]

    # Overlapping second request is rejected
    overlap = client.post(
        "/api/leave/requests",
        headers=ann_csrf,
        json={
            "leave_type_id": lt_id,
            "start_date": (start + timedelta(days=1)).isoformat(),
            "end_date": (end + timedelta(days=3)).isoformat(),
            "reason": "overlap",
        },
    )
    assert overlap.status_code == 409, overlap.text

    ben_csrf = _login(client, "b@p1.co", "ben-password-123")
    req_b = client.post(
        "/api/leave/requests",
        headers=ben_csrf,
        json={
            "leave_type_id": lt_id,
            "start_date": start.isoformat(),
            "end_date": end.isoformat(),
            "reason": "trip",
        },
    )
    assert req_b.status_code == 201, req_b.text
    req_b_id = req_b.json()["id"]

    # Manager was notified of both submissions
    mgr_csrf = _login(client, "mgr@p1.co", "Password123!")
    notifs = client.get("/api/notifications", headers=mgr_csrf)
    assert notifs.status_code == 200, notifs.text
    assert notifs.json()["unread_count"] >= 2

    # Manager can approve direct report (Ann) but not Ben; HR can approve Ben
    ok = client.post(f"/api/leave/requests/{req_a_id}/approve", headers=mgr_csrf)
    assert ok.status_code == 200, ok.text
    denied = client.post(f"/api/leave/requests/{req_b_id}/approve", headers=mgr_csrf)
    assert denied.status_code == 403, denied.text

    hr_csrf = _login(client, "hr@p1.co")
    hr_ok = client.post(f"/api/leave/requests/{req_b_id}/approve", headers=hr_csrf)
    assert hr_ok.status_code == 200, hr_ok.text


def test_share_and_invitation_revocation(client: TestClient) -> None:
    register(client, email="hr@revoke.co", company_name="RevokeCo")
    csrf = csrf_headers(client)
    member = _create_member(client, csrf, "worker@revoke.co", "employee")
    emp = _employee(client, csrf, "R-1", "ada@revoke.co", "Ada")
    _invite_and_activate(client, emp["id"], "ada-password-123")

    csrf = csrf_headers(client)  # activation rotated the CSRF cookie
    file_id = _upload(client, csrf, access_level="restricted")
    share = client.post(
        f"/api/repository/files/{file_id}/share",
        headers=csrf,
        json={"shared_with_user_id": member["id"], "can_download": True},
    )
    assert share.status_code == 201, share.text
    share_id = share.json()["id"]

    emp_csrf = _login(client, "worker@revoke.co", "Password123!")
    dl = client.get(f"/api/repository/files/{file_id}/download", headers=emp_csrf)
    assert dl.status_code == 200, dl.text

    hr_csrf = _login(client, "hr@revoke.co")
    revoke = client.delete(
        f"/api/repository/files/{file_id}/shares/{share_id}", headers=hr_csrf
    )
    assert revoke.status_code == 204, revoke.text

    emp_csrf = _login(client, "worker@revoke.co", "Password123!")
    dl2 = client.get(f"/api/repository/files/{file_id}/download", headers=emp_csrf)
    assert dl2.status_code == 403, dl2.text

    # Invitation revocation blocks activation
    hr_csrf = _login(client, "hr@revoke.co")
    emp2 = _employee(client, hr_csrf, "R-2", "bob@revoke.co", "Bob")
    inv = client.post(
        "/api/onboarding/invitations",
        headers=hr_csrf,
        json={"employee_id": emp2["id"]},
    )
    assert inv.status_code == 201, inv.text
    rev = client.post(
        f"/api/onboarding/invitations/{inv.json()['id']}/revoke", headers=hr_csrf
    )
    assert rev.status_code == 200, rev.text
    assert rev.json()["status"] == "revoked"
    act = client.post(
        "/api/onboarding/activate",
        headers=csrf_headers(client),
        json={"token": inv.json()["activation_token"], "password": "bob-password-123"},
    )
    assert act.status_code == 400, act.text


def test_register_generated_document_and_employee_documents(client: TestClient) -> None:
    register(client, email="hr@regis.co", company_name="RegisCo")
    csrf = csrf_headers(client)
    emp = _employee(client, csrf, "G-1", "grace@regis.co", "Grace")

    doc = client.post(
        "/api/documents",
        headers=csrf,
        json={
            "title": "Appointment Letter",
            "employeeId": emp["id"],
            "content": {
                "type": "doc",
                "content": [
                    {"type": "paragraph", "content": [{"type": "text", "text": "Hello"}]}
                ],
            },
        },
    )
    assert doc.status_code == 201, doc.text
    doc_id = doc.json()["id"]

    reg = client.post(f"/api/repository/documents/{doc_id}/register", headers=csrf, json={})
    assert reg.status_code == 201, reg.text
    assert reg.json()["employee_id"] == emp["id"]
    assert reg.json()["extension"] == "docx"

    # Registered file + a direct repository upload both appear in personnel docs
    up_id = _upload(client, csrf, access_level="employee", employee_id=emp["id"])
    docs = client.get(f"/api/employees/{emp['id']}/documents", headers=csrf)
    assert docs.status_code == 200, docs.text
    ids = {d["id"]: d for d in docs.json()}
    assert up_id in ids and ids[up_id]["kind"] == "file"
    assert reg.json()["id"] in ids
    assert doc_id in ids and ids[doc_id]["kind"] == "document"


def test_overview_includes_departments_with_counts(client: TestClient) -> None:
    register(client, email="hr@dept.co", company_name="DeptCo")
    csrf = csrf_headers(client)
    dept = client.post(
        "/api/departments",
        headers=csrf,
        json={"name": "Engineering", "code": "ENG", "description": "Build"},
    )
    assert dept.status_code == 201, dept.text
    _employee(
        client, csrf, "D-1", "dev@dept.co", "Dev", departmentId=dept.json()["id"]
    )

    overview = client.get("/api/company/overview")
    assert overview.status_code == 200, overview.text
    body = overview.json()
    assert len(body["departments"]) == 1
    assert body["departments"][0]["name"] == "Engineering"
    assert (body["departments"][0].get("employeeCount") or body["departments"][0].get("employee_count")) == 1
