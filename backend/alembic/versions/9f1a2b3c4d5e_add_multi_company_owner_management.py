"""add_multi_company_owner_management

Revision ID: 9f1a2b3c4d5e
Revises: 58b1456e87c7
Create Date: 2026-12-29 14:30:00.000000

"""
from __future__ import annotations

import uuid
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "9f1a2b3c4d5e"
down_revision: Union[str, Sequence[str], None] = ("58b1456e87c7", "e7a1c2d3f4b5")
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("companies", sa.Column("owner_id", sa.String(length=36), nullable=True))
    op.create_index(op.f("ix_companies_owner_id"), "companies", ["owner_id"], unique=False)
    op.create_foreign_key(
        "fk_companies_owner_id_users",
        "companies",
        "users",
        ["owner_id"],
        ["id"],
        ondelete="SET NULL",
    )

    op.add_column(
        "users",
        sa.Column(
            "account_type",
            sa.String(length=30),
            nullable=False,
            server_default="hr_admin",
        ),
    )
    op.create_index(op.f("ix_users_account_type"), "users", ["account_type"], unique=False)

    op.add_column(
        "auth_sessions",
        sa.Column("active_company_id", sa.String(length=36), nullable=True),
    )
    op.create_index(
        op.f("ix_auth_sessions_active_company_id"),
        "auth_sessions",
        ["active_company_id"],
        unique=False,
    )
    op.create_foreign_key(
        "fk_auth_sessions_active_company_id_companies",
        "auth_sessions",
        "companies",
        ["active_company_id"],
        ["id"],
        ondelete="SET NULL",
    )

    op.create_table(
        "company_memberships",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("user_id", sa.String(length=36), nullable=False),
        sa.Column("company_id", sa.String(length=36), nullable=False),
        sa.Column("role", sa.String(length=30), nullable=False, server_default="hr_admin"),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["company_id"], ["companies.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("user_id", "company_id", name="uq_company_membership_user_company"),
    )
    op.create_index(
        op.f("ix_company_memberships_company_id"),
        "company_memberships",
        ["company_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_company_memberships_role"),
        "company_memberships",
        ["role"],
        unique=False,
    )
    op.create_index(
        op.f("ix_company_memberships_user_id"),
        "company_memberships",
        ["user_id"],
        unique=False,
    )

    # Safe backfill: preserve existing data without promoting admins to owners.
    conn = op.get_bind()
    users_rows = conn.execute(
        sa.text("SELECT id, role, company_id, is_active, created_at FROM users")
    ).fetchall()
    for row in users_rows:
        user_id, role, company_id, is_active, created_at = row
        if role == "super_admin":
            acct_type = "super_admin"
        elif role == "employee":
            acct_type = "employee"
        else:
            acct_type = "hr_admin"

        conn.execute(
            sa.text("UPDATE users SET account_type = :acct_type WHERE id = :uid"),
            {"acct_type": acct_type, "uid": user_id},
        )

        if company_id is not None:
            conn.execute(
                sa.text(
                    "INSERT INTO company_memberships (id, user_id, company_id, role, is_active, created_at) "
                    "VALUES (:id, :uid, :cid, :role, :is_active, :created_at)"
                ),
                {
                    "id": str(uuid.uuid4()),
                    "uid": user_id,
                    "cid": company_id,
                    "role": role or "hr_admin",
                    "is_active": bool(is_active),
                    "created_at": created_at,
                },
            )
            conn.execute(
                sa.text(
                    "UPDATE auth_sessions SET active_company_id = :cid WHERE user_id = :uid AND active_company_id IS NULL"
                ),
                {"cid": company_id, "uid": user_id},
            )


def downgrade() -> None:
    op.drop_index(op.f("ix_company_memberships_user_id"), table_name="company_memberships")
    op.drop_index(op.f("ix_company_memberships_role"), table_name="company_memberships")
    op.drop_index(op.f("ix_company_memberships_company_id"), table_name="company_memberships")
    op.drop_table("company_memberships")

    op.drop_constraint(
        "fk_auth_sessions_active_company_id_companies", "auth_sessions", type_="foreignkey"
    )
    op.drop_index(op.f("ix_auth_sessions_active_company_id"), table_name="auth_sessions")
    op.drop_column("auth_sessions", "active_company_id")

    op.drop_index(op.f("ix_users_account_type"), table_name="users")
    op.drop_column("users", "account_type")

    op.drop_constraint("fk_companies_owner_id_users", "companies", type_="foreignkey")
    op.drop_index(op.f("ix_companies_owner_id"), table_name="companies")
    op.drop_column("companies", "owner_id")
