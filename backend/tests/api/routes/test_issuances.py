"""Issuance core: drafts, issuing, correcting, voiding, and the rules around them."""

import re
import uuid
from collections.abc import Generator
from datetime import date, datetime, timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlmodel import Session, col, delete, select

from app.core import dates
from app.core.config import settings
from app.core.dates import add_months, receipt_date, today_manila
from app.models_foundation import (
    AuditLog,
    IdType,
    IssuancePurpose,
    Official,
    Sector,
    Street,
    TricycleAssociation,
)
from app.models_issuance import DOCUMENT_RULES, Issuance, Tricycle
from app.models_residents import Resident
from tests.utils.utils import random_lower_string

API = settings.API_V1_STR
ISS = f"{API}/issuances"
Headers = dict[str, str]

_CACHE: dict[str, int] = {}


@pytest.fixture(scope="module", autouse=True)
def _tidy_up(db: Session) -> Generator[None]:
    """Remove what these tests add to lists that other tests expect to be empty."""
    yield
    db.rollback()
    db.execute(delete(Issuance).where(col(Issuance.corrects_issuance_id).is_not(None)))
    db.execute(delete(Issuance))
    db.execute(delete(Tricycle))
    db.execute(delete(Resident).where(col(Resident.street_id).is_not(None)))
    db.execute(delete(Street))
    db.execute(delete(TricycleAssociation))
    db.execute(delete(Official))
    db.execute(
        delete(IssuancePurpose).where(col(IssuancePurpose.name).like("ZZ test %"))
    )
    db.execute(delete(IdType).where(col(IdType.name).like("ZZ test %")))
    db.execute(delete(Sector).where(col(Sector.name).like("ZZ test %")))
    db.commit()


@pytest.fixture(scope="module")
def street_id(db: Session) -> int:
    street = Street(name=f"Test St {random_lower_string()[:8]}")
    db.add(street)
    db.commit()
    assert street.id is not None
    return street.id


@pytest.fixture(scope="module")
def association_id(db: Session) -> int:
    assoc = TricycleAssociation(name=f"Test Assoc {random_lower_string()[:8]}")
    db.add(assoc)
    db.commit()
    assert assoc.id is not None
    return assoc.id


@pytest.fixture(scope="module")
def official_id(db: Session) -> uuid.UUID:
    official = Official(
        full_name="Test Official",
        position="Punong Barangay",
        term_start=date(2023, 1, 1),
    )
    db.add(official)
    db.commit()
    return official.id


def _lookup_id(client: TestClient, headers: Headers, path: str, **match: str) -> int:
    key = path + str(match)
    if key not in _CACHE:
        rows = client.get(f"{API}/lookups/{path}", headers=headers).json()
        row = (
            next(r for r in rows if all(r.get(k) == v for k, v in match.items()))
            if match
            else rows[0]
        )
        _CACHE[key] = row["id"]
    return _CACHE[key]


def _doc(client: TestClient, headers: Headers, code: str) -> int:
    return _lookup_id(client, headers, "document-types", code=code)


def _resident(
    client: TestClient, headers: Headers, street_id: int | None = None, **extra: object
) -> dict:
    body: dict[str, object] = {
        "first_name": f"Test{random_lower_string()[:8]}",
        "last_name": f"Last{random_lower_string()[:8]}",
        "birthdate": "1990-05-17",
        "birth_place": "Los Baños",
        "sex": "Female",
        "civil_status": "Single",
        "house_number": "12",
        "purok": 3,
    }
    if street_id is not None:
        body["street_id"] = street_id
    body.update(extra)
    r = client.post(f"{API}/residents/", headers=headers, json=body)
    assert r.status_code == 201, r.text
    return r.json()


def _ident(client: TestClient, headers: Headers) -> dict:
    return {
        "id_type_id": _lookup_id(client, headers, "id-types"),
        "id_number": "N01-23-456789",
    }


def _receipt() -> dict:
    return {"official_receipt_no": f"OR-{random_lower_string()[:10]}"}


def _clearance(
    client: TestClient, headers: Headers, resident_id: str, **extra: object
) -> dict:
    body: dict[str, object] = {
        "document_type_id": _doc(client, headers, "BARANGAY_CLEARANCE"),
        "resident_id": resident_id,
        "identification": _ident(client, headers),
        "payment": _receipt(),
    }
    body.update(extra)
    r = client.post(f"{ISS}/", headers=headers, json=body)
    assert r.status_code == 201, r.text
    return r.json()


def _issue(
    client: TestClient, headers: Headers, issuance_id: str, **body: object
) -> dict:
    r = client.post(f"{ISS}/{issuance_id}/issue", headers=headers, json=body or None)
    assert r.status_code == 200, r.text
    return r.json()


def _audit(db: Session, record_id: str) -> list[str]:
    db.rollback()
    return list(
        db.exec(
            select(AuditLog.action).where(col(AuditLog.record_id) == record_id)
        ).all()
    )


# --- Access -------------------------------------------------------------------


def test_requires_login(client: TestClient) -> None:
    assert client.get(f"{ISS}/").status_code == 401
    assert client.post(f"{ISS}/", json={}).status_code == 401


