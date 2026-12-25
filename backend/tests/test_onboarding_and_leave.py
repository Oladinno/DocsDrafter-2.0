"""End-to-end tests for Onboarding, Invitations, Leave Management, and Notifications."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient

from tests.conftest import csrf_headers, register


def test_onboarding_invitation_activation_and_completion(client: TestClient) -> None:
    register(client, email="hr@acme.com", company_name="Acme Corp")
    csrf = csrf_headers(client)

    emp_res = client.post(
        "/api/employees",
        headers=csrf,
        json={
            "employeeCode": "EMP-100",
            "firstName": "Jane",
            "lastName": "Doe",
            "email": "jane.doe@acme.com",
            "jobTitle": "Designer",
            "employmentStatus": "onboarding",
        },
    )
    assert emp_res.status_code == 201, emp_res.text
    emp_id = emp_res.json()["id"]

    # Start onboarding
    ob_res = client.post(
        "/api/onboarding/start",
        headers=csrf,
        json={"employee_id": emp_id},
    )
    assert ob_res.status_code == 201, ob_res.text
    checklist = ob_res.json()
    assert checklist["total_tasks"] == 4
    assert checklist["completion_percentage"] == 0

    # Complete first task
    task_id = checklist["tasks"][0]["id"]
    t_res = client.patch(
        f"/api/onboarding/tasks/{task_id}",
        headers=csrf,
        json={"status": "completed"},
    )
    assert t_res.status_code == 200, t_res.text

    # Invite employee
    inv_res = client.post(
        "/api/onboarding/invitations",
        headers=csrf,
        json={"employee_id": emp_id},
    )
    assert inv_res.status_code == 201, inv_res.text
    token = inv_res.json()["activation_token"]

    # Activate account (public endpoint)
    act_res = client.post(
        "/api/onboarding/activate",
        headers=csrf_headers(client),
        json={"token": token, "password": "StrongPassword123!"},
    )
    assert act_res.status_code == 200, act_res.text
    assert act_res.json()["role"] == "employee"

    # Token cannot be reused
    reuse_res = client.post(
        "/api/onboarding/activate",
        headers=csrf_headers(client),
        json={"token": token, "password": "StrongPassword123!"},
    )
    assert reuse_res.status_code == 400

    # Complete onboarding -> employee becomes active + notification sent
    comp_res = client.post(
        f"/api/onboarding/{checklist['id']}/complete",
        headers=csrf_headers(client),
    )
    assert comp_res.status_code == 200, comp_res.text
    assert comp_res.json()["employee_status"] == "active"


def test_leave_request_approval_and_notifications(client: TestClient) -> None:
    register(client, email="hr2@beta.com", company_name="Beta Corp")
    csrf = csrf_headers(client)

    # Create leave type
    lt_res = client.post(
        "/api/leave/types",
        headers=csrf,
        json={"name": "Annual Leave", "code": "ANNUAL", "default_days": 20, "is_paid": True},
    )
    assert lt_res.status_code == 201, lt_res.text
    lt_id = lt_res.json()["id"]

    # Create employee + invite + activate
    emp_res = client.post(
        "/api/employees",
        headers=csrf,
        json={
            "employeeCode": "EMP-200",
            "firstName": "John",
            "lastName": "Smith",
            "email": "john.smith@beta.com",
            "jobTitle": "Engineer",
        },
    )
    assert emp_res.status_code == 201
    emp_id = emp_res.json()["id"]

    inv_res = client.post(
        "/api/onboarding/invitations",
        headers=csrf,
        json={"employee_id": emp_id},
    )
    token = inv_res.json()["activation_token"]
    client.post(
        "/api/onboarding/activate",
        headers=csrf_headers(client),
        json={"token": token, "password": "StrongPassword123!"},
    )

    # Login as employee
    client.post(
        "/api/auth/login",
        headers=csrf_headers(client),
        json={"email": "john.smith@beta.com", "password": "StrongPassword123!"},
    )
    emp_csrf = csrf_headers(client)

    start = datetime.now(timezone.utc) + timedelta(days=5)
    end = start + timedelta(days=2)
    req_res = client.post(
        "/api/leave/requests",
        headers=emp_csrf,
        json={
            "leave_type_id": lt_id,
            "start_date": start.isoformat(),
            "end_date": end.isoformat(),
            "reason": "Family trip",
        },
    )
    assert req_res.status_code == 201, req_res.text
    req_id = req_res.json()["id"]
    assert req_res.json()["days_requested"] == 3

    # Employee cannot approve own request
    unauth = client.post(f"/api/leave/requests/{req_id}/approve", headers=emp_csrf)
    assert unauth.status_code == 403

    # HR logs back in and approves
    client.post(
        "/api/auth/login",
        headers=csrf_headers(client),
        json={"email": "hr2@beta.com", "password": "correct-horse-battery"},
    )
    hr_csrf = csrf_headers(client)
    app_res = client.post(f"/api/leave/requests/{req_id}/approve", headers=hr_csrf)
    assert app_res.status_code == 200, app_res.text
    assert app_res.json()["status"] == "approved"

    # Employee logs in and checks notifications
    client.post(
        "/api/auth/login",
        headers=csrf_headers(client),
        json={"email": "john.smith@beta.com", "password": "StrongPassword123!"},
    )
    notif_res = client.get("/api/notifications")
    assert notif_res.status_code == 200, notif_res.text
    assert notif_res.json()["unread_count"] >= 1
