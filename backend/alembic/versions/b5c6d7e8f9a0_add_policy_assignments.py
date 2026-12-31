"""add policy assignments and company policy defaults

Revision ID: b5c6d7e8f9a0
Revises: a4b5c6d7e8f9

"""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "b5c6d7e8f9a0"
down_revision: Union[str, Sequence[str], None] = "a4b5c6d7e8f9"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "policy_assignments",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("company_id", sa.String(length=36), nullable=False),
        sa.Column("employee_id", sa.String(length=36), nullable=False),
        sa.Column("template_id", sa.String(length=36), nullable=True),
        sa.Column("uploaded_file_id", sa.String(length=36), nullable=True),
        sa.Column("source_key", sa.String(length=120), nullable=False),
        sa.Column("kind", sa.String(length=20), nullable=False),
        sa.Column("title_snapshot", sa.String(length=255), nullable=False),
        sa.Column("category_snapshot", sa.String(length=60), nullable=False),
        sa.Column("template_version", sa.Integer(), nullable=True),
        sa.Column("file_version", sa.Integer(), nullable=True),
        sa.Column("status", sa.String(length=20), nullable=False),
        sa.Column("assigned_by_id", sa.String(length=36), nullable=True),
        sa.Column("assigned_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("acknowledged_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("acknowledged_by_id", sa.String(length=36), nullable=True),
        sa.Column("due_date", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["assigned_by_id"], ["users.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["acknowledged_by_id"], ["users.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["company_id"], ["companies.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["employee_id"], ["employees.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["template_id"], ["templates.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["uploaded_file_id"], ["uploaded_files.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "company_id", "employee_id", "source_key",
            name="uq_policy_assignment_company_employee_source",
        ),
    )
    with op.batch_alter_table("policy_assignments", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_policy_assignments_company_id"), ["company_id"], unique=False
        )
        batch_op.create_index(
            batch_op.f("ix_policy_assignments_employee_id"), ["employee_id"], unique=False
        )
        batch_op.create_index(
            batch_op.f("ix_policy_assignments_template_id"), ["template_id"], unique=False
        )
        batch_op.create_index(
            batch_op.f("ix_policy_assignments_uploaded_file_id"), ["uploaded_file_id"], unique=False
        )
        batch_op.create_index(
            batch_op.f("ix_policy_assignments_source_key"), ["source_key"], unique=False
        )
        batch_op.create_index(batch_op.f("ix_policy_assignments_kind"), ["kind"], unique=False)
        batch_op.create_index(batch_op.f("ix_policy_assignments_status"), ["status"], unique=False)

    op.create_table(
        "company_policy_defaults",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("company_id", sa.String(length=36), nullable=False),
        sa.Column("template_id", sa.String(length=36), nullable=True),
        sa.Column("uploaded_file_id", sa.String(length=36), nullable=True),
        sa.Column("kind", sa.String(length=20), nullable=False),
        sa.Column("created_by_id", sa.String(length=36), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["company_id"], ["companies.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["created_by_id"], ["users.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["template_id"], ["templates.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["uploaded_file_id"], ["uploaded_files.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    with op.batch_alter_table("company_policy_defaults", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_company_policy_defaults_company_id"), ["company_id"], unique=False
        )
        batch_op.create_index(
            batch_op.f("ix_company_policy_defaults_template_id"), ["template_id"], unique=False
        )
        batch_op.create_index(
            batch_op.f("ix_company_policy_defaults_uploaded_file_id"), ["uploaded_file_id"], unique=False
        )
        batch_op.create_index(
            batch_op.f("ix_company_policy_defaults_kind"), ["kind"], unique=False

        )

    with op.batch_alter_table("onboarding_tasks", schema=None) as batch_op:
        batch_op.add_column(
            sa.Column("policy_assignment_id", sa.String(length=36), nullable=True)
        )
        batch_op.create_foreign_key(
            batch_op.f("fk_onboarding_tasks_policy_assignment_id_policy_assignments"),
            "policy_assignments", ["policy_assignment_id"], ["id"], ondelete="SET NULL",
        )
        batch_op.create_index(
            batch_op.f("ix_onboarding_tasks_policy_assignment_id"),
            ["policy_assignment_id"], unique=False,
        )


def downgrade() -> None:
    with op.batch_alter_table("onboarding_tasks", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_onboarding_tasks_policy_assignment_id"))
        batch_op.drop_constraint(
            batch_op.f("fk_onboarding_tasks_policy_assignment_id_policy_assignments"),
            type_="foreignkey",
        )
        batch_op.drop_column("policy_assignment_id")

    with op.batch_alter_table("company_policy_defaults", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_company_policy_defaults_kind"))
        batch_op.drop_index(batch_op.f("ix_company_policy_defaults_uploaded_file_id"))
        batch_op.drop_index(batch_op.f("ix_company_policy_defaults_template_id"))
        batch_op.drop_index(batch_op.f("ix_company_policy_defaults_company_id"))
    op.drop_table("company_policy_defaults")

    with op.batch_alter_table("policy_assignments", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_policy_assignments_status"))
        batch_op.drop_index(batch_op.f("ix_policy_assignments_kind"))
        batch_op.drop_index(batch_op.f("ix_policy_assignments_source_key"))
        batch_op.drop_index(batch_op.f("ix_policy_assignments_uploaded_file_id"))
        batch_op.drop_index(batch_op.f("ix_policy_assignments_template_id"))
        batch_op.drop_index(batch_op.f("ix_policy_assignments_employee_id"))
        batch_op.drop_index(batch_op.f("ix_policy_assignments_company_id"))
    op.drop_table("policy_assignments")
