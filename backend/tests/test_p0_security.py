"""P0 regression tests: repository permissions, cross-tenant FK writes,
owner company-switch context, production config hardening."""

from __future__ import annotations

import base64

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.config import Settings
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


def test_repository_explicit_deny_download_is_enforced(client: TestClient) -> None:
    register(client, email="hr@p0.co", company_name="P0Co")
    csrf = csrf_headers(client)
    member = _create_member(client, csrf, "worker@p0.co", "employee")

    up = client.post(
        "/api/repository/files/upload",
        headers=csrf,
        data={"access_level": "company"},
        files={"files": ("note.png", TINY_PNG, "image/png")},
    )
    assert up.status_code == 201, up.text
    file_id = up.json()[0]["id"]

    # View-only permission for the employee: download explicitly denied.
    put = client.put(
        f"/api/repository/files/{file_id}/permissions",
        headers=csrf,
        json=[
            {
                "user_id": member["id"],
                "can_view": True,
                "can_download": False,
                "can_edit": False,
            }
        ],
    )
    assert put.status_code == 200, put.text

    emp_csrf = _login(client, "worker@p0.co", "Password123!")
    meta = client.get(f"/api/repository/files/{file_id}", headers=emp_csrf)
    assert meta.status_code == 200, meta.text  # view-only can read metadata
    dl = client.get(f"/api/repository/files/{file_id}/download", headers=emp_csrf)
    assert dl.status_code == 403, dl.text  # but cannot download

    # Allow download again -> works
    hr_csrf = _login(client, "hr@p0.co")
    client.put(
        f"/api/repository/files/{file_id}/permissions",
        headers=hr_csrf,
        json=[
            {
                "user_id": member["id"],
                "can_view": True,
                "can_download": True,
                "can_edit": False,
            }
        ],
    )
    emp_csrf = _login(client, "worker@p0.co", "Password123!")
    dl2 = client.get(f"/api/repository/files/{file_id}/download", headers=emp_csrf)
    assert dl2.status_code == 200, dl2.text


def test_cross_tenant_fk_writes_rejected(client: TestClient) -> None:
    register(client, email="a@p0.co", company_name="AlphaP0")
    csrf_a = csrf_headers(client)
    emp_a = client.post(
        "/api/employees",
        headers=csrf_a,
        json={
            "employeeCode": "A-1",
            "firstName": "Ann",
            "lastName": "A",
            "email": "ann@a.co",
            "jobTitle": "Engineer",
        },
    )
    assert emp_a.status_code == 201, emp_a.text
    emp_a_id = emp_a.json()["id"]
    dept = client.post(
        "/api/departments",
        headers=csrf_a,
        json={"name": "Engineering", "code": "ENG", "description": "Eng"},
    )
    assert dept.status_code == 201, dept.text
    dept_id = dept.json()["id"]

    # Second tenant: capture its user id and an employee id
    register(client, email="b@p0.co", company_name="BetaP0")
    csrf_b = csrf_headers(client)
    me_b = client.get("/api/auth/me", headers=csrf_b).json()
    foreign_user_id = me_b["id"]
    emp_b = client.post(
        "/api/employees",
        headers=csrf_b,
        json={
            "employeeCode": "B-1",
            "firstName": "Bob",
            "lastName": "B",
            "email": "bob@b.co",
            "jobTitle": "Designer",
        },
    )
    assert emp_b.status_code == 201, emp_b.text
    foreign_emp_id = emp_b.json()["id"]

    # Back in tenant A: foreign user link, foreign dept manager (create+patch)
    csrf_a = _login(client, "a@p0.co")
    patch_emp = client.patch(
        f"/api/employees/{emp_a_id}", headers=csrf_a, json={"userId": foreign_user_id}
    )
    assert patch_emp.status_code == 404, patch_emp.text

    bad_dept = client.post(
        "/api/departments",
        headers=csrf_a,
        json={"name": "Ops", "code": "OPS", "managerId": foreign_emp_id},
    )
    assert bad_dept.status_code == 404, bad_dept.text

    bad_patch = client.patch(
        f"/api/departments/{dept_id}",
        headers=csrf_a,
        json={"managerId": foreign_emp_id},
    )
    assert bad_patch.status_code == 404, bad_patch.text

    # Same-company manager still works
    ok_patch = client.patch(
        f"/api/departments/{dept_id}",
        headers=csrf_a,
        json={"managerId": emp_a_id},
    )
    assert ok_patch.status_code == 200, ok_patch.text
    assert ok_patch.json()["managerId"] == emp_a_id


def test_owner_switch_applies_to_unguarded_routes(client: TestClient) -> None:
    register(client, email="owner@p0.co", company_name="FirstCo")
    csrf = csrf_headers(client)
    first_id = client.get("/api/auth/me").json()["companyId"]

    created = client.post(
        "/api/companies", headers=csrf, json={"name": "SecondCo", "industry": "Tech"}
    )
    assert created.status_code == 201, created.text
    second = client.get("/api/auth/me").json()
    second_id = second["companyId"]
    assert second_id and second_id != first_id

    # Creating switches the session to SecondCo; company profile must follow.
    profile = client.get("/api/company")
    assert profile.status_code == 200, profile.text
    assert profile.json()["id"] == second_id

    # Switch back to FirstCo: unguarded routes (branding, onboarding, leave)
    # must now serve FirstCo.
    raced = client.post(
        "/api/auth/switch-company",
        headers=csrf_headers(client),
        json={"companyId": first_id},
    )
    assert raced.status_code == 200, raced.text

    profile2 = client.get("/api/company")
    assert profile2.json()["id"] == first_id
    branding = client.get("/api/company/branding")
    assert branding.status_code == 200, branding.text
    assert branding.json()["company_id"] == first_id
    onboarding = client.get("/api/onboarding")
    assert onboarding.status_code == 200, onboarding.text
    leave_types = client.get("/api/leave/types")
    assert leave_types.status_code == 200, leave_types.text


def test_production_config_hardening() -> None:
    # Defaults are rejected in production
    with pytest.raises(ValidationError):
        Settings(
            environment="production",
            secret_key="dev-only-insecure-secret-key-change-me",
            cookie_secure=False,
            storage_backend="local",
        )
    # UploadThing free-tier apps require public-read ACL
    ok_ut = Settings(
        environment="production",
        secret_key="x" * 40,
        cookie_secure=True,
        storage_backend="uploadthing",
        uploadthing_acl="public-read",
        uploadthing_api_key="k",
        uploadthing_app_id="a",
    )
    assert ok_ut.uploadthing_acl == "public-read"
    # Valid production config passes
    ok = Settings(
        environment="production",
        secret_key="x" * 40,
        cookie_secure=True,
        storage_backend="local",
    )
    assert ok.is_production


def test_forgot_password_does_not_leak_reset_url_by_default(client: TestClient) -> None:
    register(client, email="reset@p0.co", company_name="ResetCo")
    res = client.post(
        "/api/auth/forgot-password",
        headers=csrf_headers(client),
        json={"email": "reset@p0.co"},
    )
    assert res.status_code == 200, res.text
    assert "reset_url" not in res.json()
