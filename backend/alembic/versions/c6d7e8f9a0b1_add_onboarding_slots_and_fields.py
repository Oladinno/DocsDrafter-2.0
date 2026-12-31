"""add_onboarding_slots_and_fields

Revision ID: c6d7e8f9a0b1
Revises: a4b5c6d7e8f9
Create Date: 2026-12-31 12:00:00.000000

"""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "c6d7e8f9a0b1"
down_revision: Union[str, Sequence[str], None] = "a4b5c6d7e8f9"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("onboarding_tasks") as batch_op:
        batch_op.add_column(
            sa.Column("task_type", sa.String(length=40), nullable=False, server_default="general")
        )
        batch_op.add_column(sa.Column("employee_nin", sa.String(length=11), nullable=True))
        batch_op.add_column(sa.Column("guarantor_nin", sa.String(length=11), nullable=True))
        batch_op.add_column(
            sa.Column("profile_data", sa.Text(), nullable=False, server_default="{}")
        )
        batch_op.add_column(
            sa.Column("acknowledged_at", sa.DateTime(timezone=True), nullable=True)
        )
        batch_op.add_column(
            sa.Column("acknowledged_by_user_id", sa.String(length=36), nullable=True)
        )
        batch_op.create_foreign_key(
            "fk_onboarding_tasks_acknowledged_by_user_id",
            "users",
            ["acknowledged_by_user_id"],
            ["id"],
            ondelete="SET NULL",
        )
        batch_op.create_index("ix_onboarding_tasks_task_type", ["task_type"], unique=False)

    op.create_table(
        "onboarding_task_files",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("task_id", sa.String(length=36), nullable=False),
        sa.Column("company_id", sa.String(length=36), nullable=False),
        sa.Column("slot", sa.String(length=60), nullable=False),
        sa.Column("file_id", sa.String(length=36), nullable=True),
        sa.Column("uploaded_by_id", sa.String(length=36), nullable=True),
        sa.Column("acknowledged_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("acknowledged_by_id", sa.String(length=36), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["task_id"], ["onboarding_tasks.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["company_id"], ["companies.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["file_id"], ["uploaded_files.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["uploaded_by_id"], ["users.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["acknowledged_by_id"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        op.f("ix_onboarding_task_files_task_id"), "onboarding_task_files", ["task_id"], unique=False
    )
    op.create_index(
        op.f("ix_onboarding_task_files_company_id"),
        "onboarding_task_files",
        ["company_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_onboarding_task_files_slot"), "onboarding_task_files", ["slot"], unique=False
    )


def downgrade() -> None:
    op.drop_index(op.f("ix_onboarding_task_files_slot"), table_name="onboarding_task_files")
    op.drop_index(op.f("ix_onboarding_task_files_company_id"), table_name="onboarding_task_files")
    op.drop_index(op.f("ix_onboarding_task_files_task_id"), table_name="onboarding_task_files")
    op.drop_table("onboarding_task_files")
    with op.batch_alter_table("onboarding_tasks") as batch_op:
        batch_op.drop_index("ix_onboarding_tasks_task_type")
        batch_op.drop_constraint(
            "fk_onboarding_tasks_acknowledged_by_user_id", type_="foreignkey"
        )
        batch_op.drop_column("acknowledged_by_user_id")
        batch_op.drop_column("acknowledged_at")
        batch_op.drop_column("profile_data")
        batch_op.drop_column("guarantor_nin")
        batch_op.drop_column("employee_nin")
        batch_op.drop_column("task_type")
