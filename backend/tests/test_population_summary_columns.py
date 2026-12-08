"""``population_summary`` reads only the columns it uses (patch 474). The answer must be exactly
the one the old version gave, which loaded whole ``Resident`` objects: this file keeps that old
version as the reference and compares both on the same data."""

import random
import uuid
from collections import Counter
from collections.abc import Generator
from datetime import UTC, date, datetime, timedelta

import pytest
from sqlmodel import Session, col, delete, select

from app.core import population_queries as pq
from app.models_foundation import Sector, Street
from app.models_reports import (
    AgeBracketCount,
    CivilStatusCount,
    DashboardPopulation,
    PurokCount,
    SectoralIndicators,
)
from app.models_residents import Resident, ResidentSector

TODAY = date(2026, 12, 8)


def reference_population_summary(session: Session, today: date) -> DashboardPopulation:
    """The version before patch 474: whole Resident objects, counted in Python."""
    since = today - timedelta(days=pq.GROWTH_WINDOW_DAYS)
    residents = session.exec(select(Resident).where(Resident.status == "active")).all()

    sectors: dict[int, str] = {}
    for sector_id, name in session.exec(select(col(Sector.id), col(Sector.name))).all():
        if sector_id is not None:
            sectors[sector_id] = name
    pwd_ids = {i for i, n in sectors.items() if pq._matches(n, pq.PWD_WORDS)}
    solo_ids = {i for i, n in sectors.items() if pq._matches(n, pq.SOLO_PARENT_WORDS)}
    senior_ids = {i for i, n in sectors.items() if pq._matches(n, pq.SENIOR_WORDS)}
    urban_ids = {i for i, n in sectors.items() if pq._matches(n, pq.URBAN_POOR_WORDS)}
    indigenous_ids = {
        i for i, n in sectors.items() if pq._matches(n, pq.INDIGENOUS_WORDS)
    }
    links = session.exec(
        select(col(ResidentSector.resident_id), col(ResidentSector.sector_id))
    ).all()
    sector_of: dict[uuid.UUID, set[int]] = {}
    for resident_id, sector_id in links:
        sector_of.setdefault(resident_id, set()).add(sector_id)

    sexes: Counter[str] = Counter()
    civil: Counter[str] = Counter()
    puroks: Counter[int] = Counter()
    brackets = [0] * len(pq.AGE_BRACKETS)
    voters = voters_added = added = 0
    household_first: dict[pq.HouseholdKey, date] = {}
    pwd = seniors = children = teens = adults = solo = urban = indigenous = 0

    for resident in residents:
        rid = resident.id
        birthdate = resident.birthdate
        created_on = resident.created_at.date()
        is_new = created_on >= since
        added += is_new
        if resident.voter_registration == "registered":
            voters += 1
            voters_added += is_new
        if resident.sex:
            sexes[resident.sex] += 1
        if resident.civil_status:
            civil[resident.civil_status] += 1
        if resident.purok is not None:
            puroks[resident.purok] += 1
        key = pq.household_key(resident.street_id, resident.house_number)
        if key is not None and (
            key not in household_first or created_on < household_first[key]
        ):
            household_first[key] = created_on

        age = pq.age_on(birthdate, today) if birthdate else None
        if age is not None and age >= 0:
            for index, (_, low, high) in enumerate(pq.AGE_BRACKETS):
                if age >= low and (high is None or age <= high):
                    brackets[index] += 1
                    break
            children += age <= pq.CHILD_MAX_AGE
            teens += pq.CHILD_MAX_AGE < age <= pq.TEEN_MAX_AGE
            adults += pq.TEEN_MAX_AGE < age < pq.SENIOR_AGE
        mine = sector_of.get(rid, set())
        pwd += bool(mine & pwd_ids)
        solo += bool(mine & solo_ids)
        urban += bool(mine & urban_ids)
        indigenous += bool(mine & indigenous_ids)
        seniors += bool((age is not None and age >= pq.SENIOR_AGE) or mine & senior_ids)

    total = len(residents)
    households = len(household_first)
    households_added = sum(1 for d in household_first.values() if d >= since)
    civil_rows = [
        CivilStatusCount(status=s, count=civil[s]) for s in pq.CIVIL_STATUS_ORDER
    ]
    civil_rows += [
        CivilStatusCount(status=s, count=n)
        for s, n in civil.items()
        if s not in pq.CIVIL_STATUS_ORDER
    ]
    return DashboardPopulation(
        total_population=total,
        total_households=households,
        total_voters=voters,
        population_growth_percent=pq._growth(total, added),
        household_growth_percent=pq._growth(households, households_added),
        voter_growth_percent=pq._growth(voters, voters_added),
        male=sexes["Male"],
        female=sexes["Female"],
        age_brackets=[
            AgeBracketCount(bracket=name, count=brackets[i])
            for i, (name, _, _) in enumerate(pq.AGE_BRACKETS)
        ],
        by_purok=[PurokCount(purok=p, count=n) for p, n in sorted(puroks.items())],
        civil_status=civil_rows,
        sectoral=SectoralIndicators(
            children=children,
            teens=teens,
            adults=adults,
            senior_citizens=seniors,
            pwd=pwd,
            solo_parents=solo,
            urban_poor=urban,
            indigenous_people=indigenous,
        ),
    )


