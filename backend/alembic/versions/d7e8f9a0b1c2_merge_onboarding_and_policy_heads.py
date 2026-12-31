"""merge onboarding and policy assignment heads

Revision ID: d7e8f9a0b1c2
Revises: b5c6d7e8f9a0, c6d7e8f9a0b1

"""
from __future__ import annotations

from typing import Sequence, Union


revision: str = "d7e8f9a0b1c2"
down_revision: Union[str, Sequence[str], None] = ("b5c6d7e8f9a0", "c6d7e8f9a0b1")
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
