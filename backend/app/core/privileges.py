"""Standing privileges that make a resident's documents free of charge.

One place answers "does this resident have a privilege in force?", so the
resident screens and the issuing code cannot disagree (patch 390).
"""

import uuid

from sqlmodel import Session, col, select

from app.models_residents import DEVELOPERS_PRIVILEGE, ResidentPrivilege


def privileged_resident_ids(
    session: Session, resident_ids: list[uuid.UUID]
) -> set[uuid.UUID]:
    """The residents among ``resident_ids`` with a Developers Privilege in force."""
    if not resident_ids:
        return set()
    rows = session.exec(
        select(col(ResidentPrivilege.resident_id)).where(
            col(ResidentPrivilege.resident_id).in_(resident_ids),
            col(ResidentPrivilege.kind) == DEVELOPERS_PRIVILEGE,
            col(ResidentPrivilege.revoked_at).is_(None),
        )
    ).all()
    return set(rows)


def has_developers_privilege(session: Session, resident_id: uuid.UUID) -> bool:
    return resident_id in privileged_resident_ids(session, [resident_id])
