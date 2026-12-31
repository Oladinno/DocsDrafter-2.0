"""HR onboarding review: submit -> pending review -> approve / reject -> resubmit."""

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


def _setup_employee(client: TestClient, email: str) -> tuple[str, str]:
    """Register a company (as HR owner), create + invite + activate an employee."""
    register(client, email=email, company_name="ReviewCo")
    csrf = csrf_headers(client)
    emp = client.post(
        "/api/employees",
        headers=csrf,
        json={
            "employeeCode": "R-1",
            "firstName": "Ada",
            "lastName": "Review",
            "email": "ada@review.co",
            "jobTitle": "Engineer",
        },
    )
    assert emp.status_code == 201, emp.text
    emp_id = emp.json()["id"]
    start = client.post(
        "/api/onboarding/start", headers=csrf, json={"employee_id": emp_id}
    )
    assert start.status_code == 201, start.text
    checklist = start.json()
    inv = client.post(
        "/api/onboarding/invitations", headers=csrf_headers(client),
        json={"employee_id": emp_id},
    )
    assert inv.status_code == 201, inv.text
    act = client.post(
        "/api/onboarding/activate",
        headers=csrf_headers(client),
        json={"token": inv.json()["activation_token"], "password": "ada-password-123"},
    )
    assert act.status_code == 200, act.text
    return emp_id, checklist["id"]


def _doc_task(client: TestClient, emp_csrf: dict) -> dict:
    checklists = client.get("/api/onboarding", headers=emp_csrf).json()
    assert checklists
    # Six-stage flow: employment_contracts has 3 upload slots (contract,
    # job description, guarantors form) and is submitted as one task.
    return next(
        t
        for t in checklists[0]["tasks"]
        if t.get("task_type") == "employment_contracts" or "contracts" in t["title"]
    )


def _upload(client: TestClient, csrf: dict, task_id: str) -> dict:
    """Upload all three employment-contract slots."""
    last = {}
    for slot in ("employment_contract", "job_description", "guarantors_form"):
        res = client.post(
            f"/api/onboarding/tasks/{task_id}/files/{slot}",
            headers=csrf,
            files={"file": (f"{slot}.png", TINY_PNG, "image/png")},
        )
        assert res.status_code == 200, (slot, res.text)
        last = res.json()
    return last


def _submit(client: TestClient, csrf: dict, task_id: str) -> dict:
    """Employee submits a document task for HR review (completed -> submitted)."""
    res = client.patch(
        f"/api/onboarding/tasks/{task_id}", headers=csrf, json={"status": "completed"}
    )
    assert res.status_code == 200, res.text
    return res.json()


def test_employee_cannot_self_complete_document_task(client: TestClient) -> None:
    _setup_employee(client, "hr@selfcomplete.co")
    emp_csrf = _login(client, "ada@review.co", "ada-password-123")
    task = _doc_task(client, emp_csrf)
    res = client.patch(
        f"/api/onboarding/tasks/{task['id']}",
        headers=emp_csrf,
        json={"status": "completed"},
    )
    # Origin six-stage flow: submitting without the required upload is rejected.
    assert res.status_code == 400, res.text
    assert "Upload" in res.json()["detail"]


