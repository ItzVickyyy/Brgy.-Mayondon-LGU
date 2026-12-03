"""Add the Developers Privilege: ``resident_privileges`` and ``issuance_payments.free_basis``.

Revision ID: f6c3a8d1b457
Revises: e5b2d9a4c716

A resident with a privilege in force gets every document free of charge. Each
grant and revoke keeps its row (who, when, why). A payment row records
``free_basis`` when a privilege made the document free, so revoking later never
changes an issued document.

Going back is refused while any privilege row or any document that used one
exists, so no record of an exemption is ever thrown away.
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy import text

revision = "f6c3a8d1b457"
down_revision = "e5b2d9a4c716"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "resident_privileges",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "resident_id",
            sa.Uuid(),
            sa.ForeignKey("residents.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("kind", sa.String(length=30), nullable=False),
        sa.Column("note", sa.String(length=500), nullable=False),
        sa.Column(
            "granted_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "granted_by_user_id",
            sa.Uuid(),
            sa.ForeignKey("user.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "revoked_by_user_id",
            sa.Uuid(),
            sa.ForeignKey("user.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("revoke_reason", sa.String(length=500), nullable=True),
        sa.CheckConstraint(
            "kind IN ('developers_privilege')", name="ck_resident_privileges_kind"
        ),
        sa.CheckConstraint(
            "(revoked_at IS NULL AND revoke_reason IS NULL "
            "AND revoked_by_user_id IS NULL) OR "
            "(revoked_at IS NOT NULL AND revoke_reason IS NOT NULL)",
            name="ck_resident_privileges_revoke_fields",
        ),
    )
    op.create_index(
        "ix_resident_privileges_resident_id", "resident_privileges", ["resident_id"]
    )
    op.create_index(
        "uq_resident_privileges_current",
        "resident_privileges",
        ["resident_id", "kind"],
        unique=True,
        postgresql_where=sa.text("revoked_at IS NULL"),
    )
    op.add_column(
        "issuance_payments",
        sa.Column("free_basis", sa.String(length=30), nullable=True),
    )
    op.create_check_constraint(
        "ck_issuance_payments_free_basis",
        "issuance_payments",
        "free_basis IS NULL OR (is_free AND free_basis = 'developers_privilege')",
    )


def downgrade() -> None:
    bind = op.get_bind()
    grants = bind.execute(text("SELECT count(*) FROM resident_privileges")).scalar()
    used = bind.execute(
        text("SELECT count(*) FROM issuance_payments WHERE free_basis IS NOT NULL")
    ).scalar()
    if grants or used:
        raise RuntimeError(
            "Privilege records exist ("
            f"{grants} grant(s), {used} document(s)), so the database cannot go "
            "back before them. Nothing was changed."
        )
    op.drop_constraint(
        "ck_issuance_payments_free_basis", "issuance_payments", type_="check"
    )
    op.drop_column("issuance_payments", "free_basis")
    op.drop_table("resident_privileges")
