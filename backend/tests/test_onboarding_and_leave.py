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
    assert checklist["total_tasks"] == 6
    assert checklist["completion_percentage"] == 0
    titles = [t["title"] for t in checklist["tasks"]]
    assert "Sign employment contracts" in titles
    assert "Upload government ID" in titles
    assert "Employee Handbook & Company policies" in titles
    assert "Company profile" in titles
    assert "Provision workspace & tools" in titles
    assert "Complete personal profile" in titles
    contracts = next(t for t in checklist["tasks"] if t["task_type"] == "employment_contracts")
    assert [s["label"] for s in contracts["slots"]] == [
        "Employment Contract",
        "Job Description",
        "Guarantors Form",
    ]

    # HR marks the first task complete
    task_id = checklist["tasks"][0]["id"]
    t_res = client.patch(
        f"/api/onboarding/tasks/{task_id}",
        headers=csrf,
        json={"status": "completed"},
    )
    assert t_res.status_code == 200, t_res.text
    assert t_res.json()["completion_percentage"] == 17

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

    # Completion is gated: HR must approve every remaining task first
    gated = client.post(
        f"/api/onboarding/{checklist['id']}/complete",
        headers=csrf_headers(client),
    )
    assert gated.status_code == 422, gated.text
    hr_csrf = csrf_headers(client)
    current = client.get("/api/onboarding", headers=hr_csrf).json()
    for task in current[0]["tasks"]:
        if task["status"] not in ("approved", "completed"):
            approve = client.patch(
                f"/api/onboarding/tasks/{task['id']}",
                headers=hr_csrf,
                json={"status": "approved"},
            )
            assert approve.status_code == 200, approve.text

    # Complete onboarding -> employee becomes active + notification sent
    comp_res = client.post(
        f"/api/onboarding/{checklist['id']}/complete",
        headers=csrf_headers(client),
    )
    assert comp_res.status_code == 200, comp_res.text
    assert comp_res.json()["employee_status"] == "active"