def test_upload_submit_hr_reject_then_resubmit(client: TestClient) -> None:
    _setup_employee(client, "hr@reviewflow.co")

    # Employee uploads, then submits -> submitted + pending HR review
    emp_csrf = _login(client, "ada@review.co", "ada-password-123")
    task = _doc_task(client, emp_csrf)
    _upload(client, emp_csrf, task["id"])
    submitted = _submit(client, emp_csrf, task["id"])
    assert submitted["status"] == "submitted"
    assert submitted["review_status"] == "pending"
    after = _doc_task(client, emp_csrf)
    assert after["status"] == "submitted"

    # Employee cannot review own submission
    bad = client.patch(
        f"/api/onboarding/tasks/{task['id']}",
        headers=emp_csrf,
        json={"review_status": "approved"},
    )
    assert bad.status_code == 403

    # HR rejects with notes -> task goes back to employee (in_progress + rejected)
    hr_csrf = _login(client, "hr@reviewflow.co")
    rej = client.patch(
        f"/api/onboarding/tasks/{task['id']}",
        headers=hr_csrf,
        json={"review_status": "rejected", "review_notes": "Photo is blurry, please re-upload."},
    )
    assert rej.status_code == 200, rej.text
    assert rej.json()["review_status"] == "rejected"
    assert rej.json()["status"] == "rejected"

    # Employee sees the rejection reason
    emp_csrf = _login(client, "ada@review.co", "ada-password-123")
    seen = _doc_task(client, emp_csrf)
    assert seen["review_status"] == "rejected"
    assert "blurry" in seen["review_notes"]

    # Resubmission: upload again (rejected -> in_progress), then submit.
    # Submitting resets review to pending and clears notes.
    _upload(client, emp_csrf, task["id"])
    resubmitted = _submit(client, emp_csrf, task["id"])
    assert resubmitted["status"] == "submitted"
    assert resubmitted["review_status"] == "pending"
    resub = _doc_task(client, emp_csrf)
    assert resub["review_notes"] == ""

    # HR approves
    hr_csrf = _login(client, "hr@reviewflow.co")
    app = client.patch(
        f"/api/onboarding/tasks/{task['id']}",
        headers=hr_csrf,
        json={"review_status": "approved"},
    )
    assert app.status_code == 200, app.text
    assert app.json()["review_status"] == "approved"
    assert app.json()["status"] == "approved"


def test_policy_task_cannot_be_self_completed(client: TestClient) -> None:
    _setup_employee(client, "hr@policytask.co")
    hr_csrf = _login(client, "hr@policytask.co")

    templates = client.get("/api/templates", headers=hr_csrf).json()
    template = next(t for t in templates if t["category"] == "Company Policies")
    add = client.post(
        "/api/onboarding/policies/defaults",
        headers=hr_csrf,
        json={"template_id": template["id"], "kind": "policy"},
    )
    assert add.status_code == 201, add.text

    # A second employee gets the default policy task via assign-defaults
    csrf = csrf_headers(client)
    emp2 = client.post(
        "/api/employees",
        headers=csrf,
        json={
            "employeeCode": "R-2",
            "firstName": "Bob",
            "lastName": "Second",
            "email": "bob@review.co",
            "jobTitle": "Designer",
        },
    )
    assert emp2.status_code == 201, emp2.text
    emp2_id = emp2.json()["id"]
    start = client.post(
        "/api/onboarding/start", headers=csrf, json={"employee_id": emp2_id}
    )
    assert start.status_code == 201, start.text
    inv = client.post(
        "/api/onboarding/invitations", headers=csrf_headers(client),
        json={"employee_id": emp2_id},
    )
    client.post(
        "/api/onboarding/activate",
        headers=csrf_headers(client),
        json={"token": inv.json()["activation_token"], "password": "bob-password-123"},
    )

    bob_csrf = _login(client, "bob@review.co", "bob-password-123")
    checklists = client.get("/api/onboarding", headers=bob_csrf).json()
    policy_task = next(
        t for t in checklists[0]["tasks"] if t["policy_assignment_id"]
    )
    res = client.patch(
        f"/api/onboarding/tasks/{policy_task['id']}",
        headers=bob_csrf,
        json={"status": "completed"},
    )
    assert res.status_code == 422, res.text

    # Acknowledging the policy completes the task (existing behaviour, guarded here)
    policies = client.get("/api/onboarding/policies", headers=bob_csrf).json()
    ack = client.post(
        f"/api/onboarding/policies/{policies[0]['id']}/acknowledge", headers=bob_csrf
    )
    assert ack.status_code == 200, ack.text
    after = client.get("/api/onboarding", headers=bob_csrf).json()
    done_task = next(t for t in after[0]["tasks"] if t["id"] == policy_task["id"])
    assert done_task["status"] == "completed"
