"""add companies and tenancy

Revision ID: d4e8b2c01a77
Revises: c3a91f82b7d2
Create Date: 2026-11-28 19:40:00.000000

"""
from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op


revision: str = "d4e8b2c01a77"
down_revision: Union[str, None] = "c3a91f82b7d2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

DEFAULT_COMPANY_ID = "00000000-0000-4000-8000-000000000001"


def upgrade() -> None:
    op.create_table(
        "companies",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("name", sa.String(length=160), nullable=False),
        sa.Column("slug", sa.String(length=80), nullable=False),
        sa.Column("contact_email", sa.String(length=320), nullable=False, server_default=""),
        sa.Column("phone", sa.String(length=40), nullable=False, server_default=""),
        sa.Column("address", sa.Text(), nullable=False, server_default=""),
        sa.Column("industry", sa.String(length=80), nullable=False, server_default=""),
        sa.Column("status", sa.String(length=20), nullable=False, server_default="pending"),
        sa.Column("employees_enabled", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("recruitment_enabled", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("documents_enabled", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_companies_slug", "companies", ["slug"], unique=True)
    op.create_index("ix_companies_status", "companies", ["status"])

    op.add_column("users", sa.Column("company_id", sa.String(length=36), nullable=True))
    op.add_column(
        "users",
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
    )
    op.create_index("ix_users_company_id", "users", ["company_id"])
    op.create_foreign_key(
        "fk_users_company_id", "users", "companies", ["company_id"], ["id"], ondelete="CASCADE"
    )
    op.execute("UPDATE users SET role = 'company_admin' WHERE role = 'admin'")

    bind = op.get_bind()
    has_rows = bind.execute(
        sa.text(
            "SELECT 1 FROM users "
            "UNION SELECT 1 FROM departments "
            "UNION SELECT 1 FROM employees "
            "UNION SELECT 1 FROM documents "
            "LIMIT 1"
        )
    ).first()
    if has_rows is not None:
        now = bind.execute(sa.text("SELECT CURRENT_TIMESTAMP")).scalar()
        bind.execute(
            sa.text(
                "INSERT INTO companies "
                "(id, name, slug, contact_email, phone, address, industry, status, "
                "employees_enabled, recruitment_enabled, documents_enabled, created_at, updated_at) "
                "VALUES (:id, :name, :slug, '', '', '', '', 'active', :on, :on, :on, :now, :now)"
            ),
            {
                "id": DEFAULT_COMPANY_ID,
                "name": "DocsDrafter",
                "slug": "docsdrafter",
                "on": True,
                "now": now,
            },
        )
        bind.execute(
            sa.text("UPDATE users SET company_id = :id WHERE role != 'super_admin'"),
            {"id": DEFAULT_COMPANY_ID},
        )

    for table in (
        "departments",
        "employees",
        "job_postings",
        "candidates",
        "documents",
        "templates",
    ):
        op.add_column(table, sa.Column("company_id", sa.String(length=36), nullable=True))
        op.create_index(f"ix_{table}_company_id", table, ["company_id"])
        if has_rows is not None and table != "templates":
            bind.execute(
                sa.text(f"UPDATE {table} SET company_id = :id WHERE company_id IS NULL"),
                {"id": DEFAULT_COMPANY_ID},
            )

    op.drop_index("ix_departments_name", table_name="departments")
    op.drop_index("ix_departments_code", table_name="departments")
    op.create_index("ix_departments_name", "departments", ["name"])
    op.create_index("ix_departments_code", "departments", ["code"])
    op.create_unique_constraint(
        "uq_department_company_name", "departments", ["company_id", "name"]
    )
    op.create_unique_constraint(
        "uq_department_company_code", "departments", ["company_id", "code"]
    )

    op.drop_index("ix_employees_employee_code", table_name="employees")
    op.drop_index("ix_employees_email", table_name="employees")
    op.create_index("ix_employees_employee_code", "employees", ["employee_code"])
    op.create_index("ix_employees_email", "employees", ["email"])
    op.create_unique_constraint(
        "uq_employee_company_code", "employees", ["company_id", "employee_code"]
    )
    op.create_unique_constraint(
        "uq_employee_company_email", "employees", ["company_id", "email"]
    )

    for table in ("departments", "employees", "job_postings", "candidates"):
        with op.batch_alter_table(table) as batch:
            batch.alter_column("company_id", existing_type=sa.String(length=36), nullable=False)
        op.create_foreign_key(
            f"fk_{table}_company_id",
            table,
            "companies",
            ["company_id"],
            ["id"],
            ondelete="CASCADE",
        )

    op.create_foreign_key(
        "fk_documents_company_id",
        "documents",
        "companies",
        ["company_id"],
        ["id"],
        ondelete="CASCADE",
    )
    op.create_foreign_key(
        "fk_templates_company_id",
        "templates",
        "companies",
        ["company_id"],
        ["id"],
        ondelete="CASCADE",
    )

    op.create_table(
        "audit_events",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("actor_id", sa.String(length=36), nullable=True),
        sa.Column("company_id", sa.String(length=36), nullable=True),
        sa.Column("action", sa.String(length=60), nullable=False),
        sa.Column("entity_type", sa.String(length=40), nullable=False),
        sa.Column("entity_id", sa.String(length=36), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["actor_id"], ["users.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["company_id"], ["companies.id"], ondelete="SET NULL"),
    )
    op.create_index("ix_audit_events_actor_id", "audit_events", ["actor_id"])
    op.create_index("ix_audit_events_company_id", "audit_events", ["company_id"])


def downgrade() -> None:
    op.drop_index("ix_audit_events_company_id", table_name="audit_events")
    op.drop_index("ix_audit_events_actor_id", table_name="audit_events")
    op.drop_table("audit_events")

    op.drop_constraint("fk_templates_company_id", "templates", type_="foreignkey")
    op.drop_constraint("fk_documents_company_id", "documents", type_="foreignkey")
    for table in ("candidates", "job_postings", "employees", "departments"):
        op.drop_constraint(f"fk_{table}_company_id", table, type_="foreignkey")

    op.drop_constraint("uq_employee_company_email", "employees", type_="unique")
    op.drop_constraint("uq_employee_company_code", "employees", type_="unique")
    op.drop_index("ix_employees_email", table_name="employees")
    op.drop_index("ix_employees_employee_code", table_name="employees")
    op.create_index("ix_employees_email", "employees", ["email"], unique=True)
    op.create_index("ix_employees_employee_code", "employees", ["employee_code"], unique=True)

    op.drop_constraint("uq_department_company_code", "departments", type_="unique")
    op.drop_constraint("uq_department_company_name", "departments", type_="unique")
    op.drop_index("ix_departments_code", table_name="departments")
    op.drop_index("ix_departments_name", table_name="departments")
    op.create_index("ix_departments_code", "departments", ["code"], unique=True)
    op.create_index("ix_departments_name", "departments", ["name"], unique=True)

    for table in (
        "templates",
        "documents",
        "candidates",
        "job_postings",
        "employees",
        "departments",
    ):
        op.drop_index(f"ix_{table}_company_id", table_name=table)
        op.drop_column(table, "company_id")

    op.drop_constraint("fk_users_company_id", "users", type_="foreignkey")
    op.drop_index("ix_users_company_id", table_name="users")
    op.drop_column("users", "is_active")
    op.drop_column("users", "company_id")
    op.execute("UPDATE users SET role = 'admin' WHERE role = 'company_admin'")

    op.drop_index("ix_companies_status", table_name="companies")
    op.drop_index("ix_companies_slug", table_name="companies")
    op.drop_table("companies")
