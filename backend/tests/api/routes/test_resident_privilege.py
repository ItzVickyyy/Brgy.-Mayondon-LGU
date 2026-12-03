# ruff: noqa: F811  (fixtures imported from test_issuances are used as parameters)
"""The Developers Privilege: free documents for approved residents (patch 390).

Only invented people are used here, never real residents.
"""

import uuid

from fastapi.testclient import TestClient
from sqlmodel import Session, col, select

from app.core.config import settings
from app.models_foundation import AuditLog
from app.models_issuance import IssuancePayment
from app.models_residents import ResidentPrivilege
from tests.api.routes.test_issuances import (  # noqa: F401  (fixtures are reused)
    _clearance,
    _doc,
    _ident,
    _issue,
    _receipt,
    _resident,
    _tidy_up,
    street_id,
)

API = settings.API_V1_STR
ISS = f"{API}/issuances"
Headers = dict[str, str]
NOTE = "Approved by the Punong Barangay (invented test note)"


def _grant(
    client: TestClient, headers: Headers, resident_id: str, note: str = NOTE
) -> dict:
    r = client.post(
        f"{API}/residents/{resident_id}/privilege", headers=headers, json={"note": note}
    )
    assert r.status_code == 200, r.text
    return r.json()


def _revoke(
    client: TestClient, headers: Headers, resident_id: str, reason: str = "No longer"
) -> dict:
    r = client.post(
        f"{API}/residents/{resident_id}/privilege/revoke",
        headers=headers,
        json={"reason": reason},
    )
    assert r.status_code == 200, r.text
    return r.json()


def _payment(db: Session, issuance_id: str) -> IssuancePayment:
    db.rollback()
    row = db.get(IssuancePayment, uuid.UUID(issuance_id))
    assert row is not None
    db.refresh(row)
    return row


def _log(db: Session, resident_id: str, action: str) -> list[AuditLog]:
    db.rollback()
    return list(
        db.exec(
            select(AuditLog).where(
                col(AuditLog.record_id) == resident_id, col(AuditLog.action) == action
            )
        ).all()
    )


# --- Who may grant -----------------------------------------------------------


def test_staff_cannot_grant_revoke_or_read_history(
    client: TestClient, staff_token_headers: Headers, street_id: int
) -> None:
    res = _resident(client, staff_token_headers, street_id)
    url = f"{API}/residents/{res['id']}/privilege"
    assert client.get(url, headers=staff_token_headers).status_code == 403
    r = client.post(url, headers=staff_token_headers, json={"note": NOTE})
    assert r.status_code == 403
    r = client.post(
        f"{url}/revoke", headers=staff_token_headers, json={"reason": "No longer"}
    )
    assert r.status_code == 403
    assert client.post(url, json={"note": NOTE}).status_code == 401


def test_grant_needs_a_note_and_an_active_resident(
    client: TestClient,
    superuser_token_headers: Headers,
    staff_token_headers: Headers,
    street_id: int,
) -> None:
    res = _resident(client, staff_token_headers, street_id)
    url = f"{API}/residents/{res['id']}/privilege"
    assert (
        client.post(url, headers=superuser_token_headers, json={"note": ""}).status_code
        == 422
    )
    assert client.post(url, headers=superuser_token_headers, json={}).status_code == 422
    # An archived resident cannot receive it.
    r = client.post(
        f"{API}/residents/{res['id']}/archive",
        headers=superuser_token_headers,
        json={"reason": "Moved away"},
    )
    assert r.status_code == 200, r.text
    r = client.post(url, headers=superuser_token_headers, json={"note": NOTE})
    assert r.status_code == 409


# --- Grant, flag, revoke, history -------------------------------------------