def test_onboarding_progress_submission_and_hr_review(client: TestClient) -> None:
    register(client, email="hr3@gamma.com", company_name="Gamma Corp")
    csrf = csrf_headers(client)

    emp_res = client.post(
        "/api/employees",
        headers=csrf,
        json={
            "employeeCode": "EMP-300",
            "firstName": "Nora",
            "lastName": "Bello",
            "email": "nora.bello@gamma.com",
            "jobTitle": "Analyst",
            "employmentStatus": "onboarding",
        },
    )
    assert emp_res.status_code == 201, emp_res.text
    emp_id = emp_res.json()["id"]

    ob_res = client.post("/api/onboarding/start", headers=csrf, json={"employee_id": emp_id})
    assert ob_res.status_code == 201, ob_res.text
    checklist = ob_res.json()
    personal = next(t for t in checklist["tasks"] if t["task_type"] == "personal_profile")
    gov_id = next(t for t in checklist["tasks"] if t["task_type"] == "government_id")

    inv_res = client.post("/api/onboarding/invitations", headers=csrf, json={"employee_id": emp_id})
    token = inv_res.json()["activation_token"]
    client.post(
        "/api/onboarding/activate",
        headers=csrf_headers(client),
        json={"token": token, "password": "StrongPassword123!"},
    )
    client.post(
        "/api/auth/login",
        headers=csrf_headers(client),
        json={"email": "nora.bello@gamma.com", "password": "StrongPassword123!"},
    )
    emp_csrf = csrf_headers(client)

    dash = client.get("/api/ess/dashboard")
    assert dash.status_code == 200, dash.text
    onboarding = dash.json()["onboarding"]
    assert onboarding["completion_percentage"] == 0
    assert onboarding["total_tasks"] == 6

    # Employee submits a task without a required document -> blocked
    no_doc = client.patch(
        f"/api/onboarding/tasks/{gov_id['id']}",
        headers=emp_csrf,
        json={"status": "submitted"},
    )
    assert no_doc.status_code == 400

    # Personal profile needs the form filled first
    no_form = client.patch(
        f"/api/onboarding/tasks/{personal['id']}",
        headers=emp_csrf,
        json={"status": "submitted"},
    )
    assert no_form.status_code == 400
    filled = client.patch(
        f"/api/onboarding/tasks/{personal['id']}",
        headers=emp_csrf,
        json={
            "profile_data": {
                "phone": "08012345678",
                "address": "12 Main Street",
                "emergency_contact_name": "Ada Bello",
                "emergency_contact_phone": "08087654321",
                "emergency_contact_relationship": "Sister",
            }
        },
    )
    assert filled.status_code == 200, filled.text
    assert filled.json()["task"]["profile_data"]["emergency_contact_relationship"] == "Sister"

    # Employee submits the filled task -> Submitted, not yet approved
    sub = client.patch(
        f"/api/onboarding/tasks/{personal['id']}",
        headers=emp_csrf,
        json={"status": "submitted"},
    )
    assert sub.status_code == 200, sub.text
    assert sub.json()["status"] == "submitted"
    assert sub.json()["completion_percentage"] == 0

    # Employee cannot approve own task
    self_approve = client.patch(
        f"/api/onboarding/tasks/{personal['id']}",
        headers=emp_csrf,
        json={"review_status": "approved"},
    )
    assert self_approve.status_code == 403

    # HR approves the submission -> progress updates
    client.post(
        "/api/auth/login",
        headers=csrf_headers(client),
        json={"email": "hr3@gamma.com", "password": "correct-horse-battery"},
    )
    hr_csrf = csrf_headers(client)
    approve = client.patch(
        f"/api/onboarding/tasks/{personal['id']}",
        headers=hr_csrf,
        json={"review_status": "approved", "review_notes": "Looks good"},
    )
    assert approve.status_code == 200, approve.text
    assert approve.json()["status"] == "approved"
    assert approve.json()["completion_percentage"] == 17

    # HR submits gov ID only after uploads exist
    hr_no_upload = client.patch(
        f"/api/onboarding/tasks/{gov_id['id']}",
        headers=hr_csrf,
        json={"status": "submitted"},
    )
    assert hr_no_upload.status_code == 400
    client.post(
        "/api/auth/login",
        headers=csrf_headers(client),
        json={"email": "nora.bello@gamma.com", "password": "StrongPassword123!"},
    )
    emp_csrf = csrf_headers(client)
    bad_nin = client.patch(
        f"/api/onboarding/tasks/{gov_id['id']}",
        headers=emp_csrf,
        json={"employee_nin": "123"},
    )
    assert bad_nin.status_code == 400
    assert "11 digits" in bad_nin.json()["detail"]
    for slot_name in ("employee_id", "guarantor_id"):
        up = client.post(
            f"/api/onboarding/tasks/{gov_id['id']}/files/{slot_name}",
            headers=emp_csrf,
            files={"file": (f"{slot_name}.pdf", b"%PDF-1.4\n%id\n", "application/pdf")},
        )
        assert up.status_code == 200, up.text
    both_missing = client.patch(
        f"/api/onboarding/tasks/{gov_id['id']}",
        headers=emp_csrf,
        json={"status": "submitted"},
    )
    assert both_missing.status_code == 400
    nins = client.patch(
        f"/api/onboarding/tasks/{gov_id['id']}",
        headers=emp_csrf,
        json={"employee_nin": "12345678901", "guarantor_nin": "10987654321"},
    )
    assert nins.status_code == 200, nins.text
    assert nins.json()["task"]["employee_nin"] == "12345678901"
    sub_gov = client.patch(
        f"/api/onboarding/tasks/{gov_id['id']}",
        headers=emp_csrf,
        json={"status": "submitted"},
    )
    assert sub_gov.status_code == 200, sub_gov.text

    # HR logs in and rejects the submission with a note
    client.post(
        "/api/auth/login",
        headers=csrf_headers(client),
        json={"email": "hr3@gamma.com", "password": "correct-horse-battery"},
    )
    hr_csrf = csrf_headers(client)
    reject = client.patch(
        f"/api/onboarding/tasks/{gov_id['id']}",
        headers=hr_csrf,
        json={"review_status": "rejected", "review_notes": "NIN is not clear"},
    )
    assert reject.status_code == 200, reject.text
    assert reject.json()["status"] == "rejected"
    assert reject.json()["review_notes"] == "NIN is not clear"

    # Employee sees the review outcome and updated progress
    client.post(
        "/api/auth/login",
        headers=csrf_headers(client),
        json={"email": "nora.bello@gamma.com", "password": "StrongPassword123!"},
    )
    dash2 = client.get("/api/ess/dashboard").json()["onboarding"]
    assert dash2["completion_percentage"] == 17
    by_id = {t["id"]: t for t in dash2["tasks"]}
    assert by_id[personal["id"]]["status"] == "approved"
    assert by_id[gov_id["id"]]["status"] == "rejected"
    assert by_id[gov_id["id"]]["review_notes"] == "NIN is not clear"
    assert by_id[gov_id["id"]]["employee_nin"] == "12345678901"
    assert by_id[gov_id["id"]]["guarantor_nin"] == "10987654321"
    assert len([s for s in by_id[gov_id["id"]]["slots"] if s["uploaded"]]) == 2


