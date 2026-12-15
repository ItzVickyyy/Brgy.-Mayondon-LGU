"""Issuance API: drafts, issuing, correcting and voiding documents.

Supported document types are listed in ``DOCUMENT_RULES`` (models_issuance.py);
a type without an entry answers 501.
Every route needs ISSUANCE_WRITE (Staff and System Administrator); void and
archive/restore need ISSUANCE_VOID and ISSUANCE_ARCHIVE, which Staff and System
Administrator both hold (since patch 385). Barangay ID drafts also
need ID_WRITE (docs/03), checked once the document type is known.

Life of a document:
  draft  --issue-->  issued  --void (reason)-->  voided
An issued row is never edited or deleted. ``POST /{id}/correct`` makes a new
draft that points back at the issued one; issuing that draft completes the
correction. Drafts can be edited and discarded freely and are not audited;
issue, correct and void each add an audit row in the same transaction.
Voiding also archives the record in the same transaction (patch 398), whether it
is voided by hand or replaced by a correction.
Archiving (``POST /{id}/archive``) only hides an issued or voided record from
the default History list, reports, the dashboard and the expiring report (the
reports still count voided documents once archived). It
never changes ``status`` and never deletes; ``/restore`` brings it back as it
was. An archived record cannot be voided, corrected or printed until restored,
and it still counts for the one-per-resident, same-day, OR-number, ID-number
and franchise checks, because hiding a record does not cancel the document.
Audit details hold field names and reference numbers, never personal values.
"""

import uuid
from datetime import UTC, date, datetime, timedelta
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Body, Depends, HTTPException, Query, Response
from sqlalchemy import case, or_, text
from sqlalchemy import func as sa_func
from sqlalchemy.exc import IntegrityError
from sqlmodel import Session, col, delete, select

from app.api.deps import SessionDep, require_permission
from app.core.audit import record_audit_event
from app.core.config import settings
from app.core.dates import add_months, receipt_date, today_manila
from app.core.permissions import Permission, has_permission
from app.core.privileges import has_developers_privilege
from app.core.search import search_words, word_matches
from app.models import User
from app.models_foundation import (
    AuditLog,
    DocumentType,
    IdType,
    IssuancePurpose,
    Official,
    Sector,
    Street,
    TricycleAssociation,
)
from app.models_issuance import (
    ALL_SECTIONS,
    DEFAULT_CLEARANCE_REMARKS,
    DOCUMENT_RULES,
    FREE_RECEIPT,
    RESTRICTED,
    SECTOR_LIMITS,
    TO_FOLLOW_RECEIPT,
    AssistancePublic,
    BarangayIdPublic,
    FranchiseDraftIn,
    FranchiseIn,
    FranchisePublic,
    IdentificationPublic,
    IdNumberSeries,
    IndigencyPublic,
    Issuance,
    IssuanceAssistance,
    IssuanceBarangayId,
    IssuanceCreate,
    IssuanceFirstTimeJobseeker,
    IssuanceFranchise,
    IssuanceFranchiseDraft,
    IssuanceIdentification,
    IssuanceIndigency,
    IssuanceListItem,
    IssuancePayment,
    IssuancePublic,
    IssuanceResidentSnapshot,
    IssuanceSector,
    IssuancesPublic,
    IssuanceUpdate,
    IssuanceUtility,
    IssueRequest,
    JobseekerPublic,
    PaymentPublic,
    PrintedRequest,
    ReasonRequest,
    SectorPublic,
    SnapshotPublic,
    Tricycle,
    UtilityPublic,
    format_id_number,
)
from app.models_residents import (
    DEVELOPERS_PRIVILEGE,
    Resident,
    ResidentPhoto,
    build_full_name,
)

router = APIRouter(prefix="/issuances", tags=["issuances"])

WriteUser = Annotated[User, Depends(require_permission(Permission.ISSUANCE_WRITE))]
VoidUser = Annotated[User, Depends(require_permission(Permission.ISSUANCE_VOID))]
ArchiveUser = Annotated[User, Depends(require_permission(Permission.ISSUANCE_ARCHIVE))]

MODULE = "issuance"
# The same person may use one official receipt for another document without a
# warning for this long after the first one was issued (decision 180).
SAME_PERSON_RECEIPT_HOURS = 3


# --- Lookups and loading ------------------------------------------------------


def _get_or_404(session: Session, issuance_id: uuid.UUID) -> Issuance:
    issuance = session.get(Issuance, issuance_id)
    if issuance is None:
        raise HTTPException(status_code=404, detail="Issuance not found")
    return issuance


def _doc_type(session: Session, document_type_id: int) -> DocumentType:
    doc_type = session.get(DocumentType, document_type_id)
    if doc_type is None:
        raise HTTPException(status_code=422, detail="Unknown document type")
    if doc_type.code not in DOCUMENT_RULES:
        raise HTTPException(
            status_code=501,
            detail=f"{doc_type.name} cannot be issued through the API yet",
        )
    return doc_type


def _resident(session: Session, resident_id: uuid.UUID) -> Resident:
    resident = session.get(Resident, resident_id)
    if resident is None:
        raise HTTPException(status_code=422, detail="Unknown resident")
    return resident


def _check_issue_date(value: date) -> None:
    """Refuse a date too far back, so a document cannot be quietly back-dated."""
    earliest = today_manila() - timedelta(days=settings.ISSUANCE_BACKDATE_MAX_DAYS)
    if value < earliest:
        raise HTTPException(
            status_code=422,
            detail={
                "code": "issue_date_too_old",
                "message": "The issue date is too far in the past",
                "earliest": earliest.isoformat(),
            },
        )


def _require_active(resident: Resident) -> None:
    if resident.status == "deceased":
        raise HTTPException(
            status_code=409, detail="A deceased resident cannot receive documents"
        )
    if resident.status != "active":
        raise HTTPException(
            status_code=409, detail="An archived resident cannot receive documents"
        )


def _require_draft(issuance: Issuance) -> None:
    if issuance.status != "draft":
        raise HTTPException(
            status_code=409,
            detail="Only a draft can be edited. Use correct to change an issued document",
        )


def _require_not_archived(issuance: Issuance) -> None:
    if issuance.archived_at is not None:
        raise HTTPException(
            status_code=409,
            detail={
                "code": "archived",
                "message": "This document is archived. Restore it first",
            },
        )


def _require_id_permission(user: User, code: str) -> None:
    """Barangay ID work needs ID_WRITE as well (docs/03). Today Staff and the
    System Administrator both hold it; the check keeps the two apart if the
    matrix ever changes."""
    if code == "BARANGAY_ID" and not has_permission(user, Permission.ID_WRITE):
        raise HTTPException(
            status_code=403, detail="Not allowed to work with Barangay IDs"
        )


def _check_core_references(
    session: Session, *, purpose_id: int | None, official_id: uuid.UUID | None
) -> None:
    if purpose_id is not None and session.get(IssuancePurpose, purpose_id) is None:
        raise HTTPException(status_code=422, detail="Unknown purpose")
    if official_id is not None and session.get(Official, official_id) is None:
        raise HTTPException(status_code=422, detail="Unknown signatory")


# --- Writing the parts of a draft ----------------------------------------------


def _norm(value: str) -> str:
    return " ".join(value.split())


def _same(a: str, b: str) -> bool:
    return _norm(a).casefold() == _norm(b).casefold()


