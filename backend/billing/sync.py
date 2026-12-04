"""Keeps Subscription/Payment rows in step with Stripe, from webhook events
(views.stripe_webhook).

Stripe can deliver events late, out of order, or more than once. So rather
than trusting an event's snapshot, subscription events re-fetch the
subscription's current state from Stripe, and every write is an upsert.
Handling the same event twice changes nothing."""

import logging
from datetime import UTC, datetime

from django.db import transaction

from . import gateway
from .models import Payment, Subscription

logger = logging.getLogger(__name__)

SUBSCRIPTION_EVENTS = {
    'customer.subscription.created',
    'customer.subscription.updated',
    'customer.subscription.deleted',
    'customer.subscription.paused',
    'customer.subscription.resumed',
}
INVOICE_EVENTS = {
    'invoice.paid': Payment.PAID,
    'invoice.payment_failed': Payment.FAILED,
}


def _datetime(timestamp):
    return datetime.fromtimestamp(timestamp, tz=UTC) if timestamp else None


def handle_event(event):
    """Apply one Stripe event (a dict). Unhandled types are ignored."""
    kind = event['type']
    obj = event['data']['object']
    if kind == 'checkout.session.completed':
        if obj.get('mode') == 'subscription' and obj.get('subscription'):
            sync_subscription(obj['subscription'])
    elif kind in SUBSCRIPTION_EVENTS:
        sync_subscription(obj['id'])
    elif kind in INVOICE_EVENTS:
        record_payment(obj, INVOICE_EVENTS[kind])


def sync_subscription(subscription_id):
    data = gateway.retrieve_subscription(subscription_id)
    with transaction.atomic():
        sub = (
            Subscription.objects.select_for_update()
            .filter(stripe_customer_id=data['customer'])
            .first()
        )
        if sub is None:
            logger.warning('Stripe subscription %s: unknown customer', subscription_id)
            return
        # A user who canceled and re-subscribed has two Stripe subscriptions.
        # Late news about the old one mustn't overwrite the live one.
        if sub.stripe_subscription_id not in (None, data['id']) and sub.is_active:
            return

        sub.stripe_subscription_id = data['id']
        sub.status = data['status']
        sub.cancel_at_period_end = bool(data.get('cancel_at_period_end') or data.get('cancel_at'))
        items = data.get('items', {}).get('data', [])
        # The billing period lives on the subscription item in current
        # Stripe API versions (on the subscription itself in older ones).
        period_end = items[0].get('current_period_end') if items else None
        sub.current_period_end = _datetime(period_end or data.get('current_period_end'))
        sub.save()


def _invoice_subscription_id(invoice):
    parent = invoice.get('parent') or {}
    details = parent.get('subscription_details') or {}
    return details.get('subscription') or invoice.get('subscription')


def record_payment(invoice, status):
    if not _invoice_subscription_id(invoice):
        return  # Not a subscription invoice - nothing of ours.
    sub = Subscription.objects.filter(stripe_customer_id=invoice['customer']).first()
    if sub is None:
        logger.warning('Stripe invoice %s: unknown customer', invoice['id'])
        return

    # A failed attempt's event arriving after the retry that paid it.
    if (
        status == Payment.FAILED
        and Payment.objects.filter(stripe_invoice_id=invoice['id'], status=Payment.PAID).exists()
    ):
        return

    lines = invoice.get('lines', {}).get('data', [])
    period = lines[0].get('period', {}) if lines else {}
    amount = invoice['amount_paid'] if status == Payment.PAID else invoice['amount_due']
    Payment.objects.update_or_create(
        stripe_invoice_id=invoice['id'],
        defaults={
            'user': sub.user,
            'amount_cents': amount,
            'currency': invoice['currency'],
            'status': status,
            'period_start': _datetime(period.get('start')),
            'period_end': _datetime(period.get('end')),
            'hosted_invoice_url': invoice.get('hosted_invoice_url') or '',
        },
    )