def _start_and_activate(client: TestClient, email: str, company: str, code: str) -> tuple[dict, dict]:
    register(client, email=email, company_name=company)
    csrf = csrf_headers(client)
    emp_res = client.post(
        "/api/employees",
        headers=csrf,
        json={
            "employeeCode": code,
            "firstName": "Test",
            "lastName": "User",
            "email": email.replace("hr", "emp"),
            "jobTitle": "Staff",
            "employmentStatus": "onboarding",
        },
    )
    assert emp_res.status_code == 201, emp_res.text
    emp_id = emp_res.json()["id"]
    ob = client.post("/api/onboarding/start", headers=csrf, json={"employee_id": emp_id})
    assert ob.status_code == 201, ob.text
    inv = client.post("/api/onboarding/invitations", headers=csrf, json={"employee_id": emp_id})
    token = inv.json()["activation_token"]
    emp_email = email.replace("hr", "emp")
    client.post(
        "/api/onboarding/activate",
        headers=csrf_headers(client),
        json={"token": token, "password": "StrongPassword123!"},
    )
    client.post(
        "/api/auth/login",
        headers=csrf_headers(client),
        json={"email": emp_email, "password": "StrongPassword123!"},
    )
    emp_csrf = csrf_headers(client)
    return ob.json(), emp_csrf


def _login_hr(client: TestClient, email: str) -> dict[str, str]:
    client.post(
        "/api/auth/login",
        headers=csrf_headers(client),
        json={"email": email, "password": "correct-horse-battery"},
    )
    return csrf_headers(client)


def _upload(client: TestClient, task_id: str, slot: str, csrf: dict[str, str], name: str | None = None) -> object:
    return client.post(
        f"/api/onboarding/tasks/{task_id}/files/{slot}",
        headers=csrf,
        files={"file": (name or f"{slot}.pdf", b"%PDF-1.4\n%doc\n", "application/pdf")},
    )


def test_employment_contract_slots_and_acknowledgement_flow(client: TestClient) -> None:
    checklist, emp_csrf = _start_and_activate(client, "hr5@delta.com", "Delta Corp", "EMP-500")
    contracts = next(t for t in checklist["tasks"] if t["task_type"] == "employment_contracts")
    handbook = next(t for t in checklist["tasks"] if t["task_type"] == "handbook")
    profile = next(t for t in checklist["tasks"] if t["task_type"] == "company_profile")

    # Employee uploads one slot only -> submit blocked
    first = _upload(client, contracts["id"], "employment_contract", emp_csrf)
    assert first.status_code == 200, first.text
    blocked = client.patch(
        f"/api/onboarding/tasks/{contracts['id']}",
        headers=emp_csrf,
        json={"status": "submitted"},
    )
    assert blocked.status_code == 400

    # Upload the other two slots; the first slot stays in place
    assert _upload(client, contracts["id"], "job_description", emp_csrf).status_code == 200
    assert _upload(client, contracts["id"], "guarantors_form", emp_csrf).status_code == 200
    rows = client.get("/api/onboarding").json()[0]
    c_row = next(t for t in rows["tasks"] if t["id"] == contracts["id"])
    uploaded = {s["key"]: s["file_id"] for s in c_row["slots"] if s["uploaded"]}
    assert set(uploaded) == {"employment_contract", "job_description", "guarantors_form"}
    assert len(set(uploaded.values())) == 3

    # Replacing one slot keeps the other slots
    job_before = uploaded["job_description"]
    assert _upload(client, contracts["id"], "guarantors_form", emp_csrf, "guarantors-v2.pdf").status_code == 200
    rows = client.get("/api/onboarding").json()[0]
    c_row = next(t for t in rows["tasks"] if t["id"] == contracts["id"])
    slots = {s["key"]: s for s in c_row["slots"]}
    assert slots["job_description"]["file_id"] == job_before
    assert len(c_row["files"]) == 3

    submitted = client.patch(
        f"/api/onboarding/tasks/{contracts['id']}",
        headers=emp_csrf,
        json={"status": "submitted"},
    )
    assert submitted.status_code == 200, submitted.text

    # Employee cannot upload HR documents and cannot acknowledge before HR uploads
    hr_slot = _upload(client, handbook["id"], "handbook", emp_csrf)
    assert hr_slot.status_code == 403
    early_ack = client.post(f"/api/onboarding/tasks/{handbook['id']}/acknowledge", headers=emp_csrf)
    assert early_ack.status_code == 400

    # HR uploads handbook and submits, then employee acknowledges -> approved
    hr_csrf = _login_hr(client, "hr5@delta.com")
    hr_submit_blocked = client.patch(
        f"/api/onboarding/tasks/{handbook['id']}",
        headers=hr_csrf,
        json={"status": "submitted"},
    )
    assert hr_submit_blocked.status_code == 400
    assert _upload(client, handbook["id"], "handbook", hr_csrf).status_code == 200
    assert _upload(client, handbook["id"], "company_policy", hr_csrf).status_code == 200
    hr_submit = client.patch(
        f"/api/onboarding/tasks/{handbook['id']}",
        headers=hr_csrf,
        json={"status": "submitted"},
    )
    assert hr_submit.status_code == 200, hr_submit.text

    # Company profile: HR uploads and submits
    assert client.patch(
        f"/api/onboarding/tasks/{profile['id']}",
        headers=hr_csrf,
        json={"status": "submitted"},
    ).status_code == 400
    assert _upload(client, profile["id"], "company_profile", hr_csrf).status_code == 200
    assert client.patch(
        f"/api/onboarding/tasks/{profile['id']}",
        headers=hr_csrf,
        json={"status": "submitted"},
    ).status_code == 200

    # Employee sees the HR documents and acknowledges both tasks
    client.post(
        "/api/auth/login",
        headers=csrf_headers(client),
        json={"email": "emp5@delta.com", "password": "StrongPassword123!"},
    )
    emp_csrf = csrf_headers(client)
    dash = client.get("/api/ess/dashboard").json()["onboarding"]
    hb = next(t for t in dash["tasks"] if t["id"] == handbook["id"])
    assert len([s for s in hb["slots"] if s["uploaded"]]) == 2
    cp = next(t for t in dash["tasks"] if t["id"] == profile["id"])
    assert cp["slots"][0]["uploaded"] is True
    ack1 = client.post(f"/api/onboarding/tasks/{handbook['id']}/acknowledge", headers=emp_csrf)
    assert ack1.status_code == 200, ack1.text
    assert ack1.json()["status"] == "approved"
    ack2 = client.post(f"/api/onboarding/tasks/{profile['id']}/acknowledge", headers=emp_csrf)
    assert ack2.status_code == 200, ack2.text
    assert ack2.json()["completion_percentage"] == 33


