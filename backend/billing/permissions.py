"""Gating features on a paid subscription. Behind the paywall today: the
Events page's endpoints (intelligence/views.py - event list, recommendation,
chat). To put another view behind it:

    from billing.permissions import HasActiveSubscription

    class SomeView(APIView):
        permission_classes = [permissions.IsAuthenticated, HasActiveSubscription]

or, in plain code, `if has_active_subscription(request.user): ...`."""

from rest_framework import permissions

from accounts import roles

from .models import Subscription

# Who can buy a subscription. Admins don't pay, and are let through every
# paywall by has_active_subscription().
SUBSCRIBER_ROLES = frozenset({roles.STUDENT, roles.ALUMNI})


def _role_name(user):
    role = getattr(user, 'role', None)
    return role.role_name if role else None


def has_active_subscription(user):
    if not user.is_authenticated:
        return False
    if _role_name(user) == roles.ADMIN:
        return True
    try:
        return user.subscription.is_active
    except Subscription.DoesNotExist:
        return False


class HasActiveSubscription(permissions.BasePermission):
    """Only users with a paid-up subscription (admins always pass). The 403
    body carries `code` so the frontend can tell "subscribe to see this"
    apart from any other 403 and send the user to the subscription page."""

    message = {
        'detail': 'An active subscription is required.',
        'code': 'subscription_required',
    }

    def has_permission(self, request, view):
        return has_active_subscription(request.user)


class CanSubscribe(permissions.BasePermission):
    """Students and alumni - the roles that have a subscription to buy."""

    message = 'Only students and alumni have subscriptions.'

    def has_permission(self, request, view):
        return request.user.is_authenticated and _role_name(request.user) in SUBSCRIBER_ROLES