def test_grant_shows_on_the_resident_and_is_audited_and_revocable(
    client: TestClient,
    superuser_token_headers: Headers,
    staff_token_headers: Headers,
    street_id: int,
    db: Session,
) -> None:
    res = _resident(client, staff_token_headers, street_id)
    assert res["developers_privilege"] is False
    granted = _grant(client, superuser_token_headers, res["id"])
    assert granted["developers_privilege"] is True
    # Staff see the flag but never the note.
    got = client.get(f"{API}/residents/{res['id']}", headers=staff_token_headers)
    assert got.json()["developers_privilege"] is True
    assert NOTE not in got.text
    listing = client.get(
        f"{API}/residents/", headers=staff_token_headers, params={"q": res["last_name"]}
    ).json()
    assert [r["developers_privilege"] for r in listing["data"]] == [True]
    # A second grant is refused.
    r = client.post(
        f"{API}/residents/{res['id']}/privilege",
        headers=superuser_token_headers,
        json={"note": NOTE},
    )
    assert r.status_code == 409
    assert len(_log(db, res["id"], "resident.privilege_grant")) == 1

    revoked = _revoke(client, superuser_token_headers, res["id"], "Reason for test")
    assert revoked["developers_privilege"] is False
    assert len(_log(db, res["id"], "resident.privilege_revoke")) == 1
    # Revoking again is refused, and the history keeps the grant.
    r = client.post(
        f"{API}/residents/{res['id']}/privilege/revoke",
        headers=superuser_token_headers,
        json={"reason": "Again"},
    )
    assert r.status_code == 409
    history = client.get(
        f"{API}/residents/{res['id']}/privilege", headers=superuser_token_headers
    ).json()
    assert len(history) == 1
    assert history[0]["note"] == NOTE
    assert history[0]["revoke_reason"] == "Reason for test"
    assert history[0]["granted_by_name"] and history[0]["revoked_by_name"]
    # It can be granted again after a revoke.
    assert _grant(client, superuser_token_headers, res["id"])["developers_privilege"]
    db.rollback()
    rows = db.exec(
        select(ResidentPrivilege).where(
            col(ResidentPrivilege.resident_id) == uuid.UUID(res["id"])
        )
    ).all()
    assert len(rows) == 2


# --- Documents ---------------------------------------------------------------


def test_documents_of_a_privileged_resident_are_free_even_if_paid_is_sent(
    client: TestClient,
    superuser_token_headers: Headers,
    staff_token_headers: Headers,
    street_id: int,
    db: Session,
) -> None:
    res = _resident(client, staff_token_headers, street_id)
    _grant(client, superuser_token_headers, res["id"])
    # Staff send an ordinary paid payment with a receipt number.
    draft = _clearance(client, staff_token_headers, res["id"])
    pay = draft["payment"]
    assert pay["is_free"] is True
    assert pay["official_receipt_no"] == "FOC"
    assert pay["free_basis"] == "developers_privilege"
    issued = _issue(client, staff_token_headers, draft["id"])
    assert issued["payment"]["free_basis"] == "developers_privilege"
    assert _payment(db, issued["id"]).free_basis == "developers_privilege"


def test_other_residents_still_pay(
    client: TestClient, staff_token_headers: Headers, street_id: int
) -> None:
    res = _resident(client, staff_token_headers, street_id)
    draft = _clearance(client, staff_token_headers, res["id"])
    assert draft["payment"]["is_free"] is False
    assert draft["payment"]["free_basis"] is None
    # An ordinary free-of-charge document has no basis either.
    other = _resident(client, staff_token_headers, street_id)
    free = _clearance(
        client,
        staff_token_headers,
        other["id"],
        payment={"is_free": True},
    )
    assert free["payment"]["is_free"] is True
    assert free["payment"]["free_basis"] is None


def test_revoking_does_not_change_an_issued_document(
    client: TestClient,
    superuser_token_headers: Headers,
    staff_token_headers: Headers,
    street_id: int,
) -> None:
    res = _resident(client, staff_token_headers, street_id)
    _grant(client, superuser_token_headers, res["id"])
    issued = _issue(
        client,
        staff_token_headers,
        _clearance(client, staff_token_headers, res["id"])["id"],
    )
    _revoke(client, superuser_token_headers, res["id"])
    again = client.get(f"{ISS}/{issued['id']}", headers=staff_token_headers).json()
    assert again["payment"]["is_free"] is True
    assert again["payment"]["free_basis"] == "developers_privilege"
    # A new document for the same person is an ordinary one again.
    fresh = _clearance(client, staff_token_headers, res["id"])
    assert fresh["payment"]["is_free"] is False
    assert fresh["payment"]["free_basis"] is None


