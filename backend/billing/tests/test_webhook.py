import hashlib
import hmac
import json
import time
from datetime import UTC, datetime
from unittest import mock

import pytest
from django.conf import settings

from .. import gateway
from ..factories import PaymentFactory, SubscriptionFactory
from ..models import Payment

pytestmark = pytest.mark.django_db

URL = '/api/billing/webhook/'
PERIOD_END = 1814846400  # 2027-07-05


def post_event(client, event, secret=None):
    """POST `event` signed the way Stripe signs webhooks."""
    body = json.dumps(event)
    timestamp = int(time.time())
    signature = hmac.new(
        (secret or settings.STRIPE_WEBHOOK_SECRET).encode(),
        f'{timestamp}.{body}'.encode(),
        hashlib.sha256,
    ).hexdigest()
    return client.post(
        URL,
        data=body,
        content_type='application/json',
        HTTP_STRIPE_SIGNATURE=f't={timestamp},v1={signature}',
    )


def event(kind, obj):
    return {'id': 'evt_test', 'type': kind, 'data': {'object': obj}}


def stripe_subscription(sub_id, customer, status='active', **extra):
    return {
        'id': sub_id,
        'customer': customer,
        'status': status,
        'cancel_at_period_end': False,
        'cancel_at': None,
        'items': {'data': [{'current_period_end': PERIOD_END}]},
        **extra,
    }


def invoice(customer, invoice_id='in_1', **extra):
    return {
        'id': invoice_id,
        'customer': customer,
        'amount_paid': 1250,
        'amount_due': 1250,
        'currency': 'usd',
        'hosted_invoice_url': 'https://invoice.stripe.com/i/test',
        'parent': {'subscription_details': {'subscription': 'sub_1'}},
        'lines': {'data': [{'period': {'start': 1796000000, 'end': PERIOD_END}}]},
        **extra,
    }


@pytest.fixture
def retrieve():
    with mock.patch.object(gateway, 'retrieve_subscription') as patched:
        yield patched


# Signature


def test_rejects_bad_signature(client):
    response = post_event(client, event('invoice.paid', {}), secret='whsec_wrong')
    assert response.status_code == 400


def test_rejects_missing_signature(client):
    response = client.post(URL, data='{}', content_type='application/json')
    assert response.status_code == 400


def test_not_configured(client, settings):
    settings.STRIPE_WEBHOOK_SECRET = ''
    assert post_event(client, event('invoice.paid', {}), secret='x').status_code == 503


def test_ignores_unhandled_events(client):
    assert post_event(client, event('customer.created', {'id': 'cus_1'})).status_code == 200


# Subscriptions


def test_checkout_completed_syncs_subscription(client, retrieve):
    sub = SubscriptionFactory(status='none', stripe_subscription_id=None)
    retrieve.return_value = stripe_subscription('sub_1', sub.stripe_customer_id)

    session = {'mode': 'subscription', 'subscription': 'sub_1'}
    assert post_event(client, event('checkout.session.completed', session)).status_code == 200

    retrieve.assert_called_once_with('sub_1')
    sub.refresh_from_db()
    assert sub.stripe_subscription_id == 'sub_1'
    assert sub.status == 'active'
    assert sub.current_period_end == datetime.fromtimestamp(PERIOD_END, tz=UTC)


@pytest.mark.parametrize(
    'kind',
    ['customer.subscription.updated', 'customer.subscription.deleted'],
)
def test_subscription_events_refetch_from_stripe(client, retrieve, kind):
    sub = SubscriptionFactory(stripe_subscription_id='sub_1')
    # The event's snapshot says active, but Stripe's current state wins.
    retrieve.return_value = stripe_subscription('sub_1', sub.stripe_customer_id, status='canceled')
    post_event(client, event(kind, {'id': 'sub_1', 'status': 'active'}))
    sub.refresh_from_db()
    assert sub.status == 'canceled'


def test_cancel_at_period_end(client, retrieve):
    sub = SubscriptionFactory(stripe_subscription_id='sub_1')
    retrieve.return_value = stripe_subscription(
        'sub_1', sub.stripe_customer_id, cancel_at_period_end=True
    )
    post_event(client, event('customer.subscription.updated', {'id': 'sub_1'}))
    sub.refresh_from_db()
    assert sub.cancel_at_period_end is True
    assert sub.is_active


def test_old_subscription_does_not_overwrite_active_one(client, retrieve):
    sub = SubscriptionFactory(stripe_subscription_id='sub_new', status='active')
    retrieve.return_value = stripe_subscription(
        'sub_old', sub.stripe_customer_id, status='canceled'
    )
    post_event(client, event('customer.subscription.deleted', {'id': 'sub_old'}))
    sub.refresh_from_db()
    assert sub.stripe_subscription_id == 'sub_new'
    assert sub.status == 'active'


def test_unknown_customer_is_ignored(client, retrieve):
    retrieve.return_value = stripe_subscription('sub_x', 'cus_stranger')
    response = post_event(client, event('customer.subscription.updated', {'id': 'sub_x'}))
    assert response.status_code == 200


# Invoices


def test_invoice_paid_records_payment_once(client):
    sub = SubscriptionFactory()
    paid = event('invoice.paid', invoice(sub.stripe_customer_id))
    post_event(client, paid)
    post_event(client, paid)  # Stripe retried

    payment = Payment.objects.get()
    assert payment.user == sub.user
    assert payment.amount_cents == 1250
    assert payment.status == Payment.PAID
    assert payment.period_end == datetime.fromtimestamp(PERIOD_END, tz=UTC)


def test_invoice_failed_then_paid(client):
    sub = SubscriptionFactory()
    post_event(client, event('invoice.payment_failed', invoice(sub.stripe_customer_id)))
    assert Payment.objects.get().status == Payment.FAILED
    post_event(client, event('invoice.paid', invoice(sub.stripe_customer_id)))
    assert Payment.objects.get().status == Payment.PAID


def test_late_failure_does_not_undo_payment(client):
    sub = SubscriptionFactory()
    PaymentFactory(user=sub.user, stripe_invoice_id='in_1')
    post_event(client, event('invoice.payment_failed', invoice(sub.stripe_customer_id)))
    assert Payment.objects.get().status == Payment.PAID


def test_non_subscription_invoice_is_ignored(client):
    sub = SubscriptionFactory()
    one_off = invoice(sub.stripe_customer_id, parent=None)
    post_event(client, event('invoice.paid', one_off))
    assert not Payment.objects.exists()
