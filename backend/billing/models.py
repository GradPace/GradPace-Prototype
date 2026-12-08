import uuid

from django.conf import settings
from django.db import models

# Stripe subscription statuses that count as "paid up". past_due (a renewal
# failed and Stripe is still retrying) is deliberately left out - add it here
# to give users a grace period instead.
ACTIVE_STATUSES = frozenset({'active', 'trialing'})


class Subscription(models.Model):
    """A user's semester subscription - our copy of their Stripe
    Subscription, kept in sync by the webhook (billing/sync.py). Stripe is
    the source of truth; nothing here is edited by the API directly.

    The row is created at the user's first checkout, which is also when they
    get a Stripe Customer. status stays 'none' until a subscription exists,
    then mirrors Stripe's (active, past_due, canceled, incomplete, ...) -
    a plain CharField rather than choices, since Stripe can add statuses."""

    NONE = 'none'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.OneToOneField(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='subscription'
    )
    stripe_customer_id = models.CharField(max_length=255, unique=True, null=True, blank=True)
    stripe_subscription_id = models.CharField(max_length=255, unique=True, null=True, blank=True)
    status = models.CharField(max_length=32, default=NONE)
    # When the paid-for semester ends - the next renewal date, or when access
    # ends if cancel_at_period_end.
    current_period_end = models.DateTimeField(null=True, blank=True)
    # Canceled, but stays active until current_period_end.
    cancel_at_period_end = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    @property
    def is_active(self):
        return self.status in ACTIVE_STATUSES

    def __str__(self):
        return f'{self.user.email} ({self.status})'


class Payment(models.Model):
    """One Stripe invoice for a user's subscription. A (simulated) charge,
    paid or failed. Recorded by the webhook for a payment history list.
    Keyed by the invoice id, so a retried webhook updates rather than
    duplicates it."""

    PAID = 'paid'
    FAILED = 'failed'
    STATUS_CHOICES = [(PAID, 'Paid'), (FAILED, 'Failed')]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='payments'
    )
    stripe_invoice_id = models.CharField(max_length=255, unique=True)
    # In the currency's smallest unit (cents), as Stripe sends it. The first
    # invoice is prorated - joining mid-semester pays for the rest of it.
    amount_cents = models.PositiveIntegerField()
    currency = models.CharField(max_length=3)
    status = models.CharField(max_length=16, choices=STATUS_CHOICES)
    # The stretch of time this charge covers.
    period_start = models.DateTimeField(null=True, blank=True)
    period_end = models.DateTimeField(null=True, blank=True)
    # Stripe-hosted receipt/invoice page.
    hosted_invoice_url = models.URLField(max_length=500, blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f'{self.user.email} {self.amount_cents / 100:.2f} {self.currency} ({self.status})'
