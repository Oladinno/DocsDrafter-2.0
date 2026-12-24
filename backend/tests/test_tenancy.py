"""Company registration, approval, and tenant isolation."""

from __future__ import annotations

from fastapi.testclient import TestClient

from app.db import SessionLocal
from app.models import User
from app.security import hash_password
from tests.conftest import csrf_headers


def _superadmin(email: str = "root@example.com") -> None:
    with SessionLocal() as db:
        db.add(
            User(
                email=email,
                password_hash=hash_password("super-secret-pass"),
                name="Root",
                role="super_admin",
                company_id=None,
                is_active=True,
            )
        )
        db.commit()


def _login(client: TestClient, email: str, password: str) -> None:
    response = client.post(
        "/api/auth/login",
        json={"email": email, "password": password},
        headers=csrf_headers(client),
    )
    assert response.status_code == 200, response.text


def _register_pending(client: TestClient, email: str, company: str) -> dict:
    response = client.post(
        "/api/auth/register",
        json={
            "email": email,
            "password": "correct-horse-battery",
            "name": "Owner",
            "companyName": company,
        },
        headers=csrf_headers(client),
    )
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["role"] == "company_admin"
    assert body["company"]["status"] == "pending"
    assert body["company"]["name"] == company
    return body


def test_pending_company_cannot_create_employees(client: TestClient) -> None:
    _register_pending(client, "pending@example.com", "Pending Co")
    response = client.post(
        "/api/employees",
        json={
            "employeeCode": "E-1",
            "firstName": "Ada",
            "lastName": "Lovelace",
            "email": "ada.lovelace@example.com",
            "jobTitle": "Engineer",
        },
        headers=csrf_headers(client),
    )
    assert response.status_code == 403
    assert "pending" in response.json()["detail"]


def test_approval_unlocks_workspace_and_isolates_tenants(client: TestClient) -> None:
    owner = _register_pending(client, "alpha@example.com", "Alpha Co")
    client.post("/api/auth/logout", headers=csrf_headers(client))

    _superadmin()
    _login(client, "root@example.com", "super-secret-pass")
    approved = client.post(
        f"/api/platform/companies/{owner['companyId']}/approve",
        headers=csrf_headers(client),
    )
    assert approved.status_code == 200, approved.text
    assert approved.json()["status"] == "active"
    client.post("/api/auth/logout", headers=csrf_headers(client))

    _login(client, "alpha@example.com", "correct-horse-battery")
    created = client.post(
        "/api/employees",
        json={
            "employeeCode": "A-1",
            "firstName": "Ann",
            "lastName": "Alpha",
            "email": "ann@alpha.example",
            "jobTitle": "Lead",
        },
        headers=csrf_headers(client),
    )
    assert created.status_code == 201, created.text
    employee_id = created.json()["id"]
    client.post("/api/auth/logout", headers=csrf_headers(client))

    other = TestClient(client.app)
    _register_pending(other, "beta@example.com", "Beta Co")
    other.post("/api/auth/logout", headers=csrf_headers(other))
    _login(client, "root@example.com", "super-secret-pass")
    companies = client.get("/api/platform/companies", headers=csrf_headers(client)).json()
    beta = next(item for item in companies if item["name"] == "Beta Co")
    assert (
        client.post(
            f"/api/platform/companies/{beta['id']}/approve",
            headers=csrf_headers(client),
        ).status_code
        == 200
    )
    client.post("/api/auth/logout", headers=csrf_headers(client))

    _login(other, "beta@example.com", "correct-horse-battery")
    hidden = other.get(f"/api/employees/{employee_id}", headers=csrf_headers(other))
    assert hidden.status_code == 404


def test_recruiter_cannot_create_employees(client: TestClient) -> None:
    owner = _register_pending(client, "hr@example.com", "Role Co")
    client.post("/api/auth/logout", headers=csrf_headers(client))
    _superadmin("roles-root@example.com")
    _login(client, "roles-root@example.com", "super-secret-pass")
    assert (
        client.post(
            f"/api/platform/companies/{owner['companyId']}/approve",
            headers=csrf_headers(client),
        ).status_code
        == 200
    )
    client.post("/api/auth/logout", headers=csrf_headers(client))
    _login(client, "hr@example.com", "correct-horse-battery")
    created = client.post(
        "/api/company/users",
        json={
            "email": "recruiter@example.com",
            "name": "Rex",
            "password": "correct-horse-battery",
            "role": "recruiter",
        },
        headers=csrf_headers(client),
    )
    assert created.status_code == 201, created.text
    assert created.json()["temporaryPassword"]
    client.post("/api/auth/logout", headers=csrf_headers(client))

    _login(client, "recruiter@example.com", "correct-horse-battery")
    denied = client.post(
        "/api/employees",
        json={
            "employeeCode": "R-1",
            "firstName": "No",
            "lastName": "Access",
            "email": "no@example.com",
            "jobTitle": "Intern",
        },
        headers=csrf_headers(client),
    )
    assert denied.status_code == 403


def test_disabled_service_returns_403(client: TestClient) -> None:
    owner = _register_pending(client, "flags@example.com", "Flag Co")
    client.post("/api/auth/logout", headers=csrf_headers(client))
    _superadmin("flags-root@example.com")
    _login(client, "flags-root@example.com", "super-secret-pass")
    company_id = owner["companyId"]
    assert (
        client.post(
            f"/api/platform/companies/{company_id}/approve",
            headers=csrf_headers(client),
        ).status_code
        == 200
    )
    updated = client.patch(
        f"/api/platform/companies/{company_id}",
        json={"employeesEnabled": False},
        headers=csrf_headers(client),
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["employeesEnabled"] is False
    client.post("/api/auth/logout", headers=csrf_headers(client))

    _login(client, "flags@example.com", "correct-horse-battery")
    denied = client.post(
        "/api/employees",
        json={
            "employeeCode": "F-1",
            "firstName": "Fay",
            "lastName": "Flag",
            "email": "fay@example.com",
            "jobTitle": "Analyst",
        },
        headers=csrf_headers(client),
    )
    assert denied.status_code == 403
    assert "disabled" in denied.json()["detail"]
