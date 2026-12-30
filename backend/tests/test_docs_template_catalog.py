"""Tests for the 90 templates converted from ALL DOC + POLICIES."""

from __future__ import annotations

import json
from pathlib import Path

from fastapi.testclient import TestClient

from app.db import SessionLocal
from app.models import Template
from app.services.content import parse_content
from tests.conftest import csrf_headers, register

DOCS_PATH = (
    Path(__file__).resolve().parents[1]
    / "template_import"
    / "docs_templates.json"
)


def _docs_rows() -> list[dict]:
    with open(DOCS_PATH, encoding="utf-8") as handle:
        return json.load(handle)


def test_all_docs_templates_are_seeded_and_valid(client: TestClient) -> None:
    rows = _docs_rows()
    assert len(rows) == 90

    slugs = {row["slug"] for row in rows}
    expected_categories = {
        "Legal & Contracts": 5,
        "Growth & Strategy": 2,
        "Company Policies": 50,
        "HR Letters & Forms": 15,
        "Employment Documents": 10,
        "Recruitment": 8,
    }
    assert expected_categories == {
        cat: sum(1 for row in rows if row["category"] == cat)
        for cat in set(expected_categories)
    }

    with SessionLocal() as db:
        templates = (
            db.query(Template)
            .filter(Template.is_builtin.is_(True), Template.slug.in_(slugs))
            .all()
        )
        assert len(templates) == 90
        by_slug = {template.slug: template for template in templates}
        for slug in slugs:
            template = by_slug[slug]
            parsed = parse_content(template.structure)
            assert parsed.content, f"{slug} has no content"
            assert template.description, f"{slug} has no description"
            assert isinstance(template.fields, list)


def test_docs_template_preview_fills_snake_case_placeholders(
    client: TestClient,
) -> None:
    register(client)
    templates = client.get("/api/templates").json()
    by_slug = {template["slug"]: template for template in templates}
    assert "legal-partnership-agreement" in by_slug
    partnership = by_slug["legal-partnership-agreement"]
    keys = [field["key"] for field in partnership["fields"]]
    assert "partner_1_name" in keys
    assert "non_compete_period" in keys
    assert all(field["key"] == field["key"].lower() for field in partnership["fields"])

    preview = client.post(
        f"/api/templates/{partnership['id']}/preview",
        json={
            "partner_1_name": "Ada Lovelace",
            "partner_2_name": "Grace Hopper",
        },
        headers=csrf_headers(client),
    )
    assert preview.status_code == 200, preview.text
    text = str(preview.json()["content"])
    assert "Ada Lovelace" in text
    assert "Grace Hopper" in text
    assert "{{" not in text


def test_create_document_from_docs_template(client: TestClient) -> None:
    register(client)
    templates = client.get("/api/templates").json()
    warning = next(t for t in templates if t["slug"] == "hr-warning-letter")
    values = {
        "employee_name": "Ada Lovelace",
        "employee_address": "1 Main Street",
        "issue_summary": "Repeated lateness",
        "company_name": "Acme Labs",
        "specific_issues": "Late arrivals",
        "issue_details": "Arrived late three times this month",
        "improvement_actions": "Follow the attendance policy",
        "improvement_timeframe": "30 days",
        "your_name": "Grace Hopper",
        "your_position": "HR Manager",
    }
    response = client.post(
        "/api/documents",
        json={"templateId": warning["id"], "source": values},
        headers=csrf_headers(client),
    )
    assert response.status_code == 201, response.text
    document = response.json()
    text = str(document["content"])
    assert "Repeated lateness" in text
    assert "Ada Lovelace" in text
    assert "Acme Labs" in text
    assert "{{" not in text


def test_docs_template_without_placeholders_can_create_document(
    client: TestClient,
) -> None:
    register(client)
    templates = client.get("/api/templates").json()
    checklist = next(
        t for t in templates if t["slug"] == "recruitment-onboarding-checklist"
    )
    assert checklist["fields"] == []
    response = client.post(
        "/api/documents",
        json={"templateId": checklist["id"]},
        headers=csrf_headers(client),
    )
    assert response.status_code == 201, response.text
    assert "Onboarding" in str(response.json()["content"])
