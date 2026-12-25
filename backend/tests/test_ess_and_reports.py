"""Tests for Employee Self-Service (ESS) and Cross-Module Reporting."""

from __future__ import annotations

from fastapi.testclient import TestClient

from tests.conftest import csrf_headers, register


def test_ess_dashboard_and_profile_update(client: TestClient) -> None:
    register(client, email="hr@ess.com", company_name="ESS Corp")
    csrf = csrf_headers(client)

    emp_res = client.post(
        "/api/employees",
        headers=csrf,
        json={
            "employeeCode": "ESS-01",
            "firstName": "Alice",
            "lastName": "Wong",
            "email": "alice@ess.com",
            "jobTitle": "Analyst",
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

    client.post(
        "/api/auth/login",
        headers=csrf_headers(client),
        json={"email": "alice@ess.com", "password": "StrongPassword123!"},
    )
    dash_res = client.get("/api/ess/dashboard")
    assert dash_res.status_code == 200, dash_res.text
    assert dash_res.json()["employee"]["email"] == "alice@ess.com"

    upd_res = client.patch(
        "/api/ess/profile",
        headers=csrf_headers(client),
        json={"phone": "+1 555 0199"},
    )
    assert upd_res.status_code == 200
    assert upd_res.json()["phone"] == "+1 555 0199"


def test_reports_overview_and_csv_export(client: TestClient) -> None:
    register(client, email="admin@rep.com", company_name="Rep Corp")
    csrf = csrf_headers(client)

    client.post(
        "/api/employees",
        headers=csrf,
        json={
            "employeeCode": "REP-01",
            "firstName": "Bob",
            "lastName": "Lee",
            "email": "bob@rep.com",
            "jobTitle": "Manager",
            "salary": 120000,
        },
    )

    ov_res = client.get("/api/reports/overview")
    assert ov_res.status_code == 200, ov_res.text
    assert ov_res.json()["workforce"]["total_employees"] == 1

    csv_res = client.get("/api/reports/employees/export")
    assert csv_res.status_code == 200
    assert "text/csv" in csv_res.headers["content-type"]
    assert "REP-01" in csv_res.text