def test_privilege_granted_after_the_draft_applies_when_issuing(
    client: TestClient,
    superuser_token_headers: Headers,
    staff_token_headers: Headers,
    street_id: int,
) -> None:
    res = _resident(client, staff_token_headers, street_id)
    draft = _clearance(client, staff_token_headers, res["id"])
    assert draft["payment"]["is_free"] is False
    _grant(client, superuser_token_headers, res["id"])
    issued = _issue(client, staff_token_headers, draft["id"])
    assert issued["payment"]["is_free"] is True
    assert issued["payment"]["official_receipt_no"] == "FOC"
    assert issued["payment"]["free_basis"] == "developers_privilege"


def test_privilege_revoked_after_the_draft_blocks_issuing_until_paid(
    client: TestClient,
    superuser_token_headers: Headers,
    staff_token_headers: Headers,
    street_id: int,
) -> None:
    res = _resident(client, staff_token_headers, street_id)
    _grant(client, superuser_token_headers, res["id"])
    draft = _clearance(client, staff_token_headers, res["id"])
    _revoke(client, superuser_token_headers, res["id"])
    r = client.post(f"{ISS}/{draft['id']}/issue", headers=staff_token_headers)
    assert r.status_code == 409
    assert r.json()["detail"]["code"] == "privilege_revoked"
    # Entering the payment again fixes it.
    r = client.patch(
        f"{ISS}/{draft['id']}",
        headers=staff_token_headers,
        json={"payment": _receipt()},
    )
    assert r.status_code == 200, r.text
    assert r.json()["payment"]["free_basis"] is None
    assert _issue(client, staff_token_headers, draft["id"])["status"] == "issued"


def test_a_correction_keeps_the_free_basis(
    client: TestClient,
    superuser_token_headers: Headers,
    staff_token_headers: Headers,
    street_id: int,
) -> None:
    res = _resident(client, staff_token_headers, street_id)
    _grant(client, superuser_token_headers, res["id"])
    issued = _issue(
        client,
        staff_token_headers,
        _clearance(client, staff_token_headers, res["id"])["id"],
    )
    r = client.post(
        f"{ISS}/{issued['id']}/correct",
        headers=staff_token_headers,
        json={"reason": "Typing mistake"},
    )
    assert r.status_code == 201, r.text
    assert r.json()["payment"]["free_basis"] == "developers_privilege"
    assert _issue(client, staff_token_headers, r.json()["id"])["status"] == "issued"


def test_residency_payment_is_free_for_a_privileged_resident(
    client: TestClient,
    superuser_token_headers: Headers,
    staff_token_headers: Headers,
    street_id: int,
) -> None:
    """Residency takes an optional payment; when one is recorded it follows the rule."""
    res = _resident(client, staff_token_headers, street_id)
    _grant(client, superuser_token_headers, res["id"])
    r = client.post(
        f"{ISS}/",
        headers=staff_token_headers,
        json={
            "document_type_id": _doc(client, staff_token_headers, "RESIDENCY"),
            "resident_id": res["id"],
            "payment": _receipt(),
        },
    )
    assert r.status_code == 201, r.text
    assert r.json()["payment"]["is_free"] is True
    assert r.json()["payment"]["official_receipt_no"] == "FOC"
    assert r.json()["payment"]["free_basis"] == "developers_privilege"


def test_documents_without_a_payment_part_are_unaffected(
    client: TestClient,
    superuser_token_headers: Headers,
    staff_token_headers: Headers,
    street_id: int,
) -> None:
    res = _resident(client, staff_token_headers, street_id)
    _grant(client, superuser_token_headers, res["id"])
    r = client.post(
        f"{ISS}/",
        headers=staff_token_headers,
        json={
            "document_type_id": _doc(client, staff_token_headers, "RESIDENCY"),
            "resident_id": res["id"],
        },
    )
    assert r.status_code == 201, r.text
    assert r.json()["payment"] is None
