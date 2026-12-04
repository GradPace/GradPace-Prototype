from datetime import datetime

import pytest
from django.conf import settings
from django.utils import timezone

from ..terms import current_term, next_billing_date

TZ = timezone.get_default_timezone()


def at(year, month, day, hour=12):
    return datetime(year, month, day, hour, tzinfo=TZ)


@pytest.mark.parametrize(
    ('now', 'expected'),
    [
        (at(2026, 12, 1), at(2027, 1, 1, 0)),  # Fall -> next Spring
        (at(2027, 1, 1, 0), at(2027, 7, 1, 0)),  # exactly on a date -> the following one
        (at(2027, 3, 15), at(2027, 7, 1, 0)),
        (at(2027, 6, 30, 23), at(2027, 7, 1, 0)),
    ],
)
def test_next_billing_date(now, expected):
    assert next_billing_date(now) == expected


@pytest.mark.parametrize(
    ('now', 'expected'),
    [
        (at(2027, 1, 1, 0), 'Spring'),
        (at(2027, 6, 30), 'Spring'),
        (at(2027, 7, 1, 0), 'Fall'),
        (at(2027, 12, 31), 'Fall'),
    ],
)
def test_current_term(now, expected):
    assert current_term(now) == expected


def test_terms_are_six_months_apart():
    # The Stripe price renews every 6 months (gateway.ensure_price), so the
    # billing dates only line up if they're exactly that far apart.
    (_, m1, d1), (_, m2, d2) = settings.BILLING_TERMS
    assert d1 == d2
    assert (m2 - m1) % 12 == 6
