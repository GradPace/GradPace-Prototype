from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from billing import gateway


class Command(BaseCommand):
    help = (
        'Create the GradPace Membership product and its per-semester price in the '
        'Stripe (test mode) account STRIPE_SECRET_KEY belongs to. Safe to re-run: '
        'does nothing if the price already exists with the configured amount.'
    )

    def handle(self, *args, **options):
        try:
            price_id, created = gateway.ensure_price()
        except gateway.BillingNotConfigured as exc:
            raise CommandError('STRIPE_SECRET_KEY is not set.') from exc

        amount = f'${settings.BILLING_PRICE_CENTS / 100:.2f}'
        if created:
            self.stdout.write(self.style.SUCCESS(f'Created price {price_id} ({amount} / 6 months)'))
        else:
            self.stdout.write(f'Price already set up: {price_id} ({amount} / 6 months)')