def _resolve_tricycle(
    session: Session, data: FranchiseIn, current_id: int | None, issuance_id: uuid.UUID
) -> Tricycle:
    """Find the tricycle by plate or motor number, or create it.

    A tricycle is stored once. If it already exists with different details, the
    clerk is told (409) instead of silently changing a franchise that was
    already issued. A tricycle used only by this draft may be corrected.
    """
    if session.get(TricycleAssociation, data.association_id) is None:
        raise HTTPException(status_code=422, detail="Unknown tricycle association")
    plate = _norm(data.plate_number).upper()
    motor = _norm(data.motor_number).upper()
    matches = list(
        session.exec(
            select(Tricycle).where(
                (col(Tricycle.plate_number) == plate)
                | (col(Tricycle.motor_number) == motor)
            )
        ).all()
    )
    if len({t.id for t in matches}) > 1:
        raise HTTPException(
            status_code=409,
            detail={
                "code": "tricycle_conflict",
                "message": "The plate and motor numbers belong to different tricycles",
            },
        )

    def used_elsewhere(tricycle_id: int) -> bool:
        return (
            session.exec(
                select(IssuanceFranchise.issuance_id).where(
                    IssuanceFranchise.tricycle_id == tricycle_id,
                    IssuanceFranchise.issuance_id != issuance_id,
                )
            ).first()
            is not None
        )

    def apply(tricycle: Tricycle) -> Tricycle:
        tricycle.association_id = data.association_id
        tricycle.make = _norm(data.make)
        tricycle.body_type = _norm(data.body_type)
        tricycle.color = _norm(data.color)
        tricycle.plate_number = plate
        tricycle.motor_number = motor
        session.add(tricycle)
        session.flush()
        return tricycle

    if matches:
        found = matches[0]
        if (
            found.association_id == data.association_id
            and _same(found.make, data.make)
            and _same(found.body_type, data.body_type)
            and _same(found.color, data.color)
            and found.plate_number == plate
            and found.motor_number == motor
        ):
            return found
        assert found.id is not None
        if found.id == current_id and not used_elsewhere(found.id):
            return apply(found)
        raise HTTPException(
            status_code=409,
            detail={
                "code": "tricycle_mismatch",
                "message": "This plate or motor number is already registered "
                "with different details",
            },
        )
    if current_id is not None and not used_elsewhere(current_id):
        current = session.get(Tricycle, current_id)
        if current is not None:
            return apply(current)
    created = Tricycle(
        association_id=data.association_id,
        make=_norm(data.make),
        body_type=_norm(data.body_type),
        motor_number=motor,
        color=_norm(data.color),
        plate_number=plate,
    )
    session.add(created)
    session.flush()
    return created


def _vehicle_of(tricycle: Tricycle) -> dict[str, Any]:
    return tricycle.model_dump(exclude={"id"})


def _correction_vehicle(
    session: Session, data: FranchiseIn, original_id: uuid.UUID
) -> dict[str, Any] | None:
    """Franchise values for a correction draft that stays on the original's tricycle.

    Returns the columns to store, or None when the ordinary rules apply (the
    plate or motor number points at another tricycle, or both are new). The
    shared tricycle row is not touched until the correction is issued.
    """
    original = session.get(IssuanceFranchise, original_id)
    if original is None:
        return None
    plate = _norm(data.plate_number).upper()
    motor = _norm(data.motor_number).upper()
    matches = session.exec(
        select(Tricycle.id).where(
            (col(Tricycle.plate_number) == plate)
            | (col(Tricycle.motor_number) == motor)
        )
    ).all()
    if set(matches) != {original.tricycle_id}:
        return None
    if session.get(TricycleAssociation, data.association_id) is None:
        raise HTTPException(status_code=422, detail="Unknown tricycle association")
    tricycle = session.get(Tricycle, original.tricycle_id)
    assert tricycle is not None
    typed: dict[str, Any] = {
        "association_id": data.association_id,
        "make": _norm(data.make),
        "body_type": _norm(data.body_type),
        "motor_number": motor,
        "color": _norm(data.color),
        "plate_number": plate,
    }
    return {
        "tricycle_id": tricycle.id,
        "vehicle": None if typed == _vehicle_of(tricycle) else typed,
    }


