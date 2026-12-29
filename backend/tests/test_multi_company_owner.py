from __future__ import annotations

from app.db import SessionLocal
from app.models import Company, CompanyMembership, Department, Employee, User
from app.security import hash_password


def _csrf(client) -> str:
    res = client.get("/api/auth/csrf")
    assert res.status_code == 200
    return res.json()["csrfToken"]


def test_owner_switch_company_and_isolation(client):
    csrf = _csrf(client)
    reg = client.post(
        "/api/auth/register",
        headers={"x-csrf-token": csrf},
        json={
            "email": "owner@multi.com",
            "password": "Password123!",
            "name": "Multi Owner",
            "companyName": "Alpha Corp",
        },
    )
    assert reg.status_code == 201
    data = reg.json()
    assert data["accountType"] == "owner"
    assert len(data["ownedCompanies"]) == 1

    owner_id = data["id"]
    with SessionLocal() as db:
        c1 = db.get(Company, data["companyId"])
        c1.status = "active"

        c2 = Company(name="Beta Ltd", slug="beta-ltd", status="active", owner_id=owner_id)
        other_company = Company(name="Gamma Inc", slug="gamma-inc", status="active")
        db.add_all([c2, other_company])
        db.flush()
        c2_id = c2.id
        other_id = other_company.id

        dept1 = Department(company_id=c1.id, name="Eng", code="ENG")
        dept2 = Department(company_id=c2.id, name="Sales", code="SLS")
        db.add_all([dept1, dept2])
        db.flush()

        emp1 = Employee(
            company_id=c1.id,
            department_id=dept1.id,
            employee_code="A-001",
            first_name="Alice",
            last_name="Alpha",
            email="alice@alpha.com",
            job_title="Engineer",
        )
        emp2 = Employee(
            company_id=c2.id,
            department_id=dept2.id,
            employee_code="B-001",
            first_name="Bob",
            last_name="Beta",
            email="bob@beta.com",
            job_title="Sales Rep",
        )
        db.add_all([emp1, emp2])
        db.commit()

    # Initially in Alpha Corp
    r1 = client.get("/api/employees")
    assert r1.status_code == 200
    assert [e["email"] for e in r1.json()["items"]] == ["alice@alpha.com"]

    # Switch to Beta Ltd
    csrf = _csrf(client)
    sw = client.post(
        "/api/auth/switch-company",
        headers={"x-csrf-token": csrf},
        json={"companyId": c2_id},
    )
    assert sw.status_code == 200
    assert sw.json()["company"]["id"] == c2_id

    r2 = client.get("/api/employees")
    assert r2.status_code == 200
    assert [e["email"] for e in r2.json()["items"]] == ["bob@beta.com"]

    # Cannot switch to unowned company
    bad = client.post(
        "/api/auth/switch-company",
        headers={"x-csrf-token": csrf},
        json={"companyId": other_id},
    )
    assert bad.status_code == 403


def test_hr_admin_cannot_switch_companies(client):
    with SessionLocal() as db:
        c1 = Company(name="HR Co 1", slug="hr-co-1", status="active")
        c2 = Company(name="HR Co 2", slug="hr-co-2", status="active")
        db.add_all([c1, c2])
        db.flush()
        c2_id = c2.id

        hr = User(
            email="hr@co1.com",
            password_hash=hash_password("Password123!"),
            name="HR Admin",
            account_type="hr_admin",
            role="hr_admin",
            company_id=c1.id,
        )
        db.add(hr)
        db.flush()
        db.add(CompanyMembership(user_id=hr.id, company_id=c1.id, role="hr_admin", is_active=True))
        db.commit()

    csrf = _csrf(client)
    login = client.post(
        "/api/auth/login",
        headers={"x-csrf-token": csrf},
        json={"email": "hr@co1.com", "password": "Password123!"},
    )
    assert login.status_code == 200
    assert login.json()["accountType"] == "hr_admin"
    assert login.json()["ownedCompanies"] == []

    sw = client.post(
        "/api/auth/switch-company",
        headers={"x-csrf-token": csrf},
        json={"companyId": c2_id},
    )
    assert sw.status_code == 403


def test_owner_without_companies_empty_workspace(client):
    with SessionLocal() as db:
        owner = User(
            email="empty@owner.com",
            password_hash=hash_password("Password123!"),
            name="Empty Owner",
            account_type="owner",
            role="company_admin",
            company_id=None,
        )
        db.add(owner)
        db.commit()

    csrf = _csrf(client)
    login = client.post(
        "/api/auth/login",
        headers={"x-csrf-token": csrf},
        json={"email": "empty@owner.com", "password": "Password123!"},
    )
    assert login.status_code == 200
    assert login.json()["company"] is None
    assert login.json()["ownedCompanies"] == []

    me = client.get("/api/auth/me")
    assert me.status_code == 200
    assert me.json()["company"] is None
