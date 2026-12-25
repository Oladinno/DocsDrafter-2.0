"""Tests for Centralized Document Repository, Company Branding, and Template Duplication."""

from __future__ import annotations

from fastapi.testclient import TestClient


def _register_and_activate(client: TestClient, email: str, company_name: str):
    from app.db import SessionLocal
    from app.models import Company

    r_csrf = client.get("/api/auth/csrf")
    csrf = r_csrf.cookies.get("dd_csrf") or r_csrf.json().get("csrfToken") or r_csrf.json().get("csrf_token")
    res = client.post(
        "/api/auth/register",
        headers={"X-CSRF-Token": csrf},
        json={
            "email": email,
            "password": "Password123!",
            "name": "Admin User",
            "company_name": company_name,
        },
    )
    assert res.status_code == 201, res.text
    csrf = res.cookies.get("dd_csrf") or client.cookies.get("dd_csrf") or csrf
    data = res.json()
    company_id = data.get("companyId") or data.get("company_id")
    with SessionLocal() as db:
        comp = db.get(Company, company_id)
        comp.status = "active"
        db.commit()
    return csrf, company_id


def test_repository_upload_versions_and_isolation(client: TestClient):
    csrf_a, _ = _register_and_activate(client, "repoadmin@a.com", "Company A")

    # Create folder
    f_res = client.post(
        "/api/repository/folders",
        headers={"X-CSRF-Token": csrf_a},
        json={"name": "HR Policies", "scope": "company"},
    )
    assert f_res.status_code == 201
    folder_id = f_res.json()["id"]

    # Reject invalid PDF magic bytes
    bad = client.post(
        "/api/repository/files/upload",
        headers={"X-CSRF-Token": csrf_a},
        files={"files": ("fake.pdf", b"not-a-pdf", "application/pdf")},
        data={"folder_id": folder_id},
    )
    assert bad.status_code == 415

    # Upload valid PDF
    up = client.post(
        "/api/repository/files/upload",
        headers={"X-CSRF-Token": csrf_a},
        files={"files": ("policy.pdf", b"%PDF-1.4\n1 0 obj\n<<>>\nendobj\n", "application/pdf")},
        data={"folder_id": folder_id, "category_slug": "company-policies"},
    )
    assert up.status_code == 201, up.text
    file_id = up.json()[0]["id"]

    # Download
    dl = client.get(f"/api/repository/files/{file_id}/download")
    assert dl.status_code == 200
    assert dl.content.startswith(b"%PDF-1.4")

    # Replace file (v2)
    rep = client.post(
        f"/api/repository/files/{file_id}/replace",
        headers={"X-CSRF-Token": csrf_a},
        files={"file": ("policy-v2.pdf", b"%PDF-1.4\n%v2\n", "application/pdf")},
        data={"note": "Updated policy"},
    )
    assert rep.status_code == 200
    assert rep.json()["version_counter"] == 2

    # List versions & restore v1
    vers = client.get(f"/api/repository/files/{file_id}/versions").json()
    assert len(vers) == 2
    v1_id = [v["id"] for v in vers if v["version_number"] == 1][0]
    rest = client.post(
        f"/api/repository/files/{file_id}/versions/{v1_id}/restore",
        headers={"X-CSRF-Token": csrf_a},
    )
    assert rest.status_code == 200
    assert rest.json()["version_counter"] == 3

    # Tenant isolation: Company B cannot access Company A's file
    csrf_b, _ = _register_and_activate(client, "repoadmin@b.com", "Company B")
    cross = client.get(f"/api/repository/files/{file_id}")
    assert cross.status_code == 404


def test_company_template_duplicate_patch_and_delete(client: TestClient):
    csrf, _ = _register_and_activate(client, "tpladmin@a.com", "Template Co")

    created = client.post(
        "/api/templates",
        headers={"X-CSRF-Token": csrf},
        json={
            "name": "Custom Memo",
            "description": "Internal memo",
            "category": "HR",
            "structure": {
                "type": "doc",
                "content": [
                    {"type": "paragraph", "content": [{"type": "text", "text": "Memo body"}]}
                ],
            },
        },
    )
    assert created.status_code == 201, created.text
    template_id = created.json()["id"]

    dup = client.post(
        f"/api/templates/{template_id}/duplicate",
        headers={"X-CSRF-Token": csrf},
    )
    assert dup.status_code == 201, dup.text
    dup_id = dup.json()["id"]
    assert dup_id != template_id
    assert dup.json()["name"].endswith("(Copy)")

    patched = client.patch(
        f"/api/templates/{dup_id}",
        headers={"X-CSRF-Token": csrf},
        json={"name": "Renamed Memo"},
    )
    assert patched.status_code == 200, patched.text
    assert patched.json()["name"] == "Renamed Memo"

    deleted = client.delete(
        f"/api/templates/{dup_id}",
        headers={"X-CSRF-Token": csrf},
    )
    assert deleted.status_code == 204


def test_company_branding_and_letterheads(client: TestClient):
    csrf, _ = _register_and_activate(client, "brand@a.com", "Brand Co")

    b_get = client.get("/api/company/branding")
    assert b_get.status_code == 200
    assert b_get.json()["company_name"] == "Brand Co"

    b_patch = client.patch(
        "/api/company/branding",
        headers={"X-CSRF-Token": csrf},
        json={"primary_color": "#112233", "website": "https://brand.co"},
    )
    assert b_patch.status_code == 200
    assert b_patch.json()["primary_color"] == "#112233"

    lh = client.post(
        "/api/company/branding/letterheads",
        headers={"X-CSRF-Token": csrf},
        json={"name": "Corporate", "is_default": True, "footer_text": "Confidential"},
    )
    assert lh.status_code == 201
    assert lh.json()["is_default"] is True