def test_existing_checklist_gets_new_tasks_on_read(client: TestClient) -> None:
    from sqlalchemy import select

    from app.models import OnboardingChecklist, OnboardingTask, UploadedFile
    from app.db import SessionLocal

    register(client, email="hr6@eps.com", company_name="Eps Corp")
    csrf = csrf_headers(client)
    emp_res = client.post(
        "/api/employees",
        headers=csrf,
        json={
            "employeeCode": "EMP-600",
            "firstName": "Old",
            "lastName": "Checklist",
            "email": "old@eps.com",
            "jobTitle": "Staff",
            "employmentStatus": "onboarding",
        },
    )
    emp_id = emp_res.json()["id"]
    with SessionLocal() as db:
        from app.models import Employee

        emp = db.get(Employee, emp_id)
        company_id = emp.company_id
        old_file = UploadedFile(
            company_id=company_id,
            employee_id=emp_id,
            category_slug="general",
            title="old-contract.pdf",
            original_filename="old-contract.pdf",
            mime_type="application/pdf",
            extension="pdf",
            storage_backend="local",
            storage_key="old/contract.pdf",
            access_level="employee",
        )
        db.add(old_file)
        db.flush()
        checklist = OnboardingChecklist(company_id=company_id, employee_id=emp_id, status="in_progress")
        db.add(checklist)
        db.flush()
        db.add(
            OnboardingTask(
                checklist_id=checklist.id,
                company_id=company_id,
                title="Sign employment documents",
                assignee_role="employee",
                requires_document=False,
                status="approved",
                document_file_id=old_file.id,
            )
        )
        db.add(
            OnboardingTask(
                checklist_id=checklist.id,
                company_id=company_id,
                title="Complete workspace and tools provisioning",
                assignee_role="hr",
                status="pending",
            )
        )
        db.commit()

    rows = client.get("/api/onboarding").json()
    upgraded = rows[0]
    assert upgraded["total_tasks"] == 6
    by_type = {t["task_type"]: t for t in upgraded["tasks"]}
    assert set(by_type) == {
        "employment_contracts",
        "government_id",
        "handbook",
        "company_profile",
        "workspace_tools",
        "personal_profile",
    }
    contracts = by_type["employment_contracts"]
    assert contracts["title"] == "Sign employment contracts"
    assert contracts["status"] == "approved"
    assert contracts["slots"][0]["uploaded"] is True
    assert contracts["slots"][0]["title"] == "old-contract.pdf"
    assert upgraded["completion_percentage"] == 17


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
