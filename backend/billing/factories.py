import factory

from accounts.factories import UserFactory

from .models import Payment, Subscription


class SubscriptionFactory(factory.django.DjangoModelFactory):
    class Meta:
        model = Subscription

    user = factory.SubFactory(UserFactory)
    stripe_customer_id = factory.Sequence(lambda n: f'cus_test{n}')
    stripe_subscription_id = factory.Sequence(lambda n: f'sub_test{n}')
    status = 'active'


class PaymentFactory(factory.django.DjangoModelFactory):
    class Meta:
        model = Payment

    user = factory.SubFactory(UserFactory)
    stripe_invoice_id = factory.Sequence(lambda n: f'in_test{n}')
    amount_cents = 3000
    currency = 'usd'
    status = Payment.PAID
