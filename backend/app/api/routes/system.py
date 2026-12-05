"""Program updates and installation status for the notification bell (System Administrator only).

``GET /system/update`` says whether a new approved version is waiting and whether
the computer's update service can install it; ``POST /system/update/request``
asks that service to install it now (the nightly run does it anyway; this is for
an administrator who does not want to wait). The program cannot update itself: the
files and the audit row below are the whole of what happens here (see
``app/core/update_state.py`` and ``scripts/update-watcher.ps1``).
"""

from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlmodel import func, select

from app.api.deps import SessionDep, require_permission
from app.core import field_crypto, update_state
from app.core.audit import record_audit_event
from app.core.permissions import Permission
from app.models import User, UserRole

router = APIRouter(prefix="/system", tags=["system"])

UpdateUser = Annotated[User, Depends(require_permission(Permission.SYSTEM_UPDATE))]
StatusUser = Annotated[User, Depends(require_permission(Permission.SYSTEM_STATUS))]


class UpdateNotePublic(BaseModel):
    text: str
    # all | admin
    audience: str


class UpdateNotesPublic(BaseModel):
    version: str
    items: list[UpdateNotePublic]


class UpdateStatusPublic(BaseModel):
    # False on a computer that has no update service: show nothing then.
    watcher_running: bool
    # unknown | up_to_date | available | updating | failed
    state: str
    installed: str
    target: str
    checked_at: datetime | None
    # An administrator pressed Update and the service has not started it yet.
    requested: bool
    message: str
    # What is in the waiting version (patch 441). Administrator-only notes are left out for staff.
    notes: UpdateNotesPublic | None = None


def _public_notes(
    notes: update_state.UpdateNotes | None, user: User
) -> UpdateNotesPublic | None:
    if notes is None:
        return None
    is_admin = user.role == UserRole.admin
    items = [
        UpdateNotePublic(text=n.text, audience=n.audience)
        for n in notes.items
        if is_admin or n.audience != "admin"
    ]
    return UpdateNotesPublic(version=notes.version, items=items) if items else None


def _public(status: update_state.UpdateStatus, user: User) -> UpdateStatusPublic:
    return UpdateStatusPublic(
        watcher_running=status.watcher_running,
        state=status.state,
        installed=status.installed,
        target=status.target,
        checked_at=status.checked_at,
        requested=status.requested,
        message=status.message,
        notes=_public_notes(status.notes, user),
    )


@router.get("/update", response_model=UpdateStatusPublic)
def read_update_status(user: UpdateUser) -> UpdateStatusPublic:
    return _public(update_state.read_status(), user)


@router.post("/update/request", response_model=UpdateStatusPublic)
def request_update(session: SessionDep, user: UpdateUser) -> UpdateStatusPublic:
    try:
        status = update_state.request_update()
    except update_state.UpdateNotPossible as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    record_audit_event(
        session,
        action="system.update_requested",
        actor=user,
        module="system",
        record_type="system",
        details={"target": status.target, "installed": status.installed},
        commit=True,
    )
    return _public(status, user)


class DataProtectionPublic(BaseModel):
    # Is DATA_ENCRYPTION_KEY set in .env?
    key_configured: bool
    # Health conditions saved as plain text (nothing was there to encrypt them).
    plain_count: int
    # Encrypted health conditions the key in .env cannot open (key lost or changed).
    unreadable_count: int
    # Active System Administrator accounts (patch 218). One means a lost password or a locked
    # account leaves nobody who can manage the program.
    active_admin_count: int


def _active_admin_count(session: SessionDep) -> int:
    return int(
        session.exec(
            select(func.count())
            .select_from(User)
            .where(User.role == UserRole.admin, User.is_active == True)  # noqa: E712
        ).one()
    )


@router.get("/data-protection", response_model=DataProtectionPublic)
def read_data_protection(
    session: SessionDep, _user: StatusUser
) -> DataProtectionPublic:
    """Patch 214: lets the bell warn an administrator when the data key is missing or wrong.

    Only counts are returned, never a value. Not audited (a status read, like ``/system/update``).
    """
    status = field_crypto.protection_status_cached(session)
    return DataProtectionPublic(
        key_configured=status.key_configured,
        plain_count=status.plain_count,
        unreadable_count=status.unreadable_count,
        active_admin_count=_active_admin_count(session),
    )
