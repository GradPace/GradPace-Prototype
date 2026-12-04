from rest_framework import serializers

from .models import Payment


class SubscriptionStatusSerializer(serializers.Serializer):
    """Built from a Subscription, or from None for a user who never checked
    out (status 'none'). See views.SubscriptionView."""

    status = serializers.CharField()
    active = serializers.BooleanField()
    # Next renewal - or, if cancel_at_period_end, when access ends.
    current_period_end = serializers.DateTimeField(allow_null=True)
    cancel_at_period_end = serializers.BooleanField()
    # Whether there's a Stripe customer for POST /portal/ to open.
    has_billing_account = serializers.BooleanField()
    current_term = serializers.CharField()
    next_billing_date = serializers.DateTimeField()
    # The per-semester price (settings.BILLING_PRICE_CENTS).
    price_cents = serializers.IntegerField()
    currency = serializers.CharField()


class RedirectSerializer(serializers.Serializer):
    """A Stripe-hosted page to send the browser to."""

    url = serializers.URLField()


class PaymentSerializer(serializers.ModelSerializer):
    class Meta:
        model = Payment
        fields = [
            'id',
            'amount_cents',
            'currency',
            'status',
            'period_start',
            'period_end',
            'hosted_invoice_url',
            'created_at',
        ]
