"""add use_letterhead to documents

Revision ID: e7a1c2d3f4b5
Revises: a1b2c3d4e5f6
Create Date: 2026-12-27
"""

from __future__ import annotations

from typing import Union

import sqlalchemy as sa
from alembic import op

revision: str = "e7a1c2d3f4b5"
down_revision: Union[str, None] = "a1b2c3d4e5f6"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "documents",
        sa.Column("use_letterhead", sa.Boolean(), nullable=False, server_default=sa.true()),
    )


def downgrade() -> None:
    op.drop_column("documents", "use_letterhead")
