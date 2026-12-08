import logging
from datetime import timedelta

from django.conf import settings
from django.db import transaction
from django.http import HttpResponse
from django.utils import timezone
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_POST
from drf_spectacular.utils import extend_schema
from rest_framework import generics, permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from . import gateway, sync, terms
from .models import Payment, Subscription
from .permissions import CanSubscribe
from .serializers import PaymentSerializer, RedirectSerializer, SubscriptionStatusSerializer

logger = logging.getLogger(__name__)

NOT_CONFIGURED = {'detail': 'Billing is not configured.'}
PROVIDER_ERROR = {'detail': 'The payment provider could not be reached. Try again.'}

# Stripe's checkout page stays open up to this long. The semester billing
# date is picked after it closes, so it's still in the future whenever the
# user actually finishes paying (Stripe rejects a past anchor).
CHECKOUT_LIFETIME = timedelta(hours=23)


def _subscription_or_none(user):
    try:
        return user.subscription
    except Subscription.DoesNotExist:
        return None


class SubscriptionView(APIView):
    """The caller's subscription. Always 200 - a user who never subscribed
    gets status 'none'."""

    @extend_schema(responses={200: SubscriptionStatusSerializer})
    def get(self, request):
        sub = _subscription_or_none(request.user)
        now = timezone.now()
        data = {
            'status': sub.status if sub else Subscription.NONE,
            'active': bool(sub and sub.is_active),
            'current_period_end': sub.current_period_end if sub else None,
            'cancel_at_period_end': bool(sub and sub.cancel_at_period_end),
            'has_billing_account': bool(sub and sub.stripe_customer_id),
            'current_term': terms.current_term(now),
            'next_billing_date': terms.next_billing_date(now),
            'price_cents': settings.BILLING_PRICE_CENTS,
            'currency': settings.BILLING_CURRENCY,
        }
        return Response(SubscriptionStatusSerializer(data).data)


class CheckoutView(APIView):
    """Start a subscription: returns a Stripe-hosted checkout page URL.
    Students and alumni only. 400 if already subscribed, 503 if billing
    isn't configured here, 502 if Stripe can't be reached."""

    permission_classes = [permissions.IsAuthenticated, CanSubscribe]

    @extend_schema(request=None, responses={200: RedirectSerializer})
    def post(self, request):
        if not gateway.is_configured():
            return Response(NOT_CONFIGURED, status=status.HTTP_503_SERVICE_UNAVAILABLE)
        try:
            with transaction.atomic():
                sub, _ = Subscription.objects.select_for_update().get_or_create(user=request.user)
                if sub.is_active:
                    return Response(
                        {'detail': 'You already have an active subscription.'},
                        status=status.HTTP_400_BAD_REQUEST,
                    )
                if not sub.stripe_customer_id:
                    sub.stripe_customer_id = gateway.create_customer(request.user)
                    sub.save(update_fields=['stripe_customer_id', 'updated_at'])

            expires_at = timezone.now() + CHECKOUT_LIFETIME
            url = gateway.create_checkout_session(
                customer_id=sub.stripe_customer_id,
                user_id=request.user.id,
                billing_anchor=terms.next_billing_date(expires_at),
                expires_at=expires_at,
            )
        except gateway.StripeError:
            logger.exception('Stripe checkout failed')
            return Response(PROVIDER_ERROR, status=status.HTTP_502_BAD_GATEWAY)
        return Response(RedirectSerializer({'url': url}).data)


class PortalView(APIView):
    """Stripe's hosted billing page (cancel, change test card, invoices).
    400 until the caller has started a checkout at least once."""

    permission_classes = [permissions.IsAuthenticated, CanSubscribe]

    @extend_schema(request=None, responses={200: RedirectSerializer})
    def post(self, request):
        if not gateway.is_configured():
            return Response(NOT_CONFIGURED, status=status.HTTP_503_SERVICE_UNAVAILABLE)
        sub = _subscription_or_none(request.user)
        if not (sub and sub.stripe_customer_id):
            return Response(
                {'detail': 'No billing account yet - subscribe first.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        try:
            url = gateway.create_portal_session(sub.stripe_customer_id)
        except gateway.StripeError:
            logger.exception('Stripe portal session failed')
            return Response(PROVIDER_ERROR, status=status.HTTP_502_BAD_GATEWAY)
        return Response(RedirectSerializer({'url': url}).data)


class PaymentListView(generics.ListAPIView):
    """The caller's (simulated) payment history, newest first."""

    serializer_class = PaymentSerializer

    def get_queryset(self):
        return Payment.objects.filter(user=self.request.user)


@csrf_exempt
@require_POST
def stripe_webhook(request):
    """Stripe calls this when a subscription or invoice changes. Not a DRF
    view: no JWT (Stripe's signature authenticates it instead) and it needs
    the raw body to check that signature. A 5xx makes Stripe retry."""
    try:
        event = gateway.parse_webhook(request.body, request.headers.get('Stripe-Signature'))
    except gateway.BillingNotConfigured:
        return HttpResponse(status=503)
    except gateway.InvalidWebhook:
        return HttpResponse(status=400)
    sync.handle_event(event)
    return HttpResponse(status=200)