def test_document_type_without_rules_is_not_implemented(
    client: TestClient,
    staff_token_headers: Headers,
    street_id: int,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # Every seeded type has rules now, so take one away to reach the 501 path.
    monkeypatch.delitem(DOCUMENT_RULES, "BARANGAY_ID")
    res = _resident(client, staff_token_headers, street_id)
    r = client.post(
        f"{ISS}/",
        headers=staff_token_headers,
        json={
            "document_type_id": _doc(client, staff_token_headers, "BARANGAY_ID"),
            "resident_id": res["id"],
        },
    )
    assert r.status_code == 501


# --- Drafts -------------------------------------------------------------------


def test_create_clearance_draft_has_defaults(
    client: TestClient, staff_token_headers: Headers, street_id: int
) -> None:
    res = _resident(client, staff_token_headers, street_id)
    draft = _clearance(client, staff_token_headers, res["id"])
    assert draft["status"] == "draft"
    assert draft["reference_no"] is None
    assert draft["remarks"] == "NO DEROGATORY RECORD ON FILE"
    assert draft["issue_date"] == today_manila().isoformat()
    assert draft["resident_name"] == res["full_name"]
    assert draft["identification"]["place_of_issue"] == "Los Baños, Laguna"
    assert draft["identification"]["date_of_issue"] == today_manila().isoformat()
    assert draft["payment"]["is_free"] is False
    assert draft["snapshot"] is None


def test_update_draft_changes_only_what_is_sent(
    client: TestClient,
    staff_token_headers: Headers,
    street_id: int,
    official_id: uuid.UUID,
) -> None:
    res = _resident(client, staff_token_headers, street_id)
    draft = _clearance(client, staff_token_headers, res["id"], remarks="First remark")
    r = client.patch(
        f"{ISS}/{draft['id']}",
        headers=staff_token_headers,
        json={"signatory_official_id": str(official_id)},
    )
    assert r.status_code == 200, r.text
    assert r.json()["remarks"] == "First remark"
    assert r.json()["signatory_official_id"] == str(official_id)
    assert (
        r.json()["payment"]["official_receipt_no"]
        == draft["payment"]["official_receipt_no"]
    )
    # Sending a section as null removes it.
    r = client.patch(
        f"{ISS}/{draft['id']}", headers=staff_token_headers, json={"payment": None}
    )
    assert r.json()["payment"] is None
    # Remarks can be cleared on purpose.
    r = client.patch(
        f"{ISS}/{draft['id']}", headers=staff_token_headers, json={"remarks": None}
    )
    assert r.json()["remarks"] is None


def test_section_for_another_document_type_is_rejected(
    client: TestClient, staff_token_headers: Headers, street_id: int
) -> None:
    res = _resident(client, staff_token_headers, street_id)
    draft = _clearance(client, staff_token_headers, res["id"])
    r = client.patch(
        f"{ISS}/{draft['id']}",
        headers=staff_token_headers,
        json={"indigency": {"addressed_to_office": "Some Office"}},
    )
    assert r.status_code == 422


def test_unknown_references_are_rejected(
    client: TestClient, staff_token_headers: Headers, street_id: int
) -> None:
    res = _resident(client, staff_token_headers, street_id)
    doc = _doc(client, staff_token_headers, "BARANGAY_CLEARANCE")
    base = {"document_type_id": doc, "resident_id": res["id"]}
    for extra in (
        {"purpose_id": 999999},
        {"signatory_official_id": str(uuid.uuid4())},
        {"identification": {"id_type_id": 999999, "id_number": "X"}},
    ):
        r = client.post(f"{ISS}/", headers=staff_token_headers, json={**base, **extra})
        assert r.status_code == 422, extra
    r = client.post(
        f"{ISS}/",
        headers=staff_token_headers,
        json={**base, "resident_id": str(uuid.uuid4())},
    )
    assert r.status_code == 422
    r = client.post(
        f"{ISS}/",
        headers=staff_token_headers,
        json={**base, "document_type_id": 999999},
    )
    assert r.status_code == 422


def test_payment_rules(
    client: TestClient, staff_token_headers: Headers, street_id: int
) -> None:
    res = _resident(client, staff_token_headers, street_id)
    doc = _doc(client, staff_token_headers, "BARANGAY_CLEARANCE")

    def create(payment: dict) -> int:
        return client.post(
            f"{ISS}/",
            headers=staff_token_headers,
            json={
                "document_type_id": doc,
                "resident_id": res["id"],
                "payment": payment,
            },
        ).status_code

    assert create({}) == 422  # not free, no receipt number
    assert (
        create({"official_receipt_no": "foc"}) == 422
    )  # FOC is only for free documents
    assert create({"is_free": True, "official_receipt_no": "OR-1"}) == 422
    future = (receipt_date() + timedelta(days=1)).isoformat()
    assert create({"official_receipt_no": "OR-2", "date_of_payment": future}) == 422
    r = client.post(
        f"{ISS}/",
        headers=staff_token_headers,
        json={
            "document_type_id": doc,
            "resident_id": res["id"],
            "payment": {"is_free": True},
        },
    )
    assert r.status_code == 201
    assert r.json()["payment"]["official_receipt_no"] == "FOC"


def test_future_issue_date_is_rejected(
    client: TestClient, staff_token_headers: Headers, street_id: int
) -> None:
    res = _resident(client, staff_token_headers, street_id)
    future = (today_manila() + timedelta(days=1)).isoformat()
    r = client.post(
        f"{ISS}/",
        headers=staff_token_headers,
        json={
            "document_type_id": _doc(client, staff_token_headers, "BARANGAY_CLEARANCE"),
            "resident_id": res["id"],
            "issue_date": future,
        },
    )
    assert r.status_code == 422


def test_archived_resident_cannot_receive_documents(
    client: TestClient,
    staff_token_headers: Headers,
    superuser_token_headers: Headers,
    street_id: int,
) -> None:
    res = _resident(client, staff_token_headers, street_id)
    draft = _clearance(client, staff_token_headers, res["id"])
    r = client.post(
        f"{API}/residents/{res['id']}/archive",
        headers=superuser_token_headers,
        json={"reason": "Moved away"},
    )
    assert r.status_code == 200, r.text
    r = client.post(
        f"{ISS}/",
        headers=staff_token_headers,
        json={
            "document_type_id": _doc(client, staff_token_headers, "BARANGAY_CLEARANCE"),
            "resident_id": res["id"],
        },
    )
    assert r.status_code == 409
    assert (
        client.post(
            f"{ISS}/{draft['id']}/issue", headers=staff_token_headers
        ).status_code
        == 409
    )


def test_discard_draft(
    client: TestClient, staff_token_headers: Headers, street_id: int
) -> None:
    res = _resident(client, staff_token_headers, street_id)
    draft = _clearance(client, staff_token_headers, res["id"])
    assert (
        client.delete(f"{ISS}/{draft['id']}", headers=staff_token_headers).status_code
        == 204
    )
    assert (
        client.get(f"{ISS}/{draft['id']}", headers=staff_token_headers).status_code
        == 404
    )
    assert (
        client.delete(f"{ISS}/{draft['id']}", headers=staff_token_headers).status_code
        == 404
    )


# --- Issuing ------------------------------------------------------------------


def test_issue_clearance(
    client: TestClient, staff_token_headers: Headers, street_id: int, db: Session
) -> None:
    res = _resident(
        client, staff_token_headers, street_id, middle_name="Mid", suffix="Jr."
    )
    draft = _clearance(client, staff_token_headers, res["id"])
    issued = _issue(client, staff_token_headers, draft["id"])
    assert issued["id"] == draft["id"]
    assert issued["status"] == "issued"
    assert re.fullmatch(rf"ISS-{today_manila().year}-\d{{6}}", issued["reference_no"])
    assert issued["issued_by_user_id"] is not None
    assert issued["issued_at"] is not None
    assert (
        issued["expires_on"]
        == add_months(date.fromisoformat(issued["issue_date"]), 2).isoformat()
    )
    snap = issued["snapshot"]
    assert snap["full_name"] == res["full_name"]
    assert snap["address_line"] == "12 " + db.get(Street, street_id).name + ", Purok 3"  # type: ignore[union-attr]
    assert snap["birth_date"] == "1990-05-17"
    assert snap["civil_status"] == "Single"
    assert "issuance.issue" in _audit(db, draft["id"])


def test_printing_is_audited_with_a_copy_count(
    client: TestClient, staff_token_headers: Headers, street_id: int, db: Session
) -> None:
    res = _resident(client, staff_token_headers, street_id)
    draft = _clearance(client, staff_token_headers, res["id"])
    url = f"{ISS}/{draft['id']}/printed"
    # A draft is not a document yet.
    r = client.post(url, headers=staff_token_headers, json={"mode": "data"})
    assert r.status_code == 409
    issued = _issue(client, staff_token_headers, draft["id"])
    assert (
        client.post(url, headers=staff_token_headers, json={"mode": "x"}).status_code
        == 422
    )
    for mode in ("data", "form", "pdf", "docx"):
        r = client.post(url, headers=staff_token_headers, json={"mode": mode})
        assert r.status_code == 204, r.text
    db.rollback()
    rows = db.exec(
        select(AuditLog)
        .where(
            col(AuditLog.record_id) == draft["id"],
            col(AuditLog.action) == "issuance.print",
        )
        .order_by(col(AuditLog.occurred_at))
    ).all()
    assert [r.details["copy"] for r in rows] == [1, 2, 3, 4]
    assert [r.details["mode"] for r in rows] == [
        "data only",
        "form and data",
        "saved as PDF file",
        "saved as Word file",
    ]
    assert rows[0].details["reference_no"] == issued["reference_no"]
    assert all(r.actor_email for r in rows)


def test_printing_requires_login(client: TestClient) -> None:
    r = client.post(f"{ISS}/{uuid.uuid4()}/printed", json={"mode": "data"})
    assert r.status_code == 401


def test_snapshot_survives_later_resident_edit(
    client: TestClient, staff_token_headers: Headers, street_id: int
) -> None:
    res = _resident(client, staff_token_headers, street_id)
    issued = _issue(
        client,
        staff_token_headers,
        _clearance(client, staff_token_headers, res["id"])["id"],
    )
    r = client.patch(
        f"{API}/residents/{res['id']}",
        headers=staff_token_headers,
        json={"last_name": "Changed"},
    )
    assert r.status_code == 200
    again = client.get(f"{ISS}/{issued['id']}", headers=staff_token_headers).json()
    assert again["snapshot"]["full_name"] == res["full_name"]
    assert again["resident_name"].endswith(
        "Changed"
    )  # the live name; the snapshot is the printed one


def test_reference_numbers_are_unique_and_increase(
    client: TestClient, staff_token_headers: Headers, street_id: int
) -> None:
    res = _resident(client, staff_token_headers, street_id)
    refs = [
        _issue(
            client,
            staff_token_headers,
            _clearance(client, staff_token_headers, res["id"])["id"],
            confirm_duplicate=True,
        )["reference_no"]
        for _ in range(3)
    ]
    numbers = [int(r.rsplit("-", 1)[1]) for r in refs]
    assert numbers == sorted(numbers)
    assert len(set(refs)) == 3


def test_issue_reports_missing_sections(
    client: TestClient, staff_token_headers: Headers, street_id: int
) -> None:
    res = _resident(client, staff_token_headers, street_id)
    r = client.post(
        f"{ISS}/",
        headers=staff_token_headers,
        json={
            "document_type_id": _doc(client, staff_token_headers, "BARANGAY_CLEARANCE"),
            "resident_id": res["id"],
        },
    )
    r = client.post(f"{ISS}/{r.json()['id']}/issue", headers=staff_token_headers)
    assert r.status_code == 422
    assert r.json()["detail"] == {
        "code": "missing_sections",
        "sections": ["identification", "payment"],
    }


def test_issue_reports_missing_resident_fields(
    client: TestClient, staff_token_headers: Headers
) -> None:
    res = _resident(client, staff_token_headers, birth_place=None, civil_status=None)
    draft = _clearance(client, staff_token_headers, res["id"])
    r = client.post(f"{ISS}/{draft['id']}/issue", headers=staff_token_headers)
    assert r.status_code == 422
    detail = r.json()["detail"]
    assert detail["code"] == "missing_resident_fields"
    assert set(detail["fields"]) == {"birth_place", "civil_status", "street_id"}
    # Fill the record and the same draft can be issued.
    street = client.post(
        f"{API}/lookups/streets",
        headers=_admin(client),
        json={"name": f"Fix St {random_lower_string()[:6]}"},
    ).json()
    client.patch(
        f"{API}/residents/{res['id']}",
        headers=staff_token_headers,
        json={
            "birth_place": "Calamba",
            "civil_status": "Single",
            "street_id": street["id"],
        },
    )
    assert (
        client.post(
            f"{ISS}/{draft['id']}/issue", headers=staff_token_headers
        ).status_code
        == 200
    )


def _admin(client: TestClient) -> Headers:
    from tests.utils.utils import get_superuser_token_headers

    return get_superuser_token_headers(client)


def test_issued_document_cannot_be_edited_issued_again_or_discarded(
    client: TestClient, staff_token_headers: Headers, street_id: int
) -> None:
    res = _resident(client, staff_token_headers, street_id)
    issued = _issue(
        client,
        staff_token_headers,
        _clearance(client, staff_token_headers, res["id"])["id"],
    )
    url = f"{ISS}/{issued['id']}"
    assert (
        client.patch(
            url, headers=staff_token_headers, json={"remarks": "x"}
        ).status_code
        == 409
    )
    assert client.post(f"{url}/issue", headers=staff_token_headers).status_code == 409
    assert client.delete(url, headers=staff_token_headers).status_code == 409


def test_same_receipt_number_cannot_be_issued_twice(
    client: TestClient, staff_token_headers: Headers, street_id: int
) -> None:
    res = _resident(client, staff_token_headers, street_id)
    receipt = _receipt()
    _issue(
        client,
        staff_token_headers,
        _clearance(client, staff_token_headers, res["id"], payment=receipt)["id"],
    )
    second = _clearance(client, staff_token_headers, res["id"], payment=receipt)
    r = client.post(f"{ISS}/{second['id']}/issue", headers=staff_token_headers)
    assert r.status_code == 409


def test_free_documents_share_the_foc_receipt(
    client: TestClient, staff_token_headers: Headers, street_id: int
) -> None:
    res = _resident(client, staff_token_headers, street_id)
    for _ in range(2):
        draft = _clearance(
            client, staff_token_headers, res["id"], payment={"is_free": True}
        )
        assert (
            _issue(client, staff_token_headers, draft["id"], confirm_duplicate=True)[
                "payment"
            ]["official_receipt_no"]
            == "FOC"
        )


def test_to_follow_documents_share_the_to_follow_receipt(
    client: TestClient, staff_token_headers: Headers, street_id: int
) -> None:
    res = _resident(client, staff_token_headers, street_id)
    for typed in ("To follow", "to FOLLOW"):
        draft = _clearance(
            client,
            staff_token_headers,
            res["id"],
            payment={"official_receipt_no": typed},
        )
        payment = _issue(
            client, staff_token_headers, draft["id"], confirm_duplicate=True
        )["payment"]
        assert payment["official_receipt_no"] == "To follow"
        assert payment["is_free"] is False


def test_new_purpose_is_remembered_only_when_issued(
    client: TestClient, staff_token_headers: Headers, street_id: int, db: Session
) -> None:
    res = _resident(client, staff_token_headers, street_id)
    name = f"ZZ test {random_lower_string()[:8]}"
    draft = _clearance(client, staff_token_headers, res["id"])
    db.rollback()
    assert (
        db.exec(select(IssuancePurpose).where(IssuancePurpose.name == name)).first()
        is None
    )
    issued = _issue(
        client, staff_token_headers, draft["id"], purpose_name=f"  {name.upper()}  "
    )
    db.rollback()
    row = db.exec(
        select(IssuancePurpose).where(IssuancePurpose.name == name.upper())
    ).first()
    assert row is not None and issued["purpose_id"] == row.id
    # The same words in another case reuse the row instead of adding one.
    again = _issue(
        client,
        staff_token_headers,
        _clearance(client, staff_token_headers, res["id"])["id"],
        purpose_name=name.upper().lower(),
        confirm_duplicate=True,
    )
    assert again["purpose_id"] == row.id
    db.execute(delete(Issuance).where(col(Issuance.purpose_id) == row.id))
    db.execute(delete(IssuancePurpose).where(col(IssuancePurpose.id) == row.id))
    db.commit()


def test_used_issuance_purpose_cannot_be_deleted(
    client: TestClient,
    staff_token_headers: Headers,
    superuser_token_headers: Headers,
    street_id: int,
    db: Session,
) -> None:
    resident = _resident(client, staff_token_headers, street_id)
    name = f"ZZ test purpose {random_lower_string()[:8]}"
    draft = _clearance(client, staff_token_headers, resident["id"])
    issued = _issue(client, staff_token_headers, draft["id"], purpose_name=name)
    purpose_id = issued["purpose_id"]
    renamed = client.patch(
        f"{API}/lookups/issuance-purposes/{purpose_id}",
        headers=superuser_token_headers,
        json={"name": f"{name} renamed"},
    )
    assert renamed.status_code == 200, renamed.text
    response = client.delete(
        f"{API}/lookups/issuance-purposes/{purpose_id}",
        headers=superuser_token_headers,
    )
    assert response.status_code == 409, response.text
    db.rollback()
    assert db.get(IssuancePurpose, purpose_id) is not None
    db.execute(delete(Issuance).where(col(Issuance.purpose_id) == purpose_id))
    db.execute(delete(IssuancePurpose).where(col(IssuancePurpose.id) == purpose_id))
    db.commit()


# --- Corrections and voiding --------------------------------------------------


def test_correction_flow(
    client: TestClient, staff_token_headers: Headers, street_id: int, db: Session
) -> None:
    res = _resident(client, staff_token_headers, street_id)
    original = _issue(
        client,
        staff_token_headers,
        _clearance(client, staff_token_headers, res["id"])["id"],
    )
    url = f"{ISS}/{original['id']}/correct"
    assert (
        client.post(url, headers=staff_token_headers, json={}).status_code == 422
    )  # reason needed
    r = client.post(
        url, headers=staff_token_headers, json={"reason": "Typo in the ID number"}
    )
    assert r.status_code == 201, r.text
    draft = r.json()
    assert draft["status"] == "draft"
    assert draft["corrects_issuance_id"] == original["id"]
    assert draft["correction_reason"] == "Typo in the ID number"
    assert (
        draft["identification"]["id_number"] == original["identification"]["id_number"]
    )
    # One correction at a time.
    again = client.post(url, headers=staff_token_headers, json={"reason": "Another"})
    assert again.status_code == 409
    assert again.json()["detail"]["draft_id"] == draft["id"]
    # The corrected draft keeps the same receipt and can be issued.
    client.patch(
        f"{ISS}/{draft['id']}",
        headers=staff_token_headers,
        json={
            "identification": {
                **_ident(client, staff_token_headers),
                "id_number": "FIXED-1",
            }
        },
    )
    fixed = _issue(client, staff_token_headers, draft["id"])
    assert fixed["identification"]["id_number"] == "FIXED-1"
    assert fixed["reference_no"] != original["reference_no"]
    # Issuing the correction voids the original, with an automatic reason.
    untouched = client.get(
        f"{ISS}/{original['id']}", headers=staff_token_headers
    ).json()
    assert untouched["status"] == "voided"
    assert fixed["reference_no"] in untouched["void_reason"]
    assert "Typo in the ID number" in untouched["void_reason"]
    assert (
        untouched["identification"]["id_number"]
        == original["identification"]["id_number"]
    )
    assert "issuance.correct" in _audit(db, original["id"])
    assert "issuance.void" in _audit(db, original["id"])
    assert fixed["status"] == "issued"


def test_only_an_issued_document_can_be_corrected(
    client: TestClient, staff_token_headers: Headers, street_id: int
) -> None:
    res = _resident(client, staff_token_headers, street_id)
    draft = _clearance(client, staff_token_headers, res["id"])
    r = client.post(
        f"{ISS}/{draft['id']}/correct",
        headers=staff_token_headers,
        json={"reason": "Not valid"},
    )
    assert r.status_code == 409


def test_void_needs_a_reason_and_staff_may_void(
    client: TestClient,
    staff_token_headers: Headers,
    superuser_token_headers: Headers,
    street_id: int,
    db: Session,
) -> None:
    res = _resident(client, staff_token_headers, street_id)
    receipt = _receipt()
    issued = _issue(
        client,
        staff_token_headers,
        _clearance(client, staff_token_headers, res["id"], payment=receipt)["id"],
    )
    url = f"{ISS}/{issued['id']}/void"
    assert client.post(url, headers=staff_token_headers, json={}).status_code == 422
    assert client.post(url, headers=superuser_token_headers, json={}).status_code == 422
    r = client.post(
        url, headers=staff_token_headers, json={"reason": "Issued by mistake"}
    )
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "voided"
    assert r.json()["void_reason"] == "Issued by mistake"
    assert (
        client.post(
            url, headers=superuser_token_headers, json={"reason": "Again"}
        ).status_code
        == 409
    )
    assert "issuance.void" in _audit(db, issued["id"])
    # A voided document cannot be edited, corrected or discarded, and frees its receipt number.
    assert (
        client.patch(
            f"{ISS}/{issued['id']}", headers=staff_token_headers, json={"remarks": "x"}
        ).status_code
        == 409
    )
    assert (
        client.delete(f"{ISS}/{issued['id']}", headers=staff_token_headers).status_code
        == 409
    )
    assert (
        client.post(
            f"{ISS}/{issued['id']}/correct",
            headers=staff_token_headers,
            json={"reason": "Not valid"},
        ).status_code
        == 409
    )
    reuse = _clearance(client, staff_token_headers, res["id"], payment=receipt)
    assert (
        client.post(
            f"{ISS}/{reuse['id']}/issue", headers=staff_token_headers
        ).status_code
        == 200
    )


def test_void_a_draft_is_refused(
    client: TestClient,
    staff_token_headers: Headers,
    superuser_token_headers: Headers,
    street_id: int,
) -> None:
    res = _resident(client, staff_token_headers, street_id)
    draft = _clearance(client, staff_token_headers, res["id"])
    r = client.post(
        f"{ISS}/{draft['id']}/void",
        headers=superuser_token_headers,
        json={"reason": "Nope"},
    )
    assert r.status_code == 409


# --- Other document types -----------------------------------------------------


def _franchise(association_id: int, **extra: object) -> dict:
    suffix = random_lower_string()[:6].upper()
    body: dict[str, object] = {
        "association_id": association_id,
        "make": "Honda",
        "body_type": "Sidecar",
        "motor_number": f"MTR{suffix}",
        "color": "Blue",
        "plate_number": f"PLT{suffix}",
    }
    body.update(extra)
    return body


def _franchise_draft(
    client: TestClient, headers: Headers, resident_id: str, franchise: dict
) -> dict:
    r = client.post(
        f"{ISS}/",
        headers=headers,
        json={
            "document_type_id": _doc(client, headers, "FRANCHISE_CLEARANCE"),
            "resident_id": resident_id,
            "identification": _ident(client, headers),
            "payment": _receipt(),
            "franchise": franchise,
        },
    )
    assert r.status_code == 201, r.text
    return r.json()


def test_franchise_stores_and_reuses_the_tricycle(
    client: TestClient,
    staff_token_headers: Headers,
    street_id: int,
    association_id: int,
    db: Session,
) -> None:
    res = _resident(client, staff_token_headers, street_id)
    data = _franchise(association_id)
    first = _issue(
        client,
        staff_token_headers,
        _franchise_draft(client, staff_token_headers, res["id"], data)["id"],
    )
    assert first["franchise"]["plate_number"] == data["plate_number"]
    # Same tricycle (even typed in lower case) is reused, not stored twice.
    again = _franchise_draft(
        client,
        staff_token_headers,
        res["id"],
        {**data, "plate_number": str(data["plate_number"]).lower(), "color": "BLUE"},
    )
    assert again["franchise"]["tricycle_id"] == first["franchise"]["tricycle_id"]
    db.rollback()
    assert (
        db.exec(select(Tricycle).where(Tricycle.plate_number == data["plate_number"]))
        .all()
        .__len__()
        == 1
    )


def test_partly_typed_franchise_boxes_stay_on_the_draft(
    client: TestClient,
    staff_token_headers: Headers,
    street_id: int,
    association_id: int,
) -> None:
    res = _resident(client, staff_token_headers, street_id)
    partial = {"make": "Honda", "plate_number": "AB 12"}
    r = client.post(
        f"{ISS}/",
        headers=staff_token_headers,
        json={
            "document_type_id": _doc(
                client, staff_token_headers, "FRANCHISE_CLEARANCE"
            ),
            "resident_id": res["id"],
            "identification": _ident(client, staff_token_headers),
            "payment": _receipt(),
            "franchise_draft": partial,
        },
    )
    assert r.status_code == 201, r.text
    url = f"{ISS}/{r.json()['id']}"
    saved = client.get(url, headers=staff_token_headers).json()
    assert saved["franchise"] is None
    assert saved["franchise_draft"]["plate_number"] == "AB 12"
    assert saved["franchise_draft"]["motor_number"] == ""
    # A partly typed vehicle is not enough to issue.
    refused = client.post(f"{url}/issue", headers=staff_token_headers, json={})
    assert refused.status_code >= 400, refused.text

    whole = _franchise(association_id)
    both = client.patch(
        url,
        headers=staff_token_headers,
        json={"franchise": whole, "franchise_draft": partial},
    )
    assert both.status_code == 422, both.text
    done = client.patch(url, headers=staff_token_headers, json={"franchise": whole})
    assert done.json()["franchise"]["plate_number"] == whole["plate_number"]
    assert done.json()["franchise_draft"] is None
    # One box emptied again: the others are kept.
    back = client.patch(
        url,
        headers=staff_token_headers,
        json={"franchise": None, "franchise_draft": {**partial, "color": "Red"}},
    )
    assert back.json()["franchise"] is None
    assert back.json()["franchise_draft"]["color"] == "Red"


def test_franchise_draft_boxes_only_apply_to_a_franchise(
    client: TestClient, staff_token_headers: Headers, street_id: int
) -> None:
    res = _resident(client, staff_token_headers, street_id)
    r = client.post(
        f"{ISS}/",
        headers=staff_token_headers,
        json={
            "document_type_id": _doc(client, staff_token_headers, "BARANGAY_CLEARANCE"),
            "resident_id": res["id"],
            "franchise_draft": {"make": "Honda"},
        },
    )
    assert r.status_code == 422, r.text


def test_franchise_with_different_details_for_a_known_tricycle_is_refused(
    client: TestClient,
    staff_token_headers: Headers,
    street_id: int,
    association_id: int,
) -> None:
    res = _resident(client, staff_token_headers, street_id)
    data = _franchise(association_id)
    issued = _issue(
        client,
        staff_token_headers,
        _franchise_draft(client, staff_token_headers, res["id"], data)["id"],
    )
    assert issued["franchise"]["color"] == "Blue"
    r = client.post(
        f"{ISS}/",
        headers=staff_token_headers,
        json={
            "document_type_id": _doc(
                client, staff_token_headers, "FRANCHISE_CLEARANCE"
            ),
            "resident_id": res["id"],
            "franchise": {**data, "color": "Red"},
        },
    )
    assert r.status_code == 409
    assert r.json()["detail"]["code"] == "tricycle_mismatch"


@pytest.mark.parametrize("field", ["color", "plate_number"])
def test_correcting_an_issued_franchise_keeps_the_original_as_printed(
    client: TestClient,
    staff_token_headers: Headers,
    street_id: int,
    association_id: int,
    field: str,
) -> None:
    res = _resident(client, staff_token_headers, street_id)
    data = _franchise(association_id)
    first = _issue(
        client,
        staff_token_headers,
        _franchise_draft(client, staff_token_headers, res["id"], data)["id"],
    )
    new_value = f"FIX{random_lower_string()[:6].upper()}"
    draft = client.post(
        f"{ISS}/{first['id']}/correct",
        headers=staff_token_headers,
        json={"reason": "Typing mistake"},
    ).json()
    changed = client.patch(
        f"{ISS}/{draft['id']}",
        headers=staff_token_headers,
        json={"franchise": {**data, field: new_value}, "payment": _receipt()},
    )
    assert changed.status_code == 200, changed.text
    assert changed.json()["franchise"][field] == new_value

    def shown(issuance_id: str) -> str:
        r = client.get(f"{ISS}/{issuance_id}", headers=staff_token_headers)
        return r.json()["franchise"][field]

    # Saving the draft changes nothing on the issued document.
    assert shown(first["id"]) == data[field]
    corrected = _issue(client, staff_token_headers, draft["id"])
    assert corrected["franchise"][field] == new_value
    assert corrected["franchise"]["tricycle_id"] == first["franchise"]["tricycle_id"]
    assert shown(first["id"]) == data[field]
    # The corrected details are now the tricycle's own, so a renewal accepts them.
    _franchise_draft(client, staff_token_headers, res["id"], {**data, field: new_value})


def test_plate_and_motor_of_different_tricycles_conflict(
    client: TestClient,
    staff_token_headers: Headers,
    street_id: int,
    association_id: int,
) -> None:
    res = _resident(client, staff_token_headers, street_id)
    one, two = _franchise(association_id), _franchise(association_id)
    _franchise_draft(client, staff_token_headers, res["id"], one)
    _franchise_draft(client, staff_token_headers, res["id"], two)
    r = client.post(
        f"{ISS}/",
        headers=staff_token_headers,
        json={
            "document_type_id": _doc(
                client, staff_token_headers, "FRANCHISE_CLEARANCE"
            ),
            "resident_id": res["id"],
            "franchise": {**one, "motor_number": two["motor_number"]},
        },
    )
    assert r.status_code == 409
    assert r.json()["detail"]["code"] == "tricycle_conflict"


def test_draft_franchise_typo_can_be_fixed_before_issue(
    client: TestClient,
    staff_token_headers: Headers,
    street_id: int,
    association_id: int,
) -> None:
    res = _resident(client, staff_token_headers, street_id)
    data = _franchise(association_id)
    draft = _franchise_draft(client, staff_token_headers, res["id"], data)
    r = client.patch(
        f"{ISS}/{draft['id']}",
        headers=staff_token_headers,
        json={"franchise": {**data, "color": "Green"}},
    )
    assert r.status_code == 200, r.text
    assert r.json()["franchise"]["color"] == "Green"
    assert r.json()["franchise"]["tricycle_id"] == draft["franchise"]["tricycle_id"]


def test_franchise_needs_a_known_association(
    client: TestClient, staff_token_headers: Headers, street_id: int
) -> None:
    res = _resident(client, staff_token_headers, street_id)
    r = client.post(
        f"{ISS}/",
        headers=staff_token_headers,
        json={
            "document_type_id": _doc(
                client, staff_token_headers, "FRANCHISE_CLEARANCE"
            ),
            "resident_id": res["id"],
            "franchise": _franchise(999999),
        },
    )
    assert r.status_code == 422


def test_utility_clearance(
    client: TestClient, staff_token_headers: Headers, street_id: int
) -> None:
    res = _resident(client, staff_token_headers, street_id)
    doc = _doc(client, staff_token_headers, "UTILITY_CLEARANCE")
    base = {
        "document_type_id": doc,
        "resident_id": res["id"],
        "identification": _ident(client, staff_token_headers),
        "payment": _receipt(),
    }
    utility = {
        "has_electric": True,
        "connection_type": "new",
        "classification": "residential",
        "location": "Purok 3",
    }
    for bad in (
        {**utility, "has_electric": False},  # no service chosen
        {**utility, "connection_type": "transfer"},
        {**utility, "classification": "industrial"},
        {**utility, "location": "  "},
    ):
        r = client.post(
            f"{ISS}/", headers=staff_token_headers, json={**base, "utility": bad}
        )
        assert r.status_code == 422, bad
    draft = client.post(
        f"{ISS}/", headers=staff_token_headers, json={**base, "utility": utility}
    ).json()
    issued = _issue(client, staff_token_headers, draft["id"])
    assert issued["utility"]["has_electric"] is True
    assert issued["utility"]["has_water"] is False
    assert issued["expires_on"] is None  # only Barangay Clearance has a validity rule


def test_indigency(
    client: TestClient, staff_token_headers: Headers, street_id: int
) -> None:
    res = _resident(client, staff_token_headers, street_id)
    doc = _doc(client, staff_token_headers, "INDIGENCY")
    sector_rows = client.get(
        f"{API}/lookups/sectors", headers=staff_token_headers
    ).json()
    s1, s2, s3 = (s["id"] for s in sector_rows[:3])
    base = {"document_type_id": doc, "resident_id": res["id"]}
    office = {
        "addressed_to_office": "Municipal Social Welfare Office",
        "requested_by": "  ",
    }

    for bad in ([{"sector_id": s1}, {"sector_id": s1}], [{"sector_id": 999999}]):
        r = client.post(
            f"{ISS}/", headers=staff_token_headers, json={**base, "sectors": bad}
        )
        assert r.status_code == 422
    too_many = [{"sector_id": s} for s in (s1, s2, s3)]
    assert (
        client.post(
            f"{ISS}/", headers=staff_token_headers, json={**base, "sectors": too_many}
        ).status_code
        == 422
    )

    draft = client.post(
        f"{ISS}/", headers=staff_token_headers, json={**base, "indigency": office}
    ).json()
    assert draft["indigency"]["requested_by"] is None
    assert draft["remarks"] is None  # the default remark is for clearances only
    r = client.post(f"{ISS}/{draft['id']}/issue", headers=staff_token_headers)
    assert r.status_code == 422
    assert r.json()["detail"]["sections"] == ["sectors"]
    client.patch(
        f"{ISS}/{draft['id']}",
        headers=staff_token_headers,
        json={
            "sectors": [{"sector_id": s1}, {"sector_id": s2, "sector_id_number": "S-1"}]
        },
    )
    issued = _issue(client, staff_token_headers, draft["id"])
    assert [s["sector_id"] for s in issued["sectors"]] == sorted([s1, s2])
    assert issued["expires_on"] is None  # no approved validity rule for indigency


# --- Listing ------------------------------------------------------------------


def test_list_filters(
    client: TestClient, staff_token_headers: Headers, street_id: int
) -> None:
    res = _resident(client, staff_token_headers, street_id)
    draft = _clearance(client, staff_token_headers, res["id"])
    issued = _issue(
        client,
        staff_token_headers,
        _clearance(client, staff_token_headers, res["id"])["id"],
    )

    def ids(**params: object) -> set[str]:
        r = client.get(f"{ISS}/", headers=staff_token_headers, params=params)
        assert r.status_code == 200, r.text
        assert r.json()["count"] >= len(r.json()["data"])
        return {row["id"] for row in r.json()["data"]}

    assert ids(resident_id=res["id"]) == {draft["id"], issued["id"]}
    assert ids(resident_id=res["id"], status="draft") == {draft["id"]}
    assert ids(resident_id=res["id"], status="issued") == {issued["id"]}
    assert ids(q=issued["reference_no"]) == {issued["id"]}
    assert ids(q=res["first_name"], status="issued") == {issued["id"]}
    assert (
        ids(
            resident_id=res["id"],
            document_type_id=_doc(client, staff_token_headers, "INDIGENCY"),
        )
        == set()
    )
    row = client.get(
        f"{ISS}/", headers=staff_token_headers, params={"q": issued["reference_no"]}
    ).json()["data"][0]
    assert row["document_type_code"] == "BARANGAY_CLEARANCE"
    assert "identification" not in row  # lists carry no detail sections


def test_get_unknown_issuance_is_404(
    client: TestClient, staff_token_headers: Headers
) -> None:
    assert (
        client.get(f"{ISS}/{uuid.uuid4()}", headers=staff_token_headers).status_code
        == 404
    )


# --- Accounts that issued documents -------------------------------------------


def test_account_that_issued_documents_cannot_be_deleted(
    client: TestClient,
    staff_token_headers: Headers,
    superuser_token_headers: Headers,
    street_id: int,
) -> None:
    res = _resident(client, staff_token_headers, street_id)
    _issue(
        client,
        staff_token_headers,
        _clearance(client, staff_token_headers, res["id"])["id"],
    )
    me = client.get(f"{API}/users/me", headers=staff_token_headers).json()
    r = client.delete(f"{API}/users/{me['id']}", headers=superuser_token_headers)
    assert r.status_code == 409
    assert "Deactivate" in r.json()["detail"]
    assert (
        client.delete(f"{API}/users/me", headers=staff_token_headers).status_code == 409
    )
    # Deactivating is the supported way out.
    r = client.patch(
        f"{API}/users/{me['id']}",
        headers=superuser_token_headers,
        json={"is_active": False},
    )
    assert r.status_code == 200, r.text
    assert client.get(f"{ISS}/", headers=staff_token_headers).status_code in (
        400,
        401,
        403,
    )


def test_account_with_only_drafts_can_still_be_deleted(
    client: TestClient,
    staff_token_headers: Headers,
    superuser_token_headers: Headers,
    street_id: int,
) -> None:
    res = _resident(client, staff_token_headers, street_id)
    _clearance(client, staff_token_headers, res["id"])
    me = client.get(f"{API}/users/me", headers=staff_token_headers).json()
    r = client.delete(f"{API}/users/{me['id']}", headers=superuser_token_headers)
    assert r.status_code == 200, r.text


# --- Units --------------------------------------------------------------------


@pytest.mark.parametrize(
    ("start", "months", "expected"),
    [
        (date(2026, 11, 6), 2, date(2027, 1, 6)),
        (date(2026, 12, 31), 2, date(2027, 2, 28)),
        (date(2027, 12, 31), 2, date(2028, 2, 29)),
        (date(2026, 1, 31), 1, date(2026, 2, 28)),
        (date(2026, 3, 15), 12, date(2027, 3, 15)),
    ],
)
def test_add_months(start: date, months: int, expected: date) -> None:
    assert add_months(start, months) == expected


def test_history_can_be_filtered_by_issue_date(
    client: TestClient, staff_token_headers: Headers, street_id: int
) -> None:
    res = _resident(client, staff_token_headers, street_id)
    today = today_manila()
    old_day = today - timedelta(days=40)
    old = _clearance(
        client, staff_token_headers, res["id"], issue_date=old_day.isoformat()
    )
    new = _clearance(client, staff_token_headers, res["id"])

    def ids(**params: str) -> set[str]:
        r = client.get(
            f"{ISS}/",
            headers=staff_token_headers,
            params={"resident_id": res["id"], **params},
        )
        assert r.status_code == 200, r.text
        return {row["id"] for row in r.json()["data"]}

    assert ids() == {old["id"], new["id"]}
    assert ids(date_from=today.isoformat()) == {new["id"]}
    assert ids(date_to=(today - timedelta(days=1)).isoformat()) == {old["id"]}
    # Both ends are inclusive.
    assert ids(date_from=old_day.isoformat(), date_to=old_day.isoformat()) == {
        old["id"]
    }
    assert ids(date_from=old_day.isoformat(), date_to=today.isoformat()) == {
        old["id"],
        new["id"],
    }
    far = (today - timedelta(days=400)).isoformat()
    assert ids(date_to=far) == set()


def test_history_date_range_must_be_in_order(
    client: TestClient, staff_token_headers: Headers
) -> None:
    r = client.get(
        f"{ISS}/",
        headers=staff_token_headers,
        params={"date_from": "2026-11-07", "date_to": "2026-11-01"},
    )
    assert r.status_code == 422
    r = client.get(
        f"{ISS}/", headers=staff_token_headers, params={"date_from": "not-a-date"}
    )
    assert r.status_code == 422


def test_id_type_in_use_cannot_be_deleted_but_can_be_renamed(
    client: TestClient,
    db: Session,
    staff_token_headers: Headers,
    superuser_token_headers: Headers,
    street_id: int,
) -> None:
    """An ID type shown on an issuance stays; renaming it is the way to change it."""
    admin = superuser_token_headers
    r = client.post(
        f"{API}/lookups/id-types",
        headers=admin,
        json={"name": f"ZZ test {random_lower_string()[:8]}"},
    )
    assert r.status_code == 201, r.text
    id_type = r.json()
    resident = _resident(client, staff_token_headers, street_id)
    _clearance(
        client,
        staff_token_headers,
        resident["id"],
        identification={"id_type_id": id_type["id"], "id_number": "X-1"},
    )
    r = client.delete(f"{API}/lookups/id-types/{id_type['id']}", headers=admin)
    assert r.status_code == 409
    assert "in use" in r.json()["detail"]
    assert db.get(IdType, id_type["id"]) is not None
    r = client.patch(
        f"{API}/lookups/id-types/{id_type['id']}",
        headers=admin,
        json={"name": f"ZZ test {random_lower_string()[:8]}"},
    )
    assert r.status_code == 200


def test_sector_in_use_cannot_be_deleted_but_can_be_renamed(
    client: TestClient,
    db: Session,
    staff_token_headers: Headers,
    superuser_token_headers: Headers,
    street_id: int,
) -> None:
    """A sector held by a resident stays; renaming it is the way to change it."""
    admin = superuser_token_headers
    r = client.post(
        f"{API}/lookups/sectors",
        headers=admin,
        json={"name": f"ZZ test {random_lower_string()[:8]}"},
    )
    assert r.status_code == 201, r.text
    sector = r.json()
    _resident(client, staff_token_headers, street_id, sector_ids=[sector["id"]])
    r = client.delete(f"{API}/lookups/sectors/{sector['id']}", headers=admin)
    assert r.status_code == 409
    assert "in use" in r.json()["detail"]
    assert db.get(Sector, sector["id"]) is not None
    r = client.patch(
        f"{API}/lookups/sectors/{sector['id']}",
        headers=admin,
        json={"name": f"ZZ test {random_lower_string()[:8]}"},
    )
    assert r.status_code == 200


def test_history_sorts_the_whole_result_not_one_page(
    client: TestClient,
    staff_token_headers: Headers,
    superuser_token_headers: Headers,
    street_id: int,
    db: Session,
) -> None:
    tag = random_lower_string()[:8]
    today = today_manila()
    last = f"Srt{tag}"
    # Purposes that sort in an order unlike the one the records are made in.
    purposes = {
        name: IssuancePurpose(name=f"ZZ test {name}{tag}") for name in ("b", "c")
    }
    for purpose in purposes.values():
        db.add(purpose)
    db.commit()

    def make(first: str, days_ago: int, purpose: str | None) -> dict:
        res = _resident(
            client, staff_token_headers, street_id, first_name=first, last_name=last
        )
        extra: dict[str, object] = {
            "issue_date": (today - timedelta(days=days_ago)).isoformat()
        }
        if purpose:
            extra["purpose_id"] = purposes[purpose].id
        return _clearance(client, staff_token_headers, res["id"], **extra)

    # Made in this order, so newest first is C, B, A; the default puts the Pending
    # (draft) one, B, on top (402).
    alpha = _issue(client, staff_token_headers, make("Alpha", 2, "b")["id"])
    bravo = make("Bravo", 1, None)  # stays a draft, no purpose
    charlie = _issue(client, staff_token_headers, make("Charlie", 5, "c")["id"])
    r = client.post(
        f"{ISS}/{charlie['id']}/void",
        headers=superuser_token_headers,
        json={"reason": "Sort test"},
    )
    assert r.status_code == 200, r.text

    def order(**params: object) -> list[str]:
        r = client.get(
            f"{ISS}/",
            headers=staff_token_headers,
            # Voiding archived "charlie" (398), so ask for both views.
            params={"q": tag, "limit": 10, "archived": "include", **params},
        )
        assert r.status_code == 200, r.text
        return [x["id"] for x in r.json()["data"]]

    a, b, c = alpha["id"], bravo["id"], charlie["id"]
    assert order() == [b, c, a]
    assert order(sort_by="resident") == [a, b, c]
    assert order(sort_by="resident", sort_dir="desc") == [c, b, a]
    # A draft has no date issued, and an empty value goes last either way.
    assert order(sort_by="issue_date") == [c, a, b]
    assert order(sort_by="issue_date", sort_dir="desc") == [a, c, b]
    assert order(sort_by="purpose") == [a, c, b]
    assert order(sort_by="purpose", sort_dir="desc") == [c, a, b]
    # Issued, Pending (a draft), Voided.
    assert order(sort_by="status") == [a, b, c]
    assert order(sort_by="status", sort_dir="desc") == [c, b, a]
    # One document type here, so a tie keeps the default order.
    assert order(sort_by="document") == [c, b, a]
    assert sorted(order(sort_by="expires_on")) == sorted([a, b, c])

    # Pages follow the whole sorted list, not the page that was fetched.
    paged = []
    for skip in range(3):
        ids = order(sort_by="resident", sort_dir="desc", limit=1, skip=skip)
        assert len(ids) == 1
        paged.append(ids[0])
    assert paged == [c, b, a]

    # Only the listed columns can be sorted.
    r = client.get(
        f"{ISS}/", headers=staff_token_headers, params={"sort_by": "reference_no"}
    )
    assert r.status_code == 422


@pytest.mark.parametrize(
    ("typed", "paid_on"), [(None, "2026-12-03"), ("2026-12-02", "2026-12-02")]
)
def test_payment_date_after_the_receipt_cut_off(
    client: TestClient,
    staff_token_headers: Headers,
    street_id: int,
    monkeypatch: pytest.MonkeyPatch,
    typed: str | None,
    paid_on: str,
) -> None:
    moment = datetime(2026, 12, 2, 13, 50, tzinfo=dates.MANILA_TZ)  # Wednesday
    monkeypatch.setattr(dates, "now_manila", lambda: moment)
    res = _resident(client, staff_token_headers, street_id)
    payment = _receipt() | ({"date_of_payment": typed} if typed else {})
    draft = _clearance(client, staff_token_headers, res["id"], payment=payment)
    # Left empty, it is the next day; a typed date stays, also when issued.
    issued = _issue(client, staff_token_headers, draft["id"])
    assert issued["payment"]["date_of_payment"] == paid_on
    assert issued["issue_date"] == "2026-12-02"


# ---- receipt number already used: who has it, and finding it (patch 477)


def _paid_clearance(
    client: TestClient, headers: Headers, street_id: int
) -> tuple[dict[str, Any], dict[str, Any]]:
    resident = _resident(client, headers, street_id)
    payment = _receipt()
    draft = _clearance(client, headers, resident["id"], payment=payment)
    return _issue(client, headers, draft["id"]), payment


def _second_attempt(
    client: TestClient, headers: Headers, street_id: int, payment: dict[str, Any]
) -> dict[str, Any]:
    resident = _resident(client, headers, street_id)
    draft = _clearance(client, headers, resident["id"], payment=payment)
    response = client.post(f"{ISS}/{draft['id']}/issue", headers=headers)
    assert response.status_code == 409
    return response.json()["detail"]


def _found(client: TestClient, headers: Headers, q: str, **params: str) -> list[str]:
    response = client.get(f"{ISS}/", headers=headers, params={"q": q, **params})
    assert response.status_code == 200
    return [item["id"] for item in response.json()["data"]]


def test_receipt_in_use_names_the_document_holding_it(
    client: TestClient, staff_token_headers: Headers, street_id: int
) -> None:
    holder, payment = _paid_clearance(client, staff_token_headers, street_id)
    detail = _second_attempt(client, staff_token_headers, street_id, payment)
    assert detail == {
        "code": "receipt_in_use",
        "message": "This official receipt number is already used by another document",
        "reference_no": holder["reference_no"],
        "document_type": "BARANGAY_CLEARANCE",
        "issue_date": holder["issue_date"],
        "archived": False,
    }


def test_receipt_in_use_says_when_the_holder_is_archived(
    client: TestClient,
    staff_token_headers: Headers,
    superuser_token_headers: Headers,
    street_id: int,
) -> None:
    holder, payment = _paid_clearance(client, staff_token_headers, street_id)
    archived = client.post(
        f"{ISS}/{holder['id']}/archive",
        headers=superuser_token_headers,
        json={"reason": "Test archive"},
    )
    assert archived.status_code == 200
    detail = _second_attempt(client, staff_token_headers, street_id, payment)
    assert detail["archived"] is True
    assert detail["reference_no"] == holder["reference_no"]


def test_a_shared_receipt_needs_the_clerks_confirmation(
    client: TestClient, db: Session, staff_token_headers: Headers, street_id: int
) -> None:
    """One receipt may pay for several documents, but only when the clerk says so."""
    holder, payment = _paid_clearance(client, staff_token_headers, street_id)
    resident = _resident(client, staff_token_headers, street_id)
    draft = _clearance(client, staff_token_headers, resident["id"], payment=payment)
    url = f"{ISS}/{draft['id']}/issue"
    # The duplicate-day confirmation does not stand in for the receipt one.
    refused = client.post(
        url, headers=staff_token_headers, json={"confirm_duplicate": True}
    )
    assert refused.status_code == 409
    assert refused.json()["detail"]["code"] == "receipt_in_use"
    allowed = client.post(
        url, headers=staff_token_headers, json={"confirm_shared_receipt": True}
    )
    assert allowed.status_code == 200
    assert allowed.json()["status"] == "issued"
    db.rollback()
    event = db.exec(
        select(AuditLog).where(
            col(AuditLog.record_id) == draft["id"],
            col(AuditLog.action) == "issuance.issue",
        )
    ).one()
    assert event.details["shared_receipt_with"] == holder["reference_no"]
    # Both documents now carry the number, and a search finds both.
    found = _found(client, staff_token_headers, payment["official_receipt_no"])
    assert {holder["id"], draft["id"]} <= set(found)


def _utility_draft(
    client: TestClient, headers: Headers, resident_id: str, payment: dict[str, Any]
) -> dict[str, Any]:
    """A second paid document for the same person, on the same receipt."""
    r = client.post(
        f"{ISS}/",
        headers=headers,
        json={
            "document_type_id": _doc(client, headers, "UTILITY_CLEARANCE"),
            "resident_id": resident_id,
            "identification": _ident(client, headers),
            "payment": payment,
            "utility": {
                "has_electric": True,
                "connection_type": "new",
                "classification": "residential",
                "location": "Purok 3",
            },
        },
    )
    assert r.status_code == 201, r.text
    return r.json()


def _same_person_pair(
    client: TestClient, headers: Headers, street_id: int
) -> tuple[dict[str, Any], dict[str, Any], dict[str, Any]]:
    """An issued clearance and a utility draft for the same person and receipt."""
    resident = _resident(client, headers, street_id)
    payment = _receipt()
    first = _issue(
        client,
        headers,
        _clearance(client, headers, resident["id"], payment=payment)["id"],
    )
    return first, _utility_draft(client, headers, resident["id"], payment), payment


def test_the_same_person_may_reuse_a_receipt_within_three_hours(
    client: TestClient, db: Session, staff_token_headers: Headers, street_id: int
) -> None:
    first, second, _ = _same_person_pair(client, staff_token_headers, street_id)
    # No warning and no confirmation needed.
    issued = _issue(client, staff_token_headers, second["id"])
    assert issued["status"] == "issued"
    # The Activity Log still says which document it shares the receipt with.
    db.rollback()
    event = db.exec(
        select(AuditLog).where(
            col(AuditLog.record_id) == second["id"],
            col(AuditLog.action) == "issuance.issue",
        )
    ).one()
    assert event.details["shared_receipt_with"] == first["reference_no"]


def test_the_same_person_is_warned_again_after_three_hours(
    client: TestClient, db: Session, staff_token_headers: Headers, street_id: int
) -> None:
    first, second, _ = _same_person_pair(client, staff_token_headers, street_id)
    row = db.get(Issuance, uuid.UUID(first["id"]))
    assert row is not None
    row.issued_at = datetime.now(dates.MANILA_TZ) - timedelta(hours=3, minutes=1)
    db.add(row)
    db.commit()
    r = client.post(f"{ISS}/{second['id']}/issue", headers=staff_token_headers)
    assert r.status_code == 409
    assert r.json()["detail"]["code"] == "receipt_in_use"
    assert r.json()["detail"]["reference_no"] == first["reference_no"]
    # The clerk can still confirm it.
    assert (
        _issue(client, staff_token_headers, second["id"], confirm_shared_receipt=True)[
            "status"
        ]
        == "issued"
    )


def test_a_receipt_also_held_by_someone_else_still_warns(
    client: TestClient, staff_token_headers: Headers, street_id: int
) -> None:
    """Three hours only cover the person's own documents, never another's."""
    first, second, payment = _same_person_pair(client, staff_token_headers, street_id)
    stranger = _resident(client, staff_token_headers, street_id)
    other_draft = _clearance(
        client, staff_token_headers, stranger["id"], payment=payment
    )
    # The stranger's own document needs the clerk's confirmation, as before.
    other = _issue(
        client, staff_token_headers, other_draft["id"], confirm_shared_receipt=True
    )
    r = client.post(f"{ISS}/{second['id']}/issue", headers=staff_token_headers)
    assert r.status_code == 409
    assert r.json()["detail"]["reference_no"] == other["reference_no"]


def test_history_search_finds_a_document_by_receipt_number(
    client: TestClient, staff_token_headers: Headers, street_id: int
) -> None:
    holder, payment = _paid_clearance(client, staff_token_headers, street_id)
    other, _ = _paid_clearance(client, staff_token_headers, street_id)
    number = payment["official_receipt_no"]
    for typed in (number, number.lower()):
        found = _found(client, staff_token_headers, typed)
        assert holder["id"] in found
        assert other["id"] not in found


def test_history_search_ignores_the_placeholder_receipts(
    client: TestClient, staff_token_headers: Headers, street_id: int
) -> None:
    resident = _resident(client, staff_token_headers, street_id)
    made = []
    for payment in ({"is_free": True}, {"official_receipt_no": "To follow"}):
        draft = _clearance(client, staff_token_headers, resident["id"], payment=payment)
        made.append(draft["id"])
    for typed in ("FOC", "follow"):
        found = _found(client, staff_token_headers, typed, resident_id=resident["id"])
        assert not set(made) & set(found)
