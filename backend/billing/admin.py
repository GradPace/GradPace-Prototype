from django.contrib import admin

from .models import Payment, Subscription


@admin.register(Subscription)
class SubscriptionAdmin(admin.ModelAdmin):
    """Read-mostly: these rows mirror Stripe (billing/sync.py), so edits here
    would be overwritten by the next webhook."""

    list_display = ['user', 'status', 'current_period_end', 'cancel_at_period_end']
    list_filter = ['status', 'cancel_at_period_end']
    search_fields = ['user__email', 'stripe_customer_id', 'stripe_subscription_id']
    readonly_fields = ['created_at', 'updated_at']


@admin.register(Payment)
class PaymentAdmin(admin.ModelAdmin):
    list_display = ['user', 'amount_cents', 'currency', 'status', 'created_at']
    list_filter = ['status']
    search_fields = ['user__email', 'stripe_invoice_id']
    readonly_fields = ['created_at']
