"""add department manager fk

Revision ID: e8f9a0b1c2d3
Revises: d7e8f9a0b1c2

"""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "e8f9a0b1c2d3"
down_revision: Union[str, Sequence[str], None] = "d7e8f9a0b1c2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("departments", schema=None) as batch_op:
        batch_op.create_foreign_key(
            batch_op.f("fk_departments_manager_id_employees"),
            "employees", ["manager_id"], ["id"], ondelete="SET NULL",
        )
        batch_op.create_index(
            batch_op.f("ix_departments_manager_id"), ["manager_id"], unique=False
        )


def downgrade() -> None:
    with op.batch_alter_table("departments", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_departments_manager_id"))
        batch_op.drop_constraint(
            batch_op.f("fk_departments_manager_id_employees"), type_="foreignkey"
        )
