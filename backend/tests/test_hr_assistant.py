"""Permission-aware HR assistant endpoint tests."""

from __future__ import annotations

from fastapi.testclient import TestClient

from tests.conftest import csrf_headers, register


def _ask(client: TestClient, question: str, csrf: dict[str, str]) -> dict:
    response = client.post(
        "/api/assistant/ask",
        json={"question": question},
        headers=csrf,
    )
    assert response.status_code == 200, response.text
    return response.json()


def test_hr_assistant_answers_from_authorized_workspace_data(client: TestClient) -> None:
    register(client, email="assistant-hr@acme.com", company_name="Assistant Co")
    csrf = csrf_headers(client)

    dept_res = client.post(
        "/api/departments",
        headers=csrf,
        json={"name": "Engineering", "code": "ENG", "description": "Product engineering"},
    )
    assert dept_res.status_code == 201, dept_res.text
    dept_id = dept_res.json()["id"]

    for code, first, last, email in (
        ("A-1", "Jane", "Doe", "jane@assistant.example"),
        ("A-2", "John", "Smith", "john@assistant.example"),
    ):
        emp_res = client.post(
            "/api/employees",
            headers=csrf,
            json={
                "employeeCode": code,
                "firstName": first,
                "lastName": last,
                "email": email,
                "jobTitle": "Engineer",
                "departmentId": dept_id,
            },
        )
        assert emp_res.status_code == 201, emp_res.text
        if first == "Jane":
            jane_id = emp_res.json()["id"]

    leave_res = client.post(
        "/api/leave/types",
        headers=csrf,
        json={"name": "Annual Leave", "code": "ANNUAL", "default_days": 20, "is_paid": True},
    )
    assert leave_res.status_code == 201, leave_res.text

    onboard_res = client.post(
        "/api/onboarding/start",
        headers=csrf,
        json={"employee_id": jane_id},
    )
    assert onboard_res.status_code == 201, onboard_res.text

    count_answer = _ask(
        client, "How many employees are in the engineering department?", csrf
    )
    assert "2 employees" in count_answer["answer"]
    assert "Engineering" in count_answer["answer"]

    policy_answer = _ask(client, "What is our company's leave policy?", csrf)
    assert "Annual Leave" in policy_answer["answer"]
    assert "20 days" in policy_answer["answer"]

    onboarding_answer = _ask(
        client, "What is the onboarding status of Jane Doe?", csrf
    )
    assert "Jane Doe" in onboarding_answer["answer"]
    assert "0%" in onboarding_answer["answer"]
    assert onboarding_answer["items"]

    letter_answer = _ask(client, "Help me generate an employment letter.", csrf)
    assert "DocsDrafter" in letter_answer["answer"]
    assert any(link["href"] == "/documents" for link in letter_answer["links"])

    contract_answer = _ask(
        client, "Show employees whose contracts are expiring.", csrf
    )
    assert "not tracked" in contract_answer["answer"]
    assert any(item["label"] == "Jane Doe" for item in contract_answer["items"])


def test_hr_assistant_respects_employee_permissions(client: TestClient) -> None:
    register(client, email="assistant-owner@acme.com", company_name="Perm Co")
    csrf = csrf_headers(client)

    dept_res = client.post(
        "/api/departments",
        headers=csrf,
        json={"name": "Engineering", "code": "ENG", "description": ""},
    )
    assert dept_res.status_code == 201, dept_res.text
    dept_id = dept_res.json()["id"]

    emp_res = client.post(
        "/api/employees",
        headers=csrf,
        json={
            "employeeCode": "P-1",
            "firstName": "Jane",
            "lastName": "Doe",
            "email": "jane.perm@acme.example",
            "jobTitle": "Engineer",
            "departmentId": dept_id,
        },
    )
    assert emp_res.status_code == 201, emp_res.text
    emp_id = emp_res.json()["id"]

    other_res = client.post(
        "/api/employees",
        headers=csrf,
        json={
            "employeeCode": "P-2",
            "firstName": "Other",
            "lastName": "Person",
            "email": "other.perm@acme.example",
            "jobTitle": "Engineer",
            "departmentId": dept_id,
        },
    )
    assert other_res.status_code == 201, other_res.text

    inv_res = client.post(
        "/api/onboarding/invitations",
        headers=csrf,
        json={"employee_id": emp_id},
    )
    assert inv_res.status_code == 201, inv_res.text
    token = inv_res.json()["activation_token"]
    act_res = client.post(
        "/api/onboarding/activate",
        headers=csrf_headers(client),
        json={"token": token, "password": "StrongPassword123!"},
    )
    assert act_res.status_code == 200, act_res.text
    client.post(
        "/api/auth/login",
        headers=csrf_headers(client),
        json={"email": "jane.perm@acme.example", "password": "StrongPassword123!"},
    )
    emp_csrf = csrf_headers(client)

    denied_letter = _ask(client, "Help me generate an employment letter.", emp_csrf)
    assert "available to company and HR admins" in denied_letter["answer"]
    assert not any(link["href"] == "/documents" for link in denied_letter["links"])

    denied_onboarding = _ask(
        client, "What is the onboarding status of Other Person?", emp_csrf
    )
    assert "only view onboarding status for your own" in denied_onboarding["answer"]
    assert not denied_onboarding["items"]

    # Employee directory is authorized for this role.
    count_answer = _ask(
        client, "How many employees are in the engineering department?", emp_csrf
    )
    assert "2 employees" in count_answer["answer"]


def test_hr_assistant_denies_recruiter_employee_and_onboarding_queries(
    client: TestClient,
) -> None:
    register(client, email="assistant-rec-owner@acme.com", company_name="Recruit Perm Co")
    csrf = csrf_headers(client)
    member_res = client.post(
        "/api/company/users",
        headers=csrf,
        json={
            "email": "recruiter@acme.example",
            "name": "Recruiter",
            "password": "StrongPassword123!",
            "role": "recruiter",
        },
    )
    assert member_res.status_code == 201, member_res.text
    client.post(
        "/api/auth/login",
        headers=csrf_headers(client),
        json={"email": "recruiter@acme.example", "password": "StrongPassword123!"},
    )
    rec_csrf = csrf_headers(client)

    count_answer = _ask(
        client, "How many employees are in the engineering department?", rec_csrf
    )
    assert "do not have permission" in count_answer["answer"]

    onboarding_answer = _ask(
        client, "What is the onboarding status of Jane Doe?", rec_csrf
    )
    assert "do not have permission" in onboarding_answer["answer"]
    assert not onboarding_answer["items"]

    contract_answer = _ask(
        client, "Show employees whose contracts are expiring.", rec_csrf
    )
    assert "not tracked" in contract_answer["answer"]
    assert not contract_answer["items"]