@pytest.fixture
def mixed_residents(db: Session) -> Generator[list[uuid.UUID]]:
    """Active, archived and deceased residents with every field sometimes empty, spread over
    several streets, house numbers, puroks, sectors and creation days."""
    rng = random.Random(474)
    streets = [Street(name=f"Pop474 Street {i}") for i in range(4)]
    db.add_all(streets)
    sectors = [
        Sector(name=name)
        for name in (
            "Pop474 Senior Citizen",
            "Pop474 Person with Disability",
            "Pop474 Solo Parent",
            "Pop474 Urban Poor",
            "Pop474 Indigenous People",
            "Pop474 Farmer",
        )
    ]
    db.add_all(sectors)
    db.commit()
    for obj in (*streets, *sectors):
        db.refresh(obj)

    now = datetime.now(UTC)
    ids: list[uuid.UUID] = []
    for n in range(320):
        status = rng.choice(["active"] * 8 + ["deceased", "archived"])
        person = Resident(
            first_name=f"Pop{n}",
            last_name="Test474",
            status=status,
            archive_reason="duplicate" if status == "archived" else None,
            archived_at=now if status == "archived" else None,
            birthdate=(
                None
                if rng.random() < 0.1
                else TODAY - timedelta(days=rng.randint(0, 95 * 365))
            ),
            sex=rng.choice(["Male", "Female", None]),
            civil_status=rng.choice([*pq.CIVIL_STATUS_ORDER, None]),
            purok=rng.choice([1, 2, 3, 4, 5, 6, 7, None]),
            street_id=rng.choice([s.id for s in streets] + [None]),
            house_number=rng.choice(["1", "2", " 3 ", "3", "12A", "", None]),
            voter_registration=rng.choice(["registered", "unregistered", None]),
        )
        person.created_at = now - timedelta(days=rng.randint(0, 90))
        db.add(person)
        ids.append(person.id)
    db.commit()
    for rid in ids:
        for sector in rng.sample(sectors, rng.randint(0, 3)):
            db.add(ResidentSector(resident_id=rid, sector_id=sector.id))
    db.commit()
    try:
        yield ids
    finally:
        db.execute(delete(Resident).where(col(Resident.id).in_(ids)))
        db.execute(delete(Sector).where(col(Sector.id).in_([s.id for s in sectors])))
        db.execute(delete(Street).where(col(Street.id).in_([s.id for s in streets])))
        db.commit()


@pytest.mark.usefixtures("mixed_residents")
def test_column_only_summary_equals_the_old_object_version(db: Session) -> None:
    new = pq.population_summary(db, TODAY)
    old = reference_population_summary(db, TODAY)
    assert new.model_dump() == old.model_dump()
    # The data really exercises the figures (a test of two empty answers proves nothing).
    assert new.total_population > 100
    assert new.total_households > 5
    assert new.total_voters > 20
    assert new.sectoral.pwd > 0
    assert new.sectoral.senior_citizens > 0
    assert new.population_growth_percent is not None
    assert len(new.by_purok) > 3


def test_column_only_summary_ignores_archived_and_deceased(
    db: Session, mixed_residents: list[uuid.UUID]
) -> None:
    active = db.exec(
        select(Resident).where(
            col(Resident.id).in_(mixed_residents), Resident.status == "active"
        )
    ).all()
    other = db.exec(select(Resident).where(Resident.status == "active")).all()
    summary = pq.population_summary(db, TODAY)
    assert summary.total_population == len(other)
    assert len(active) <= summary.total_population
