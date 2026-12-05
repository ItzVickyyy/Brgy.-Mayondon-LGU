"""Add ``issuance_franchise.vehicle``: the tricycle details one document shows.

Revision ID: a7d4e1f9b362
Revises: f6c3a8d1b457

NULL means the document shows the shared tricycle row. It is filled when a
franchise correction changes that row, so earlier documents keep what they
printed. Going back is refused while any copy exists.
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy import text
from sqlalchemy.dialects import postgresql

revision = "a7d4e1f9b362"
down_revision = "f6c3a8d1b457"
branch_labels = None
depends_on = None
# The downgrade refuses while there is data to lose (see app/rollback_cli.py).
rollback_safe = True


def upgrade() -> None:
    op.add_column(
        "issuance_franchise",
        sa.Column("vehicle", postgresql.JSONB(), nullable=True),
    )


def downgrade() -> None:
    kept = (
        op.get_bind()
        .execute(
            text("SELECT count(*) FROM issuance_franchise WHERE vehicle IS NOT NULL")
        )
        .scalar()
    )
    if kept:
        raise RuntimeError(
            f"{kept} franchise document(s) keep their own vehicle details, so the "
            "database cannot go back before them. Nothing was changed."
        )
    op.drop_column("issuance_franchise", "vehicle")