def _apply_corrected_vehicle(session: Session, issuance: Issuance) -> None:
    """When a franchise correction is issued, move its changes to the tricycle.

    Every other issued or voided document of that tricycle first keeps its own
    copy of the old details, so what was printed never changes.
    """
    mine = session.get(IssuanceFranchise, issuance.id)
    if mine is None or mine.vehicle is None or issuance.corrects_issuance_id is None:
        return
    original = session.get(IssuanceFranchise, issuance.corrects_issuance_id)
    tricycle = session.exec(
        select(Tricycle)
        .where(Tricycle.id == mine.tricycle_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    ).one()
    before = _vehicle_of(tricycle)
    if original is not None and mine.vehicle == (original.vehicle or before):
        return  # nothing about the vehicle was changed by this correction
    taken = session.exec(
        select(Tricycle.id).where(
            Tricycle.id != tricycle.id,
            (col(Tricycle.plate_number) == mine.vehicle["plate_number"])
            | (col(Tricycle.motor_number) == mine.vehicle["motor_number"]),
        )
    ).first()
    if taken is not None:
        raise HTTPException(
            status_code=409,
            detail={
                "code": "tricycle_conflict",
                "message": "The plate and motor numbers belong to different tricycles",
            },
        )
    others = session.exec(
        select(IssuanceFranchise)
        .join(Issuance, col(Issuance.id) == col(IssuanceFranchise.issuance_id))
        .where(
            IssuanceFranchise.tricycle_id == tricycle.id,
            IssuanceFranchise.issuance_id != issuance.id,
            col(IssuanceFranchise.vehicle).is_(None),
            Issuance.status != "draft",
        )
    ).all()
    for row in others:
        row.vehicle = before
        session.add(row)
    for key, value in mine.vehicle.items():
        setattr(tricycle, key, value)
    session.add(tricycle)
    mine.vehicle = None
    session.add(mine)


def _user_display_name(user: User) -> str:
    """The signed-in user's full name for a printed witness line.

    Built from the name parts when present, else ``full_name``, else the e-mail.
    """
    parts = [user.first_name, user.middle_name, user.last_name, user.extension_name]
    built = " ".join(p.strip() for p in parts if p and p.strip())
    return built or (user.full_name or "").strip() or user.email


def _replace_one(
    session: Session,
    model: type[Any],
    issuance_id: uuid.UUID,
    values: dict[str, Any] | None,
) -> None:
    session.exec(delete(model).where(col(model.issuance_id) == issuance_id))
    if values is not None:
        session.add(model(issuance_id=issuance_id, **values))


def _apply_sections(
    session: Session,
    issuance: Issuance,
    code: str,
    data: IssuanceCreate | IssuanceUpdate,
    user: User,
) -> None:
    rules = DOCUMENT_RULES[code]
    allowed = rules["sections"] + rules.get("optional_sections", ())
    sent = data.model_fields_set
    for name in ALL_SECTIONS:
        if name in sent and getattr(data, name) is not None and name not in allowed:
            raise HTTPException(
                status_code=422, detail=f"{name} does not apply to this document type"
            )

    today = today_manila()
    if "identification" in sent and "identification" in allowed:
        ident = data.identification
        if ident is not None and session.get(IdType, ident.id_type_id) is None:
            raise HTTPException(status_code=422, detail="Unknown ID type")
        _replace_one(
            session,
            IssuanceIdentification,
            issuance.id,
            None
            if ident is None
            else {
                "id_type_id": ident.id_type_id,
                "id_number": ident.id_number,
                "place_of_issue": ident.place_of_issue,
                "date_of_issue": ident.date_of_issue or today,
            },
        )
    if "payment" in sent and "payment" in allowed:
        pay = data.payment
        # A resident with a Developers Privilege never pays, whatever the form
        # sent: the server decides, so no screen can forget it (patch 390).
        privileged = pay is not None and has_developers_privilege(
            session, issuance.resident_id
        )
        _replace_one(
            session,
            IssuancePayment,
            issuance.id,
            None
            if pay is None
            else {
                "is_free": pay.is_free or privileged,
                "official_receipt_no": FREE_RECEIPT
                if pay.is_free or privileged
                else pay.official_receipt_no,
                "date_of_payment": pay.date_of_payment or receipt_date(),
                "certified_by": pay.certified_by,
                "free_basis": DEVELOPERS_PRIVILEGE if privileged else None,
            },
        )
    if "sectors" in sent and "sectors" in allowed:
        sectors = data.sectors or []
        ids = [s.sector_id for s in sectors]
        if len(set(ids)) != len(ids):
            raise HTTPException(status_code=422, detail="Duplicate sector")
        if len(ids) > SECTOR_LIMITS[code][1]:
            raise HTTPException(
                status_code=422,
                detail=f"At most {SECTOR_LIMITS[code][1]} sector(s) for this document",
            )
        if ids:
            found = session.exec(select(Sector.id).where(col(Sector.id).in_(ids))).all()
            if len(found) != len(ids):
                raise HTTPException(status_code=422, detail="Unknown sector")
        session.exec(
            delete(IssuanceSector).where(col(IssuanceSector.issuance_id) == issuance.id)
        )
        for s in sectors:
            session.add(
                IssuanceSector(
                    issuance_id=issuance.id,
                    sector_id=s.sector_id,
                    sector_id_number=s.sector_id_number,
                )
            )
    if "utility" in sent and "utility" in allowed:
        _replace_one(
            session,
            IssuanceUtility,
            issuance.id,
            None if data.utility is None else data.utility.model_dump(),
        )
    if "indigency" in sent and "indigency" in allowed:
        _replace_one(
            session,
            IssuanceIndigency,
            issuance.id,
            None if data.indigency is None else data.indigency.model_dump(),
        )
    if "franchise" in sent and "franchise" in allowed:
        existing = session.get(IssuanceFranchise, issuance.id)
        if data.franchise is None:
            _replace_one(session, IssuanceFranchise, issuance.id, None)
        else:
            values = (
                _correction_vehicle(
                    session, data.franchise, issuance.corrects_issuance_id
                )
                if issuance.corrects_issuance_id is not None
                else None
            )
            if values is None:
                tricycle = _resolve_tricycle(
                    session,
                    data.franchise,
                    existing.tricycle_id if existing else None,
                    issuance.id,
                )
                values = {"tricycle_id": tricycle.id}
            _replace_one(session, IssuanceFranchise, issuance.id, values)
            # A whole vehicle replaces whatever was partly typed before.
            _replace_one(session, IssuanceFranchiseDraft, issuance.id, None)
    if "franchise_draft" in sent and "franchise_draft" in allowed:
        partial = data.franchise_draft
        if partial is not None and data.franchise is not None:
            raise HTTPException(
                status_code=422,
                detail="Send either franchise or franchise_draft, not both",
            )
        # A null sent beside a whole vehicle has nothing left to remove.
        _replace_one(
            session,
            IssuanceFranchiseDraft,
            issuance.id,
            None if partial is None else {"details": partial.model_dump()},
        )
    if "assistance" in sent and "assistance" in allowed:
        _replace_one(
            session,
            IssuanceAssistance,
            issuance.id,
            None if data.assistance is None else data.assistance.model_dump(),
        )
    if "barangay_id" in sent and "barangay_id" in allowed:
        card = data.barangay_id
        # A card that is still a draft keeps the number the clerk typed, if any.
        _replace_one(
            session,
            IssuanceBarangayId,
            issuance.id,
            None if card is None else card.model_dump(),
        )
    if "jobseeker" in sent and "jobseeker" in allowed:
        job = data.jobseeker
        if (
            job is not None
            and job.witness_official_id is not None
            and session.get(Official, job.witness_official_id) is None
        ):
            raise HTTPException(status_code=422, detail="Unknown witness")
        values = None if job is None else job.model_dump()
        if values is not None:
            # The witness is whoever prepares and issues the document, so the
            # name is taken from the signed-in account, never from the request.
            values["witness_name"] = _user_display_name(user)
        _replace_one(session, IssuanceFirstTimeJobseeker, issuance.id, values)


# --- Reading ------------------------------------------------------------------


def _item_fields(
    issuance: Issuance,
    doc_code: str,
    resident: Resident,
    archiver_name: str | None = None,
) -> dict[str, Any]:
    return {
        **issuance.model_dump(
            include={
                "id",
                "reference_no",
                "status",
                "document_type_id",
                "resident_id",
                "issue_date",
                "purpose_id",
                "expires_on",
                "issued_at",
                "corrects_issuance_id",
                "created_at",
                "archived_at",
                "archive_reason",
                "original_status",
            }
        ),
        "document_type_code": doc_code,
        "resident_name": build_full_name(resident),
        "archived_by_name": archiver_name,
    }


def _archiver_name(session: Session, issuance: Issuance) -> str | None:
    """Who archived it: the full name, else the e-mail; None if unknown."""
    if issuance.archived_at is None or issuance.archived_by_user_id is None:
        return None
    account = session.get(User, issuance.archived_by_user_id)
    if account is None:
        return None
    return account.full_name or account.email


def _public(
    session: Session, issuance: Issuance, *, reveal_sensitive: bool = False
) -> IssuancePublic:
    """Build the full response. The health condition is masked unless
    ``reveal_sensitive`` is set; only the audited single read sets it."""
    doc_type = session.get(DocumentType, issuance.document_type_id)
    resident = session.get(Resident, issuance.resident_id)
    assert doc_type is not None and resident is not None
    data: dict[str, Any] = {
        **_item_fields(
            issuance, doc_type.code, resident, _archiver_name(session, issuance)
        ),
        **issuance.model_dump(
            include={
                "remarks",
                "additional_statement",
                "signatory_official_id",
                "issued_by_user_id",
                "correction_reason",
                "void_reason",
                "updated_at",
            }
        ),
    }
    ident = session.get(IssuanceIdentification, issuance.id)
    if ident:
        data["identification"] = IdentificationPublic.model_validate(ident.model_dump())
    pay = session.get(IssuancePayment, issuance.id)
    if pay:
        data["payment"] = PaymentPublic.model_validate(pay.model_dump())
    data["sectors"] = [
        SectorPublic.model_validate(s.model_dump())
        for s in session.exec(
            select(IssuanceSector)
            .where(IssuanceSector.issuance_id == issuance.id)
            .order_by(col(IssuanceSector.sector_id))
        ).all()
    ]
    util = session.get(IssuanceUtility, issuance.id)
    if util:
        data["utility"] = UtilityPublic.model_validate(util.model_dump())
    indig = session.get(IssuanceIndigency, issuance.id)
    if indig:
        data["indigency"] = IndigencyPublic.model_validate(indig.model_dump())
    fr = session.get(IssuanceFranchise, issuance.id)
    if fr:
        tricycle = session.get(Tricycle, fr.tricycle_id)
        assert tricycle is not None
        data["franchise"] = FranchisePublic.model_validate(
            {**tricycle.model_dump(), **(fr.vehicle or {}), "tricycle_id": tricycle.id}
        )
    partial = session.get(IssuanceFranchiseDraft, issuance.id)
    if partial:
        data["franchise_draft"] = FranchiseDraftIn.model_validate(partial.details)
    assist = session.get(IssuanceAssistance, issuance.id)
    if assist:
        data["assistance"] = AssistancePublic.model_validate(
            {
                **assist.model_dump(),
                "health_condition": (
                    None
                    if assist.health_condition is None
                    else assist.health_condition
                    if reveal_sensitive
                    else RESTRICTED
                ),
            }
        )
    job = session.get(IssuanceFirstTimeJobseeker, issuance.id)
    if job:
        data["jobseeker"] = JobseekerPublic.model_validate(job.model_dump())
    card = session.get(IssuanceBarangayId, issuance.id)
    if card:
        data["barangay_id"] = BarangayIdPublic.model_validate(card.model_dump())
    snap = session.get(IssuanceResidentSnapshot, issuance.id)
    if snap:
        data["snapshot"] = SnapshotPublic.model_validate(snap.model_dump())
    return IssuancePublic.model_validate(data)


# --- Routes -------------------------------------------------------------------


# Columns a heading click may sort by (a whitelist: never a free column name).
IssuanceSort = Literal[
    "resident", "document", "purpose", "issue_date", "expires_on", "status"
]


def _sorted_issuances(stmt: Any, sort_by: IssuanceSort | None, sort_dir: str) -> Any:
    """Order the history list by a heading the person clicked (316).

    Empty values go last either way (a draft has no date issued, as the table
    shows). Ties are newest created first, then id, so a page never reshuffles
    between clicks. With no heading clicked the default order is Pending (draft)
    rows first, then newest created first (402). Document sorts by its stored
    name, Status as Issued, Pending (draft), Voided.
    """
    keys: list[Any] = []
    if sort_by is None:
        keys = [case((col(Issuance.status) == "draft", 0), else_=1)]
        sort_dir = "asc"
    elif sort_by == "resident":
        keys = [sa_func.lower(Resident.last_name), sa_func.lower(Resident.first_name)]
    elif sort_by == "document":
        keys = [sa_func.lower(DocumentType.name)]
    elif sort_by == "purpose":
        stmt = stmt.join(
            IssuancePurpose,
            col(IssuancePurpose.id) == col(Issuance.purpose_id),
            isouter=True,
        )
        keys = [sa_func.lower(IssuancePurpose.name)]
    elif sort_by == "issue_date":
        keys = [
            case((col(Issuance.status) == "draft", None), else_=Issuance.issue_date)
        ]
    elif sort_by == "expires_on":
        keys = [col(Issuance.expires_on)]
    elif sort_by == "status":
        keys = [
            case(
                (col(Issuance.status) == "issued", 0),
                (col(Issuance.status) == "draft", 1),
                else_=2,
            )
        ]
    ordering = [
        key.desc().nulls_last() if sort_dir == "desc" else key.asc().nulls_last()
        for key in keys
    ]
    return stmt.order_by(*ordering, col(Issuance.created_at).desc(), col(Issuance.id))


@router.get("/", response_model=IssuancesPublic)
def list_issuances(
    session: SessionDep,
    _user: WriteUser,
    q: Annotated[
        str | None,
        Query(
            max_length=100, description="Reference number, receipt number or name words"
        ),
    ] = None,
    status: Literal["draft", "issued", "voided", "all"] = "all",
    archived: Annotated[
        Literal["exclude", "only", "include"],
        Query(description="Archived records: hidden (default), only those, or both"),
    ] = "exclude",
    document_type_id: int | None = None,
    resident_id: uuid.UUID | None = None,
    date_from: Annotated[
        date | None,
        Query(description="Only issuances dated on or after this day (issue_date)"),
    ] = None,
    date_to: Annotated[
        date | None,
        Query(description="Only issuances dated on or before this day (issue_date)"),
    ] = None,
    sort_by: Annotated[
        IssuanceSort | None,
        Query(description="Sort the whole result by this column (default: newest)"),
    ] = None,
    sort_dir: Literal["asc", "desc"] = "asc",
    skip: Annotated[int, Query(ge=0)] = 0,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
) -> Any:
    if date_from is not None and date_to is not None and date_from > date_to:
        raise HTTPException(status_code=422, detail="date_from cannot be after date_to")
    stmt = (
        select(Issuance, DocumentType.code, Resident, User)
        .join(DocumentType, col(DocumentType.id) == col(Issuance.document_type_id))
        .join(Resident, col(Resident.id) == col(Issuance.resident_id))
        .join(User, col(User.id) == col(Issuance.archived_by_user_id), isouter=True)
    )
    if archived == "exclude":
        stmt = stmt.where(col(Issuance.archived_at).is_(None))
    elif archived == "only":
        stmt = stmt.where(col(Issuance.archived_at).is_not(None))
    if status != "all":
        stmt = stmt.where(Issuance.status == status)
    if document_type_id is not None:
        stmt = stmt.where(Issuance.document_type_id == document_type_id)
    if resident_id is not None:
        stmt = stmt.where(Issuance.resident_id == resident_id)
    if date_from is not None:
        stmt = stmt.where(Issuance.issue_date >= date_from)
    if date_to is not None:
        stmt = stmt.where(Issuance.issue_date <= date_to)
    words = search_words(q)
    # FOC and "To follow" are not receipt numbers: left in, a search for a name
    # such as "To" would also return every such document.
    receipt_no = sa_func.nullif(
        sa_func.nullif(col(IssuancePayment.official_receipt_no), FREE_RECEIPT),
        TO_FOLLOW_RECEIPT,
    )
    if words:
        stmt = stmt.join(
            IssuancePayment,
            col(IssuancePayment.issuance_id) == col(Issuance.id),
            isouter=True,
        )
    for word in words:
        stmt = stmt.where(
            word_matches(
                word,
                [Resident.first_name, Resident.last_name, Resident.middle_name],
                [Issuance.reference_no, receipt_no],
            )
        )
    count = session.exec(select(sa_func.count()).select_from(stmt.subquery())).one()
    stmt = _sorted_issuances(stmt, sort_by, sort_dir)
    rows = session.exec(stmt.offset(skip).limit(limit)).all()
    return IssuancesPublic(
        data=[
            IssuanceListItem.model_validate(
                _item_fields(
                    i, code, r, (a.full_name or a.email) if a is not None else None
                )
            )
            for i, code, r, a in rows
        ],
        count=count,
    )


def _check_additional_statement(code: str, value: str | None) -> None:
    """The extra statement exists on the Certification of Residency only."""
    if value is not None and code != "RESIDENCY":
        raise HTTPException(
            status_code=422,
            detail="additional_statement applies to the Certification of Residency only",
        )


@router.post("/", response_model=IssuancePublic, status_code=201)
def create_issuance(
    body: IssuanceCreate, session: SessionDep, user: WriteUser
) -> IssuancePublic:
    """Create a draft. Detail sections are saved when they are sent complete."""
    doc_type = _doc_type(session, body.document_type_id)
    _require_id_permission(user, doc_type.code)
    _require_active(_resident(session, body.resident_id))
    _check_core_references(
        session, purpose_id=body.purpose_id, official_id=body.signatory_official_id
    )
    if body.issue_date is not None:
        _check_issue_date(body.issue_date)
    _check_additional_statement(doc_type.code, body.additional_statement)
    remarks = body.remarks
    if remarks is None and doc_type.code == "BARANGAY_CLEARANCE":
        remarks = DEFAULT_CLEARANCE_REMARKS
    issuance = Issuance(
        document_type_id=body.document_type_id,
        resident_id=body.resident_id,
        issue_date=body.issue_date or today_manila(),
        purpose_id=body.purpose_id,
        remarks=remarks,
        additional_statement=body.additional_statement,
        signatory_official_id=body.signatory_official_id,
        created_by_user_id=user.id,
    )
    session.add(issuance)
    session.flush()
    _apply_sections(session, issuance, doc_type.code, body, user)
    session.commit()
    session.refresh(issuance)
    return _public(session, issuance)


@router.get("/{issuance_id}", response_model=IssuancePublic)
def get_issuance(
    issuance_id: uuid.UUID, session: SessionDep, user: WriteUser
) -> IssuancePublic:
    """The only response that carries the health condition (decision 3).

    Every read that returns it adds an ``issuance.view_sensitive`` audit row.
    The row names the field, never the value.
    """
    issuance = _get_or_404(session, issuance_id)
    assist = session.get(IssuanceAssistance, issuance.id)
    if assist is None or assist.health_condition is None:
        return _public(session, issuance)
    record_audit_event(
        session,
        action="issuance.view_sensitive",
        actor=user,
        module=MODULE,
        record_type="issuance",
        record_id=issuance.id,
        details={"field": "health_condition"},
        commit=True,
    )
    return _public(session, issuance, reveal_sensitive=True)


@router.patch("/{issuance_id}", response_model=IssuancePublic)
def update_draft(
    issuance_id: uuid.UUID, body: IssuanceUpdate, session: SessionDep, user: WriteUser
) -> IssuancePublic:
    issuance = _get_or_404(session, issuance_id)
    _require_draft(issuance)
    doc_type = session.get(DocumentType, issuance.document_type_id)
    assert doc_type is not None
    _require_id_permission(user, doc_type.code)
    _require_active(_resident(session, issuance.resident_id))
    sent = body.model_fields_set
    if "issue_date" in sent:
        if body.issue_date is None:
            raise HTTPException(status_code=422, detail="issue_date cannot be cleared")
        if body.issue_date != issuance.issue_date:
            _check_issue_date(body.issue_date)
        issuance.issue_date = body.issue_date
    if "purpose_id" in sent or "signatory_official_id" in sent:
        _check_core_references(
            session, purpose_id=body.purpose_id, official_id=body.signatory_official_id
        )
    if "purpose_id" in sent:
        issuance.purpose_id = body.purpose_id
    if "signatory_official_id" in sent:
        issuance.signatory_official_id = body.signatory_official_id
    if "remarks" in sent:
        issuance.remarks = body.remarks
    if "additional_statement" in sent:
        _check_additional_statement(doc_type.code, body.additional_statement)
        issuance.additional_statement = body.additional_statement
    issuance.updated_at = datetime.now(UTC)
    session.add(issuance)
    session.flush()
    _apply_sections(session, issuance, doc_type.code, body, user)
    session.commit()
    session.refresh(issuance)
    return _public(session, issuance)


@router.delete("/{issuance_id}", status_code=204)
def discard_draft(
    issuance_id: uuid.UUID, session: SessionDep, user: WriteUser
) -> Response:
    """Discard a draft. Issued and voided documents are never deleted."""
    issuance = _get_or_404(session, issuance_id)
    if issuance.status != "draft":
        raise HTTPException(
            status_code=409, detail="Only a draft can be discarded. Void it instead"
        )
    doc_type = session.get(DocumentType, issuance.document_type_id)
    assert doc_type is not None
    _require_id_permission(user, doc_type.code)
    session.delete(issuance)
    session.commit()
    return Response(status_code=204)


def _missing_sections(session: Session, issuance: Issuance, code: str) -> list[str]:
    present = {
        "identification": session.get(IssuanceIdentification, issuance.id) is not None,
        "payment": session.get(IssuancePayment, issuance.id) is not None,
        "utility": session.get(IssuanceUtility, issuance.id) is not None,
        "indigency": session.get(IssuanceIndigency, issuance.id) is not None,
        "franchise": session.get(IssuanceFranchise, issuance.id) is not None,
        # A carried-over row without a type does not count (clerk must pick one).
        "assistance": (assist := session.get(IssuanceAssistance, issuance.id))
        is not None
        and assist.assistance_type is not None,
        # A draft may keep the other boxes while the education is still empty.
        "jobseeker": (job := session.get(IssuanceFirstTimeJobseeker, issuance.id))
        is not None
        and bool(job.educational_attainment.strip()),
        "barangay_id": session.get(IssuanceBarangayId, issuance.id) is not None,
        "sectors": session.exec(
            select(IssuanceSector.sector_id).where(
                IssuanceSector.issuance_id == issuance.id
            )
        ).first()
        is not None,
    }
    return [s for s in DOCUMENT_RULES[code]["sections"] if not present[s]]


def _resident_field_missing(session: Session, resident: Resident, field: str) -> bool:
    if field == "photo":
        return session.get(ResidentPhoto, resident.id) is None
    if field == "resident_since":
        return (
            resident.resident_since_year is None and not resident.resident_since_birth
        )
    return getattr(resident, field) in (None, "")


def _address_line(session: Session, resident: Resident) -> str | None:
    street = session.get(Street, resident.street_id) if resident.street_id else None
    first = " ".join(
        p for p in (resident.house_number, street.name if street else None) if p
    )
    parts = [first or None, f"Purok {resident.purok}" if resident.purok else None]
    return ", ".join(p for p in parts if p) or None


def _resolve_purpose(session: Session, issuance: Issuance, name: str | None) -> bool:
    """Remember a purpose typed by the clerk; return True if a row was added."""
    if issuance.purpose_id is not None or not name:
        return False
    clean = _norm(name)
    if not clean:
        return False
    existing = session.exec(
        select(IssuancePurpose).where(
            sa_func.lower(col(IssuancePurpose.name)) == clean.lower()
        )
    ).first()
    added = existing is None
    purpose = existing or IssuancePurpose(name=clean)
    if added:
        session.add(purpose)
        session.flush()
    issuance.purpose_id = purpose.id
    return added


def _issued_card_exists(session: Session, resident_id: uuid.UUID) -> bool:
    return (
        session.exec(
            select(Issuance.id)
            .join(
                IssuanceBarangayId,
                col(IssuanceBarangayId.issuance_id) == col(Issuance.id),
            )
            .where(Issuance.resident_id == resident_id, Issuance.status == "issued")
        ).first()
        is not None
    )


_LOOK_ALIKE_FROM, _LOOK_ALIKE_TO = "OIL", "011"


def _look_alike(value: str) -> str:
    """Compare ID numbers ignoring case, spaces and O/0 and I/L/1 mix-ups."""
    return "".join(_norm(value).upper().split()).translate(
        str.maketrans(_LOOK_ALIKE_FROM, _LOOK_ALIKE_TO)
    )


def _look_alike_sql(column: Any) -> Any:
    return sa_func.translate(
        sa_func.replace(sa_func.upper(column), " ", ""),
        _LOOK_ALIKE_FROM,
        _LOOK_ALIKE_TO,
    )


def _id_number_clash(
    session: Session, number: str, resident_id: uuid.UUID | None
) -> bool:
    """True when another resident holds a number that looks like ``number``.

    With ``resident_id`` None every holder counts (used to skip taken numbers
    when the series hands one out). Archived cards still count: hiding a
    record does not free its number.
    """
    look = _look_alike(number)
    held = select(Resident.id).where(_look_alike_sql(col(Resident.id_number)) == look)
    issued = (
        select(Issuance.id)
        .join(
            IssuanceBarangayId,
            col(IssuanceBarangayId.issuance_id) == col(Issuance.id),
        )
        .where(
            Issuance.status == "issued",
            _look_alike_sql(col(IssuanceBarangayId.id_number)) == look,
        )
    )
    if resident_id is not None:
        held = held.where(Resident.id != resident_id)
        issued = issued.where(Issuance.resident_id != resident_id)
    return (
        session.exec(held).first() is not None
        or session.exec(issued).first() is not None
    )


def _series_row(session: Session, *, lock: bool = False) -> IdNumberSeries:
    """The one numbering-series row (created if a restore left it out)."""
    stmt = select(IdNumberSeries).where(IdNumberSeries.id == 1)
    if lock:
        stmt = stmt.with_for_update()
    row = session.exec(stmt).first()
    if row is None:
        row = IdNumberSeries()
        session.add(row)
        session.flush()
    return row


def _allocate_series_number(session: Session) -> str:
    """Reserve the next number of the series. Call inside the issue transaction.

    The series row is locked until commit, so two clerks never get the same
    number. Numbers that already belong to someone (or look like one that does)
    are skipped, so a series started below the real latest number still works.
    """
    series = _series_row(session, lock=True)
    year = today_manila().year
    if series.restart_yearly and series.counter_year != year:
        series.next_number = 1
    series.counter_year = year
    number = series.next_number
    for _ in range(10000):
        candidate = format_id_number(series, number, year)
        if len(candidate) > 50:
            raise HTTPException(
                status_code=409,
                detail={
                    "code": "id_series_too_long",
                    "message": "The next ID number is longer than 50 characters",
                },
            )
        if not _id_number_clash(session, candidate, None):
            series.next_number = number + 1
            session.add(series)
            return candidate
        number += 1
    raise HTTPException(
        status_code=409,
        detail={
            "code": "id_series_exhausted",
            "message": "No free ID number was found; check the series setup",
        },
    )


def _prepare_id_card(
    session: Session, issuance: Issuance, resident: Resident, user: User
) -> tuple[IssuanceBarangayId, str | None]:
    """Check the ID card rules and settle its number. Raises 409 or 422.

    Returns the card and where its number came from: ``"series"`` (handed out
    by the numbering series), ``"override"`` (an administrator typed a number
    while the series is on) or None (typed by the clerk, or kept from the
    resident's earlier card). With the series off the clerk types the number for
    a new card; a renewal or replacement keeps the resident's current number
    unless another is typed. With the series on, a new card gets the next
    number by itself, and only an administrator may type a different one.
    ``valid_until`` is typed because the validity length is open (D-18).
    """
    card = session.get(IssuanceBarangayId, issuance.id)
    assert card is not None
    if card.valid_until <= issuance.issue_date:
        raise HTTPException(
            status_code=422,
            detail={
                "code": "invalid_valid_until",
                "message": "valid_until must be after the issue date",
            },
        )
    latest = add_months(issuance.issue_date, 12 * settings.BARANGAY_ID_MAX_VALID_YEARS)
    if card.valid_until > latest:
        raise HTTPException(
            status_code=422,
            detail={
                "code": "valid_until_too_long",
                "message": "valid_until is further out than an ID may be valid",
                "latest": latest.isoformat(),
            },
        )
    # A correction replaces a card that is already in the history; skip the
    # new/renewal check for it.
    if issuance.corrects_issuance_id is None:
        has_card = _issued_card_exists(session, resident.id)
        has_number = resident.id_number is not None
        if card.transaction_type == "new" and (has_card or has_number):
            raise HTTPException(
                status_code=409,
                detail={
                    "code": "id_already_exists",
                    "message": "This resident already has an ID. "
                    "Use renewal or replacement",
                },
            )
        if card.transaction_type != "new" and not (has_card or has_number):
            raise HTTPException(
                status_code=409,
                detail={
                    "code": "no_earlier_id",
                    "message": "This resident has no earlier ID. Use new",
                },
            )
    typed = _norm(card.id_number) if card.id_number else None
    source: str | None = None
    number: str | None
    if _series_row(session).enabled:
        if typed and typed != resident.id_number:
            if not has_permission(user, Permission.ID_OVERRIDE):
                raise HTTPException(
                    status_code=403,
                    detail={
                        "code": "id_number_automatic",
                        "message": "ID numbers are assigned automatically; "
                        "only an administrator may type one",
                    },
                )
            number, source = typed, "override"
        elif resident.id_number:
            number = resident.id_number
        elif issuance.corrects_issuance_id is None:
            number, source = _allocate_series_number(session), "series"
        else:
            number = None
    else:
        number = typed or resident.id_number
    if number is None or not number:
        raise HTTPException(status_code=422, detail={"code": "id_number_required"})
    if source != "series" and _id_number_clash(session, number, resident.id):
        raise HTTPException(
            status_code=409,
            detail={
                "code": "id_number_in_use",
                "message": "This ID number belongs to another resident",
            },
        )
    card.id_number = number
    return card, source


def _require_free_tricycle(session: Session, issuance: Issuance) -> None:
    """One tricycle, one valid franchise: refuse a second holder while one is valid."""
    mine = session.get(IssuanceFranchise, issuance.id)
    if mine is None:
        return
    taken = (
        select(Issuance.id)
        .join(IssuanceFranchise, col(IssuanceFranchise.issuance_id) == col(Issuance.id))
        .where(
            IssuanceFranchise.tricycle_id == mine.tricycle_id,
            Issuance.status == "issued",
            Issuance.resident_id != issuance.resident_id,
            (col(Issuance.expires_on).is_(None))
            | (col(Issuance.expires_on) >= today_manila()),
        )
    )
    if issuance.corrects_issuance_id is not None:
        taken = taken.where(Issuance.id != issuance.corrects_issuance_id)
    if session.exec(taken).first() is not None:
        raise HTTPException(
            status_code=409,
            detail={
                "code": "tricycle_has_valid_franchise",
                "message": "This tricycle already has a valid franchise "
                "issued to another resident",
            },
        )


def _archive_record(
    session: Session,
    issuance: Issuance,
    user: User,
    reason: str,
    *,
    automatic: bool = False,
) -> None:
    """Hide a locked issued or voided record and audit it. The caller commits.

    ``automatic`` marks the archive that follows a void.
    """
    now = datetime.now(UTC)
    issuance.archived_at = now
    issuance.archived_by_user_id = user.id
    issuance.archive_reason = reason
    issuance.original_status = issuance.status
    issuance.updated_at = now
    session.add(issuance)
    details: dict[str, Any] = {
        "reference_no": issuance.reference_no,
        "original_status": issuance.original_status,
    }
    if automatic:
        details["automatic"] = True
    record_audit_event(
        session,
        action="issuance.archive",
        actor=user,
        module=MODULE,
        record_type="issuance",
        record_id=issuance.id,
        reason=reason,
        details=details,
    )


def _void_replaced_original(session: Session, correction: Issuance, user: User) -> None:
    """Void the document a correction replaces, in the same transaction.

    Staff cannot void by hand, but issuing a correction they are allowed to make
    must not leave two valid documents, so the original is voided here with an
    automatic reason and its own audit event.
    """
    original = session.exec(
        select(Issuance)
        .where(Issuance.id == correction.corrects_issuance_id)
        .with_for_update()
    ).first()
    if original is None or original.status != "issued":
        return
    if original.archived_at is not None:
        raise HTTPException(
            status_code=409,
            detail="The document being corrected is archived. Restore it first",
        )
    why = correction.correction_reason or ""
    reason = f"Replaced by correction {correction.reference_no}. Reason: {why}"
    original.status = "voided"
    original.void_reason = reason[:500]
    original.updated_at = datetime.now(UTC)
    session.add(original)
    record_audit_event(
        session,
        action="issuance.void",
        actor=user,
        module=MODULE,
        record_type="issuance",
        record_id=original.id,
        reason=original.void_reason,
        details={
            "reference_no": original.reference_no,
            "replaced_by": correction.reference_no,
            "automatic": True,
        },
    )
    _archive_record(session, original, user, original.void_reason, automatic=True)


def _settle_privilege_payment(
    session: Session, issuance: Issuance, resident_id: uuid.UUID
) -> None:
    """Bring the payment in line with the resident's privilege at the moment of issuing.

    The privilege may have been granted after the draft was saved (the payment
    becomes free) or revoked (a payment that still claims the privilege is
    refused, and the clerk enters the receipt again). Patch 390.
    """
    payment = session.get(IssuancePayment, issuance.id)
    if payment is None:
        return
    privileged = has_developers_privilege(session, resident_id)
    if privileged and payment.free_basis != DEVELOPERS_PRIVILEGE:
        payment.is_free = True
        payment.official_receipt_no = FREE_RECEIPT
        payment.free_basis = DEVELOPERS_PRIVILEGE
        session.add(payment)
    elif not privileged and payment.free_basis == DEVELOPERS_PRIVILEGE:
        raise HTTPException(
            status_code=409,
            detail={
                "code": "privilege_revoked",
                "message": "The Developers Privilege ended; enter the payment again",
            },
        )


@router.post("/{issuance_id}/issue", response_model=IssuancePublic)
def issue(
    issuance_id: uuid.UUID,
    session: SessionDep,
    user: WriteUser,
    body: Annotated[IssueRequest | None, Body()] = None,
) -> IssuancePublic:
    """Turn a complete draft into an issued document with a reference number."""
    issuance = session.exec(
        select(Issuance).where(Issuance.id == issuance_id).with_for_update()
    ).first()
    if issuance is None:
        raise HTTPException(status_code=404, detail="Issuance not found")
    _require_draft(issuance)
    doc_type = session.get(DocumentType, issuance.document_type_id)
    assert doc_type is not None
    # Locked and re-read, so a death or archive recorded at the same moment is
    # either seen here or waits until this document is saved.
    resident = session.exec(
        select(Resident)
        .where(Resident.id == issuance.resident_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    ).one()
    _require_active(resident)

    missing = _missing_sections(session, issuance, doc_type.code)
    if missing:
        raise HTTPException(
            status_code=422, detail={"code": "missing_sections", "sections": missing}
        )
    missing_fields = [
        f
        for f in DOCUMENT_RULES[doc_type.code]["resident_fields"]
        if _resident_field_missing(session, resident, f)
    ]
    if missing_fields:
        raise HTTPException(
            status_code=422,
            detail={"code": "missing_resident_fields", "fields": missing_fields},
        )
    _settle_privilege_payment(session, issuance, resident.id)
    if doc_type.one_per_resident:
        # Lock the resident so two issues for the same person cannot both pass.
        session.exec(
            select(Resident.id).where(Resident.id == resident.id).with_for_update()
        ).first()
        existing = select(Issuance.id).where(
            Issuance.resident_id == issuance.resident_id,
            Issuance.document_type_id == issuance.document_type_id,
            Issuance.status == "issued",
        )
        if issuance.corrects_issuance_id is not None:
            existing = existing.where(Issuance.id != issuance.corrects_issuance_id)
        if session.exec(existing).first() is not None:
            raise HTTPException(
                status_code=409,
                detail="This resident already has this document. "
                "Void it first or correct it",
            )
    if doc_type.code == "FRANCHISE_CLEARANCE":
        _require_free_tricycle(session, issuance)
        _apply_corrected_vehicle(session, issuance)
    payment = session.get(IssuancePayment, issuance.id)
    shared_receipt_with: str | None = None
    if (
        payment is not None
        and not payment.is_free
        and payment.official_receipt_no != TO_FOLLOW_RECEIPT
    ):
        clash = (
            select(Issuance)
            .join(IssuancePayment, col(IssuancePayment.issuance_id) == col(Issuance.id))
            .where(
                IssuancePayment.official_receipt_no == payment.official_receipt_no,
                Issuance.status == "issued",
                Issuance.id != issuance.id,
            )
        )
        if issuance.corrects_issuance_id is not None:
            clash = clash.where(Issuance.id != issuance.corrects_issuance_id)
        newest_first = (col(Issuance.issued_at).desc(), col(Issuance.id))
        # A holder that needs the clerk's say-so: another person's document, or
        # this person's own once the 3 hours are over. Archived ones count too.
        recent = datetime.now(UTC) - timedelta(hours=SAME_PERSON_RECEIPT_HOURS)
        holder = session.exec(
            clash.where(
                or_(
                    col(Issuance.resident_id) != issuance.resident_id,
                    col(Issuance.issued_at) < recent,
                )
            ).order_by(*newest_first)
        ).first()
        if holder is None:
            # Every document with this number is this person's, issued within
            # the last 3 hours: one receipt for several documents, no warning.
            own = session.exec(clash.order_by(*newest_first)).first()
            if own is not None:
                shared_receipt_with = own.reference_no
        elif body and body.confirm_shared_receipt:
            # One receipt may pay for several documents: the clerk confirmed it.
            shared_receipt_with = holder.reference_no
        else:
            # Name the document, so the clerk can find it. No resident details.
            holder_type = session.get(DocumentType, holder.document_type_id)
            assert holder_type is not None
            raise HTTPException(
                status_code=409,
                detail={
                    "code": "receipt_in_use",
                    "message": "This official receipt number is already used "
                    "by another document",
                    "reference_no": holder.reference_no,
                    "document_type": holder_type.code,
                    "issue_date": holder.issue_date.isoformat(),
                    "archived": holder.archived_at is not None,
                },
            )

    card: IssuanceBarangayId | None = None
    number_source: str | None = None
    if doc_type.code == "BARANGAY_ID":
        _require_id_permission(user, doc_type.code)
        # Lock the resident so two cards cannot take the same number or
        # both be "new" for one person.
        session.exec(
            select(Resident.id).where(Resident.id == resident.id).with_for_update()
        ).first()
        card, number_source = _prepare_id_card(session, issuance, resident, user)

    # Last of the checks, so the more specific messages above come first.
    duplicate_of: str | None = None
    if not doc_type.one_per_resident:
        # Lock the resident so two clerks issuing at once both see each other.
        session.exec(
            select(Resident.id).where(Resident.id == resident.id).with_for_update()
        ).first()
        same_day = select(Issuance.reference_no).where(
            Issuance.resident_id == issuance.resident_id,
            Issuance.document_type_id == issuance.document_type_id,
            Issuance.issue_date == issuance.issue_date,
            Issuance.status == "issued",
            Issuance.id != issuance.id,
        )
        if issuance.corrects_issuance_id is not None:
            # A correction replaces its original; that is not a duplicate.
            same_day = same_day.where(Issuance.id != issuance.corrects_issuance_id)
        earlier = session.exec(same_day.order_by(col(Issuance.issued_at))).first()
        if earlier is not None:
            if not (body and body.confirm_duplicate):
                raise HTTPException(
                    status_code=409,
                    detail={
                        "code": "duplicate_same_day",
                        "message": "This resident already has this document "
                        "dated the same day",
                        "reference_no": earlier,
                        "issue_date": issuance.issue_date.isoformat(),
                    },
                )
            duplicate_of = earlier

    purpose_added = _resolve_purpose(
        session, issuance, body.purpose_name if body else None
    )
    sequence_value = (
        session.connection()
        .execute(text("SELECT nextval('issuance_reference_seq')"))
        .scalar_one()
    )
    now = datetime.now(UTC)
    issuance.reference_no = f"ISS-{today_manila().year}-{sequence_value:06d}"
    issuance.status = "issued"
    issuance.issued_at = now
    issuance.issued_by_user_id = user.id
    issuance.updated_at = now
    if doc_type.code == "FIRST_TIME_JOBSEEKER":
        # The witness is whoever issues the document, which may be a different
        # user from the one who saved the draft.
        job = session.get(IssuanceFirstTimeJobseeker, issuance.id)
        if job is not None:
            job.witness_name = _user_display_name(user)
            session.add(job)
    if doc_type.validity_months:
        issuance.expires_on = add_months(issuance.issue_date, doc_type.validity_months)
    if card is not None:
        issuance.expires_on = card.valid_until
        session.add(card)
        resident.id_number = card.id_number
        resident.updated_at = now
        session.add(resident)
    session.add(issuance)
    session.add(
        IssuanceResidentSnapshot(
            issuance_id=issuance.id,
            full_name=build_full_name(resident),
            address_line=_address_line(session, resident),
            birth_date=resident.birthdate,
            birth_place=resident.birth_place,
            sex=resident.sex,
            civil_status=resident.civil_status,
            resident_since_year=resident.resident_since_year,
            resident_since_birth=resident.resident_since_birth,
            emergency_contact_name=resident.emergency_contact_name if card else None,
            emergency_contact_address=(
                resident.emergency_contact_address if card else None
            ),
            emergency_contact_phone=resident.emergency_contact_phone if card else None,
        )
    )
    details: dict[str, Any] = {
        "document_type": doc_type.code,
        "reference_no": issuance.reference_no,
    }
    if card is not None:
        details["id_transaction"] = card.transaction_type
    if number_source is not None:
        details["id_number_source"] = number_source
    if purpose_added:
        details["purpose_added"] = True
    if duplicate_of is not None:
        details["duplicate_of"] = duplicate_of
    if shared_receipt_with is not None:
        details["shared_receipt_with"] = shared_receipt_with
    if issuance.corrects_issuance_id is not None:
        details["corrects"] = str(issuance.corrects_issuance_id)
    record_audit_event(
        session,
        action="issuance.issue",
        actor=user,
        module=MODULE,
        record_type="issuance",
        record_id=issuance.id,
        details=details,
    )
    if issuance.corrects_issuance_id is not None:
        _void_replaced_original(session, issuance, user)
    try:
        session.commit()
    except IntegrityError as exc:
        # Two clerks took the same ID number at once; the unique index decided.
        session.rollback()
        if card is None:
            raise
        raise HTTPException(
            status_code=409,
            detail={
                "code": "id_number_in_use",
                "message": "This ID number belongs to another resident",
            },
        ) from exc
    session.refresh(issuance)
    return _public(session, issuance)


@router.post("/{issuance_id}/correct", response_model=IssuancePublic, status_code=201)
def correct(
    issuance_id: uuid.UUID, body: ReasonRequest, session: SessionDep, user: WriteUser
) -> IssuancePublic:
    """Start a correction: a new draft copied from an issued document.

    The issued document is not changed yet. Edit the draft, then issue it: the
    original is voided automatically at that moment (same transaction).
    """
    original = _get_or_404(session, issuance_id)
    if original.status != "issued":
        raise HTTPException(
            status_code=409, detail="Only an issued document can be corrected"
        )
    _require_not_archived(original)
    original_type = session.get(DocumentType, original.document_type_id)
    assert original_type is not None
    _require_id_permission(user, original_type.code)
    _require_active(_resident(session, original.resident_id))
    open_draft = session.exec(
        select(Issuance.id).where(
            Issuance.corrects_issuance_id == original.id, Issuance.status == "draft"
        )
    ).first()
    if open_draft is not None:
        raise HTTPException(
            status_code=409,
            detail={"code": "correction_in_progress", "draft_id": str(open_draft)},
        )
    draft = Issuance(
        document_type_id=original.document_type_id,
        resident_id=original.resident_id,
        issue_date=today_manila(),
        purpose_id=original.purpose_id,
        remarks=original.remarks,
        additional_statement=original.additional_statement,
        signatory_official_id=original.signatory_official_id,
        corrects_issuance_id=original.id,
        correction_reason=body.reason,
        created_by_user_id=user.id,
    )
    session.add(draft)
    session.flush()
    for model in (
        IssuanceIdentification,
        IssuancePayment,
        IssuanceUtility,
        IssuanceIndigency,
        IssuanceFranchise,
        IssuanceFranchiseDraft,
        IssuanceAssistance,
        IssuanceFirstTimeJobseeker,
        IssuanceBarangayId,
    ):
        row = session.get(model, original.id)
        if row is not None:
            row_values: dict[str, Any] = {**row.model_dump(), "issuance_id": draft.id}
            session.add(model(**row_values))
    for sector in session.exec(
        select(IssuanceSector).where(IssuanceSector.issuance_id == original.id)
    ).all():
        sector_values: dict[str, Any] = {**sector.model_dump(), "issuance_id": draft.id}
        session.add(IssuanceSector(**sector_values))
    record_audit_event(
        session,
        action="issuance.correct",
        actor=user,
        module=MODULE,
        record_type="issuance",
        record_id=original.id,
        reason=body.reason,
        details={"draft_id": str(draft.id), "reference_no": original.reference_no},
    )
    session.commit()
    session.refresh(draft)
    return _public(session, draft)


# What the Activity Log shows for each way of printing or saving a copy.
_PRINT_MODE_LABELS = {
    "data": "data only",
    "form": "form and data",
    "pdf": "saved as PDF file",
    "docx": "saved as Word file",
}


@router.post("/{issuance_id}/printed", status_code=204)
def record_print(
    issuance_id: uuid.UUID, body: PrintedRequest, session: SessionDep, user: WriteUser
) -> Response:
    """Write an ``issuance.print`` audit row. The browser calls it before printing
    or before it saves a PDF or Word copy (``mode`` ``pdf`` / ``docx``).

    Only an issued document can be printed or saved. ``copy`` counts every print of this
    document so far (1 is the first print, 2 or more are reprints).
    """
    issuance = _get_or_404(session, issuance_id)
    if issuance.status != "issued":
        raise HTTPException(
            status_code=409, detail="Only an issued document can be printed"
        )
    _require_not_archived(issuance)
    earlier = session.exec(
        select(sa_func.count())
        .select_from(AuditLog)
        .where(
            col(AuditLog.action) == "issuance.print",
            col(AuditLog.record_id) == str(issuance.id),
        )
    ).one()
    record_audit_event(
        session,
        action="issuance.print",
        actor=user,
        module=MODULE,
        record_type="issuance",
        record_id=issuance.id,
        details={
            "reference_no": issuance.reference_no,
            "mode": _PRINT_MODE_LABELS[body.mode],
            "copy": earlier + 1,
        },
        commit=True,
    )
    return Response(status_code=204)


@router.post("/{issuance_id}/void", response_model=IssuancePublic)
def void(
    issuance_id: uuid.UUID, body: ReasonRequest, session: SessionDep, user: VoidUser
) -> IssuancePublic:
    """Void an issued document and archive it with the same reason."""
    issuance = session.exec(
        select(Issuance).where(Issuance.id == issuance_id).with_for_update()
    ).first()
    if issuance is None:
        raise HTTPException(status_code=404, detail="Issuance not found")
    if issuance.status != "issued":
        raise HTTPException(
            status_code=409, detail="Only an issued document can be voided"
        )
    _require_not_archived(issuance)
    issuance.status = "voided"
    issuance.void_reason = body.reason
    issuance.updated_at = datetime.now(UTC)
    session.add(issuance)
    record_audit_event(
        session,
        action="issuance.void",
        actor=user,
        module=MODULE,
        record_type="issuance",
        record_id=issuance.id,
        reason=body.reason,
        details={"reference_no": issuance.reference_no},
    )
    _archive_record(session, issuance, user, body.reason, automatic=True)
    session.commit()
    session.refresh(issuance)
    return _public(session, issuance)


@router.post("/{issuance_id}/archive", response_model=IssuancePublic)
def archive(
    issuance_id: uuid.UUID, body: ReasonRequest, session: SessionDep, user: ArchiveUser
) -> IssuancePublic:
    """Hide an issued or voided record. Nothing is deleted and ``status`` stays.

    The status the record had is stored next to who, when and why. A draft is
    not archived: it is discarded instead.
    """
    issuance = session.exec(
        select(Issuance).where(Issuance.id == issuance_id).with_for_update()
    ).first()
    if issuance is None:
        raise HTTPException(status_code=404, detail="Issuance not found")
    if issuance.archived_at is not None:
        raise HTTPException(status_code=409, detail="This document is already archived")
    if issuance.status not in ("issued", "voided"):
        raise HTTPException(
            status_code=409,
            detail="Only an issued or voided document can be archived",
        )
    _archive_record(session, issuance, user, body.reason)
    session.commit()
    session.refresh(issuance)
    return _public(session, issuance)


@router.post("/{issuance_id}/restore", response_model=IssuancePublic)
def restore(
    issuance_id: uuid.UUID, session: SessionDep, user: ArchiveUser
) -> IssuancePublic:
    """Bring an archived record back exactly as it was.

    This is not an issue: no new reference number, no new issue date and no
    ``issuance.issue`` row. The audit row keeps the original archive time and
    reason.
    """
    issuance = session.exec(
        select(Issuance).where(Issuance.id == issuance_id).with_for_update()
    ).first()
    if issuance is None:
        raise HTTPException(status_code=404, detail="Issuance not found")
    if issuance.archived_at is None:
        raise HTTPException(status_code=409, detail="This document is not archived")
    details: dict[str, Any] = {
        "reference_no": issuance.reference_no,
        "original_status": issuance.original_status,
        "archive_reason": issuance.archive_reason,
    }
    issuance.archived_at = None
    issuance.archived_by_user_id = None
    issuance.archive_reason = None
    issuance.original_status = None
    issuance.updated_at = datetime.now(UTC)
    session.add(issuance)
    record_audit_event(
        session,
        action="issuance.restore",
        actor=user,
        module=MODULE,
        record_type="issuance",
        record_id=issuance.id,
        details=details,
    )
    session.commit()
    session.refresh(issuance)
    return _public(session, issuance)
