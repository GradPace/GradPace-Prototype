"""Every call this app makes to Stripe, in one place. The tests mock these
functions, and the rest of the app only ever sees plain dicts and strings.

TEST MODE ONLY: _client() refuses a live-mode key, so this can't charge a
real card even if one is configured by mistake. Stripe's test mode takes
test card numbers (4242 4242 4242 4242) and moves no money."""

import json

import stripe
from django.conf import settings
from django.core.exceptions import ImproperlyConfigured

# Re-exported so callers can catch Stripe failures without importing stripe.
StripeError = stripe.StripeError

PRODUCT_NAME = 'GradPace Membership'


class BillingNotConfigured(Exception):
    """No Stripe key is set - billing is off in this environment."""


class InvalidWebhook(Exception):
    """A webhook request that didn't come from Stripe (bad/missing
    signature or body)."""


def is_configured():
    return bool(settings.STRIPE_SECRET_KEY)


def _client():
    key = settings.STRIPE_SECRET_KEY
    if not key:
        raise BillingNotConfigured
    if not key.startswith(('sk_test_', 'rk_test_')):
        raise ImproperlyConfigured(
            'STRIPE_SECRET_KEY must be a Stripe test-mode key (sk_test_...) - '
            'GradPace only simulates payments.'
        )
    return stripe.StripeClient(key)


def get_price_id():
    """The id of the semester Price (settings.BILLING_PRICE_LOOKUP_KEY)."""
    prices = _client().v1.prices.list(
        params={'lookup_keys': [settings.BILLING_PRICE_LOOKUP_KEY], 'active': True}
    )
    if not prices.data:
        raise ImproperlyConfigured(
            f'No Stripe price with lookup key {settings.BILLING_PRICE_LOOKUP_KEY!r} - '
            'run `manage.py setup_stripe`.'
        )
    return prices.data[0].id


def ensure_price():
    """Create the product and its $X-every-6-months Price if the lookup key
    doesn't match one with the configured amount yet. Returns (price_id,
    created). Used by `manage.py setup_stripe`; safe to run repeatedly."""
    client = _client()
    existing = client.v1.prices.list(
        params={'lookup_keys': [settings.BILLING_PRICE_LOOKUP_KEY], 'active': True}
    ).data
    if existing and existing[0].unit_amount == settings.BILLING_PRICE_CENTS:
        return existing[0].id, False

    if existing:
        product_id = existing[0].product
    else:
        product_id = client.v1.products.create(params={'name': PRODUCT_NAME}).id
    price = client.v1.prices.create(
        params={
            'product': product_id,
            'currency': settings.BILLING_CURRENCY,
            'unit_amount': settings.BILLING_PRICE_CENTS,
            'recurring': {'interval': 'month', 'interval_count': 6},
            'lookup_key': settings.BILLING_PRICE_LOOKUP_KEY,
            # Moves the lookup key off an old price when the amount changed.
            'transfer_lookup_key': True,
            'nickname': 'Per semester',
        }
    )
    return price.id, True


def create_customer(user):
    customer = _client().v1.customers.create(
        params={'email': user.email, 'metadata': {'user_id': str(user.id)}}
    )
    return customer.id


def create_checkout_session(*, customer_id, user_id, billing_anchor, expires_at):
    """A Stripe-hosted checkout page for the semester subscription. Returns
    its URL - the frontend redirects the browser there, and Stripe sends it
    back to FRONTEND_URL/subscription?checkout=success|cancel."""
    session = _client().v1.checkout.sessions.create(
        params={
            'mode': 'subscription',
            'customer': customer_id,
            'client_reference_id': str(user_id),
            'line_items': [{'price': get_price_id(), 'quantity': 1}],
            'subscription_data': {
                'billing_cycle_anchor': int(billing_anchor.timestamp()),
                # Charge now for the rest of the current semester only.
                'proration_behavior': 'create_prorations',
                'metadata': {'user_id': str(user_id)},
            },
            'expires_at': int(expires_at.timestamp()),
            'success_url': f'{settings.FRONTEND_URL}/subscription?checkout=success',
            'cancel_url': f'{settings.FRONTEND_URL}/subscription?checkout=cancel',
        }
    )
    return session.url


def create_portal_session(customer_id):
    """Stripe's hosted page where the user cancels, changes their (test)
    card, or downloads invoices. Returns its URL."""
    session = _client().v1.billing_portal.sessions.create(
        params={
            'customer': customer_id,
            'return_url': f'{settings.FRONTEND_URL}/subscription',
        }
    )
    return session.url


def retrieve_subscription(subscription_id):
    return _client().v1.subscriptions.retrieve(subscription_id).to_dict()


def parse_webhook(payload, signature):
    """Check the Stripe-Signature header against STRIPE_WEBHOOK_SECRET and
    return the event as a dict. Raises InvalidWebhook if it doesn't match."""
    secret = settings.STRIPE_WEBHOOK_SECRET
    if not secret:
        raise BillingNotConfigured
    try:
        stripe.WebhookSignature.verify_header(payload.decode('utf-8'), signature, secret)
        return json.loads(payload)
    except (stripe.SignatureVerificationError, UnicodeDecodeError, ValueError) as exc:
        raise InvalidWebhook from exc
