"""Widen the Residency additional statement to 1500 characters (patch 365).

Revision ID: e5b2d9a4c716
Revises: d3a8c5f1b947

The Certification of Residency now stores the whole certificate body in this
column (patch 366), so it grows from 500 to 1500 characters. Existing values
are kept. The downgrade is refused while any row is longer than 500, because
shortening the column would cut a stored certificate.
"""

import sqlalchemy as sa
from alembic import op

revision = "e5b2d9a4c716"
down_revision = "d3a8c5f1b947"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.alter_column(
        "issuances",
        "additional_statement",
        existing_type=sa.String(length=500),
        type_=sa.String(length=1500),
        existing_nullable=True,
    )


def downgrade() -> None:
    longer = (
        op.get_bind()
        .execute(
            sa.text(
                "SELECT count(*) FROM issuances WHERE length(additional_statement) > 500"
            )
        )
        .scalar()
    )
    if longer:
        raise RuntimeError(
            f"Cannot shorten issuances.additional_statement: {longer} row(s) "
            "hold more than 500 characters. Shorten or clear them first."
        )
    op.alter_column(
        "issuances",
        "additional_statement",
        existing_type=sa.String(length=1500),
        type_=sa.String(length=500),
        existing_nullable=True,
    )
