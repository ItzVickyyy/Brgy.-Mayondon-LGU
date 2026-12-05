"""Add ``issuance_franchise_draft``: partly typed vehicle boxes of a draft.

Revision ID: b8e5f2a6c471
Revises: a7d4e1f9b362

Only a new table; no existing row changes. Going back is refused while it holds
anything.
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy import text
from sqlalchemy.dialects import postgresql

revision = "b8e5f2a6c471"
down_revision = "a7d4e1f9b362"
branch_labels = None
depends_on = None
# The downgrade refuses while there is data to lose (see app/rollback_cli.py).
rollback_safe = True


def upgrade() -> None:
    op.create_table(
        "issuance_franchise_draft",
        sa.Column("issuance_id", sa.Uuid(), nullable=False),
        sa.Column("details", postgresql.JSONB(), nullable=False),
        sa.ForeignKeyConstraint(["issuance_id"], ["issuances.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("issuance_id"),
    )


def downgrade() -> None:
    kept = (
        op.get_bind()
        .execute(text("SELECT count(*) FROM issuance_franchise_draft"))
        .scalar()
    )
    if kept:
        raise RuntimeError(
            f"{kept} franchise draft(s) hold partly typed vehicle details, so the "
            "database cannot go back before them. Nothing was changed."
        )
    op.drop_table("issuance_franchise_draft")
