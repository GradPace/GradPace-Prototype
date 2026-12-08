"""Semester billing dates (settings.BILLING_TERMS).

Stripe renews a subscription on a fixed interval. Ours is every 6 months.
This is counted from its "billing cycle anchor". Checkout sets that anchor to the
next semester billing date, so every subscriber renews on the same two dates
each year, and the first charge is prorated for the rest of the current
semester.

Real semesters aren't exactly 6 months apart (Spring classes start mid-Jan,
Fall late Aug), so the billing dates are fixed calendar days. This is like tuition
due dates, rather than class start dates."""

from datetime import datetime

from django.conf import settings
from django.utils import timezone


def _term_starts(year):
    tz = timezone.get_default_timezone()
    return [
        (name, datetime(year, month, day, tzinfo=tz)) for name, month, day in settings.BILLING_TERMS
    ]


def next_billing_date(after):
    """The first semester billing date strictly after `after` (aware)."""
    for year in (after.year, after.year + 1):
        for _, start in sorted(_term_starts(year), key=lambda term: term[1]):
            if start > after:
                return start
    raise AssertionError('BILLING_TERMS is empty')  # pragma: no cover


def current_term(at):
    """Name of the semester `at` falls in - the latest billing date on or
    before it."""
    candidates = [
        term for year in (at.year - 1, at.year) for term in _term_starts(year) if term[1] <= at
    ]
    return max(candidates, key=lambda term: term[1])[0]
