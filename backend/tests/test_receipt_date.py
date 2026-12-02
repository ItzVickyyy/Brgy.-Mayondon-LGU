"""Wednesday and Friday 1 PM receipt cut-off."""

from datetime import date, datetime

import pytest

from app.core.dates import MANILA_TZ, receipt_date


@pytest.mark.parametrize(
    ("moment", "expected"),
    [
        (datetime(2026, 12, 2, 12, 59), date(2026, 12, 2)),  # Wednesday
        (datetime(2026, 12, 2, 13, 0), date(2026, 12, 3)),
        (datetime(2026, 12, 4, 12, 59), date(2026, 12, 4)),  # Friday
        (datetime(2026, 12, 4, 13, 0), date(2026, 12, 7)),
        (datetime(2026, 12, 3, 16, 0), date(2026, 12, 3)),  # Thursday
        (datetime(2026, 12, 30, 23, 0), date(2026, 12, 31)),
    ],
)
def test_receipt_date(moment: datetime, expected: date) -> None:
    assert receipt_date(moment.replace(tzinfo=MANILA_TZ)) == expected
