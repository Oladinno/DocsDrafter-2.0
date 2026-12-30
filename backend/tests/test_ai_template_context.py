"""The AI writing assistant receives template context for template documents."""

from __future__ import annotations

from fastapi.testclient import TestClient

from app.services.ai.operations import AIRequest, run_operation
from tests.conftest import csrf_headers, register


def _generate(client: TestClient, **payload) -> dict:
    response = client.post(
        "/api/ai/generate",
        json=payload,
        headers=csrf_headers(client),
    )
    assert response.status_code == 202, response.text
    job = response.json()
    polled = client.get(f"/api/jobs/{job['id']}").json()
    return {**job, **polled}


def test_ai_generate_loads_template_context_from_document(client: TestClient) -> None:
    register(client)
    templates = client.get("/api/templates").json()
    warning = next(t for t in templates if t["slug"] == "hr-warning-letter")

    created = client.post(
        "/api/documents",
        json={
            "templateId": warning["id"],
            "title": "Warning - Ada",
            "source": {
                "employee_name": "Ada Lovelace",
                "employee_address": "1 Main Street",
                "issue_summary": "Repeated lateness",
                "company_name": "Acme Labs",
            },
        },
        headers=csrf_headers(client),
    )
    assert created.status_code == 201, created.text
    document = created.json()

    job = _generate(
        client,
        operation="draft",
        documentId=document["id"],
        prompt="Rewrite this warning in a firmer but fair tone.",
    )
    assert job["status"] == "succeeded", job.get("error")
    payload = job["payload"]
    assert payload["template_id"] == warning["id"]
    assert payload["template_name"] == "Warning Letter"
    assert payload["template_category"] == "HR Letters & Forms"
    assert "Employee Name" in payload["template_fields"]
    assert "{{employee_name}}" in payload["template_fields"]
    assert "Subject: Warning Letter" in payload["template_outline"]
    assert "Ada Lovelace" in payload["surrounding"]
    assert payload["template_description"]


def test_ai_generate_has_no_template_context_for_blank_document(
    client: TestClient,
) -> None:
    register(client)
    created = client.post(
        "/api/documents",
        json={"title": "Blank one"},
        headers=csrf_headers(client),
    )
    assert created.status_code == 201, created.text
    document = created.json()

    job = _generate(
        client,
        operation="draft",
        documentId=document["id"],
        prompt="A memo about on-call rotations.",
    )
    assert job["status"] == "succeeded", job.get("error")
    payload = job["payload"]
    assert payload["template_id"] is None
    assert payload["template_name"] == ""
    assert payload["template_fields"] == ""
    assert payload["template_outline"] == ""


class CapturingProvider:
    name = "capturing"

    def __init__(self) -> None:
        self.calls: list[tuple[str, str, dict]] = []

    def complete_json(self, *, system: str, user: str, schema: dict) -> dict:
        self.calls.append((system, user, schema))
        return {
            "type": "doc",
            "content": [
                {
                    "type": "paragraph",
                    "content": [{"type": "text", "text": "Template-aware draft."}],
                }
            ],
        }


def test_ai_prompt_includes_template_instructions_for_draft() -> None:
    provider = CapturingProvider()
    result = run_operation(
        AIRequest(
            operation="draft",
            prompt="A warning letter for repeated lateness.",
            template_id="tpl-1",
            template_name="Warning Letter",
            template_category="HR Letters & Forms",
            template_description="Ready-to-use warning letter template.",
            template_fields="- Employee Name ({{employee_name}}, optional, string)",
            template_outline="# Warning Letter\nSubject: Warning Letter Regarding {{issue_summary}}",
        ),
        provider=provider,
    )
    assert result["plainText"] == "Template-aware draft."
    system, user, schema = provider.calls[0]
    assert "TEMPLATE CONTEXT" in system
    assert "Template: Warning Letter (category: HR Letters & Forms)" in system
    assert "Ready-to-use warning letter template." in system
    assert "Employee Name ({{employee_name}}" in system
    assert "Subject: Warning Letter Regarding {{issue_summary}}" in system
    assert "Follow the template's section order and heading hierarchy" in system
    assert "Do not output literal {{...}} placeholder tokens" in system
    assert "Active template: Warning Letter (HR Letters & Forms)" in user
    assert schema.get("properties")
    assert "template_context" not in system


def test_ai_prompt_tells_edits_to_preserve_template_placeholders() -> None:
    provider = CapturingProvider()
    run_operation(
        AIRequest(
            operation="rewrite",
            selection="Dear {{employee_name}}, you were late.",
            instructions="Make it firmer.",
            template_name="Warning Letter",
            template_outline="# Warning Letter\nDear {{employee_name}},",
        ),
        provider=provider,
    )
    system, user, _ = provider.calls[0]
    assert "Preserve any literal {{...}} placeholder tokens" in system
    assert "Selection:" in user
    assert "{{employee_name}}" in user


def test_ai_prompts_without_template_context_are_unchanged() -> None:
    provider = CapturingProvider()
    run_operation(
        AIRequest(operation="draft", prompt="A memo about on-call rotations."),
        provider=provider,
    )
    system, user, _ = provider.calls[0]
    assert "TEMPLATE CONTEXT" not in system
    assert "Active template:" not in user


def test_mock_draft_follows_template_sections() -> None:
    result = run_operation(
        AIRequest(
            operation="draft",
            prompt="A warning letter for repeated lateness.",
            template_id="tpl-1",
            template_name="Warning Letter",
            template_outline=(
                "# Warning Letter\n"
                "## Subject\n"
                "## Details of the concern\n"
                "## Required improvement"
            ),
        )
    )
    blocks = result["blocks"]
    headings = [
        b["content"][0]["text"]
        for b in blocks
        if b["type"] == "heading" and b.get("content")
    ]
    assert "Subject" in headings
    assert "Details of the concern" in headings
    assert "Required improvement" in headings
    assert "Background" not in headings
    assert "Warning Letter" in result["plainText"]
