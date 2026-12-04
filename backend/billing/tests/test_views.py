from datetime import timedelta
from unittest import mock

import pytest
from django.core.exceptions import ImproperlyConfigured
from django.utils import timezone

from accounts.factories import AdminUserFactory, AlumniUserFactory, UserFactory
from accounts.tests.helpers import login

from .. import gateway
from ..factories import PaymentFactory, SubscriptionFactory
from ..models import Subscription
from ..permissions import has_active_subscription

pytestmark = pytest.mark.django_db

CHECKOUT_URL = 'https://checkout.stripe.com/c/pay/cs_test_123'
PORTAL_URL = 'https://billing.stripe.com/p/session/test_123'


def auth(client, user):
    return {'HTTP_AUTHORIZATION': f'Bearer {login(client, user)["access"]}'}


@pytest.fixture
def stripe_mock():
    """Every Stripe call the views make, mocked."""
    with (
        mock.patch.object(gateway, 'create_customer', return_value='cus_new') as customer,
        mock.patch.object(
            gateway, 'create_checkout_session', return_value=CHECKOUT_URL
        ) as checkout,
        mock.patch.object(gateway, 'create_portal_session', return_value=PORTAL_URL) as portal,
    ):
        yield mock.Mock(customer=customer, checkout=checkout, portal=portal)


# GET /subscription/


def test_status_without_subscription(client):
    user = UserFactory()
    data = client.get('/api/billing/subscription/', **auth(client, user)).json()
    assert data['status'] == 'none'
    assert data['active'] is False
    assert data['has_billing_account'] is False
    assert data['price_cents'] == 3000
    assert data['current_term'] in ('Spring', 'Fall')


def test_status_with_subscription(client):
    end = timezone.now() + timedelta(days=30)
    sub = SubscriptionFactory(current_period_end=end, cancel_at_period_end=True)
    data = client.get('/api/billing/subscription/', **auth(client, sub.user)).json()
    assert data['status'] == 'active'
    assert data['active'] is True
    assert data['cancel_at_period_end'] is True
    assert data['has_billing_account'] is True


def test_status_requires_login(client):
    assert client.get('/api/billing/subscription/').status_code == 401


# POST /checkout/


def test_checkout_creates_customer_and_session(client, stripe_mock):
    user = UserFactory()
    response = client.post('/api/billing/checkout/', **auth(client, user))
    assert response.status_code == 200
    assert response.json() == {'url': CHECKOUT_URL}

    stripe_mock.customer.assert_called_once_with(user)
    assert Subscription.objects.get(user=user).stripe_customer_id == 'cus_new'
    kwargs = stripe_mock.checkout.call_args.kwargs
    assert kwargs['customer_id'] == 'cus_new'
    # Anchored to a semester billing date (Jan 1 / Jul 1), after the
    # checkout page closes.
    anchor = kwargs['billing_anchor'].astimezone(timezone.get_default_timezone())
    assert (anchor.month, anchor.day, anchor.hour) in ((1, 1, 0), (7, 1, 0))
    assert anchor > kwargs['expires_at']


def test_checkout_reuses_customer(client, stripe_mock):
    sub = SubscriptionFactory(status='canceled')
    response = client.post('/api/billing/checkout/', **auth(client, sub.user))
    assert response.status_code == 200
    stripe_mock.customer.assert_not_called()
    assert stripe_mock.checkout.call_args.kwargs['customer_id'] == sub.stripe_customer_id


def test_checkout_rejects_active_subscriber(client, stripe_mock):
    sub = SubscriptionFactory(status='active')
    response = client.post('/api/billing/checkout/', **auth(client, sub.user))
    assert response.status_code == 400
    stripe_mock.checkout.assert_not_called()


def test_alumni_can_check_out(client, stripe_mock):
    response = client.post('/api/billing/checkout/', **auth(client, AlumniUserFactory()))
    assert response.status_code == 200


def test_admin_cannot_check_out(client, stripe_mock):
    response = client.post('/api/billing/checkout/', **auth(client, AdminUserFactory()))
    assert response.status_code == 403


def test_checkout_when_not_configured(client, settings, stripe_mock):
    headers = auth(client, UserFactory())
    settings.STRIPE_SECRET_KEY = ''
    assert client.post('/api/billing/checkout/', **headers).status_code == 503


def test_checkout_when_stripe_fails(client, stripe_mock):
    stripe_mock.checkout.side_effect = gateway.StripeError('down')
    response = client.post('/api/billing/checkout/', **auth(client, UserFactory()))
    assert response.status_code == 502


# POST /portal/


def test_portal(client, stripe_mock):
    sub = SubscriptionFactory()
    response = client.post('/api/billing/portal/', **auth(client, sub.user))
    assert response.json() == {'url': PORTAL_URL}
    stripe_mock.portal.assert_called_once_with(sub.stripe_customer_id)


def test_portal_without_billing_account(client, stripe_mock):
    response = client.post('/api/billing/portal/', **auth(client, UserFactory()))
    assert response.status_code == 400


# GET /payments/


def test_payments_lists_only_own(client):
    mine = PaymentFactory()
    PaymentFactory()  # someone else's
    data = client.get('/api/billing/payments/', **auth(client, mine.user)).json()
    assert data['count'] == 1
    assert data['results'][0]['id'] == str(mine.id)
    assert data['results'][0]['amount_cents'] == 3000


# Paywall hooks and safety


@pytest.mark.parametrize(
    ('status', 'expected'),
    [('active', True), ('trialing', True), ('past_due', False), ('canceled', False)],
)
def test_has_active_subscription(status, expected):
    assert has_active_subscription(SubscriptionFactory(status=status).user) is expected


def test_has_active_subscription_without_one():
    assert has_active_subscription(UserFactory()) is False


def test_admins_pass_paywall():
    assert has_active_subscription(AdminUserFactory()) is True


@pytest.mark.parametrize('key', ['sk_live_abc', 'rk_live_abc', 'pk_test_abc'])
def test_refuses_non_test_keys(settings, key):
    settings.STRIPE_SECRET_KEY = key
    with pytest.raises(ImproperlyConfigured):
        gateway.create_customer(UserFactory())
