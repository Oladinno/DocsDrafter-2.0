"""End-to-end tests for Recruitment Completion (Public Careers, ATS, Interviews, Hire->Employee)."""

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
            "name": "HR Admin",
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
        slug = comp.slug
        db.commit()
    return csrf, company_id, slug


def test_full_recruitment_lifecycle(client: TestClient):
    csrf, _, company_slug = _register_and_activate(client, "hr@acme.com", "Acme Corp")

    # 1. Create & publish job
    j_res = client.post(
        "/api/recruitment/jobs",
        headers={"X-CSRF-Token": csrf},
        json={
            "title": "Backend Engineer",
            "location": "Remote",
            "employment_type": "full_time",
            "description": "Build APIs",
            "requirements": "Python, FastAPI",
            "status": "open",
        },
    )
    assert j_res.status_code == 201, j_res.text
    job_id = j_res.json()["id"]

    pub = client.post(f"/api/recruitment/jobs/{job_id}/publish", headers={"X-CSRF-Token": csrf})
    assert pub.status_code == 200
    job_slug = pub.json()["slug"]

    # 2. Public career portal & job detail
    portal = client.get(f"/api/careers/{company_slug}")
    assert portal.status_code == 200
    assert len(portal.json()["jobs"]) == 1

    detail = client.get(f"/api/careers/{company_slug}/jobs/{job_slug}")
    assert detail.status_code == 200
    assert detail.json()["accepting_applications"] is True

    # 3. Public application + CV upload
    apply_res = client.post(
        f"/api/careers/{company_slug}/jobs/{job_slug}/apply",
        data={
            "full_name": "Jane Doe",
            "email": "jane@example.com",
            "phone": "+1234567890",
            "location": "Lagos",
        },
        files={"cv": ("jane_cv.pdf", b"%PDF-1.4\n%CV\n", "application/pdf")},
    )
    assert apply_res.status_code == 201, apply_res.text
    assert apply_res.json()["reference_code"].startswith("APP-")

    # 4. Duplicate application prevention
    dup_res = client.post(
        f"/api/careers/{company_slug}/jobs/{job_slug}/apply",
        data={"full_name": "Jane Doe", "email": "jane@example.com", "phone": "+1234567890"},
        files={"cv": ("jane_cv.pdf", b"%PDF-1.4\n%CV\n", "application/pdf")},
    )
    assert dup_res.status_code == 409

    # 5. List applications, add note, schedule interview & submit feedback
    apps = client.get("/api/recruitment/applications").json()
    assert len(apps) == 1
    app_id = apps[0]["id"]

    note = client.post(
        f"/api/recruitment/applications/{app_id}/notes",
        headers={"X-CSRF-Token": csrf},
        json={"content": "Strong FastAPI background"},
    )
    assert note.status_code == 201

    iv = client.post(
        "/api/recruitment/interviews",
        headers={"X-CSRF-Token": csrf},
        json={
            "application_id": app_id,
            "title": "Technical Screen",
            "scheduled_date": "2026-12-30",
            "start_time": "10:00",
            "end_time": "11:00",
            "format": "video",
        },
    )
    assert iv.status_code == 201
    iv_id = iv.json()["id"]

    fb = client.post(
        f"/api/recruitment/interviews/{iv_id}/feedback",
        headers={"X-CSRF-Token": csrf},
        json={"comments": "Great problem solving", "recommendation": "strong_yes", "rating": 5},
    )
    assert fb.status_code == 201

    # 6. Move to hired, update offer status, and convert to employee
    st = client.patch(
        f"/api/recruitment/applications/{app_id}/stage",
        headers={"X-CSRF-Token": csrf},
        json={"stage": "hired"},
    )
    assert st.status_code == 200

    conv = client.post(
        f"/api/recruitment/applications/{app_id}/convert-to-employee",
        headers={"X-CSRF-Token": csrf},
        json={"employment_type": "full_time", "salary": 120000, "currency": "USD"},
    )
    assert conv.status_code == 201, conv.text
    assert conv.json()["employment_status"] == "onboarding"

    # Prevent duplicate conversion
    conv_dup = client.post(
        f"/api/recruitment/applications/{app_id}/convert-to-employee",
        headers={"X-CSRF-Token": csrf},
        json={},
    )
    assert conv_dup.status_code == 409

    # 7. Stats & notifications
    stats = client.get("/api/recruitment/stats").json()
    assert stats["hired"] == 1
    notifs = client.get("/api/recruitment/notifications").json()
    assert len(notifs) >= 1
