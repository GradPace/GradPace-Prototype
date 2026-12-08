from types import SimpleNamespace
from unittest import mock

import pytest
from django.core.management import CommandError, call_command

from .. import gateway


@pytest.fixture
def stripe_v1():
    fake = mock.MagicMock()
    with mock.patch.object(gateway, '_client', return_value=fake):
        yield fake.v1


def test_creates_product_and_price(stripe_v1):
    stripe_v1.prices.list.return_value = SimpleNamespace(data=[])
    stripe_v1.products.create.return_value = SimpleNamespace(id='prod_1')
    stripe_v1.prices.create.return_value = SimpleNamespace(id='price_1')

    call_command('setup_stripe')

    params = stripe_v1.prices.create.call_args.kwargs['params']
    assert params['product'] == 'prod_1'
    assert params['unit_amount'] == 3000
    assert params['recurring'] == {'interval': 'month', 'interval_count': 6}
    assert params['lookup_key'] == 'gradpace_semester'


def test_existing_price_is_left_alone(stripe_v1):
    stripe_v1.prices.list.return_value = SimpleNamespace(
        data=[SimpleNamespace(id='price_1', unit_amount=3000, product='prod_1')]
    )
    call_command('setup_stripe')
    stripe_v1.prices.create.assert_not_called()
    stripe_v1.products.create.assert_not_called()


def test_changed_amount_makes_new_price_on_same_product(stripe_v1, settings):
    settings.BILLING_PRICE_CENTS = 3500
    stripe_v1.prices.list.return_value = SimpleNamespace(
        data=[SimpleNamespace(id='price_1', unit_amount=3000, product='prod_1')]
    )
    stripe_v1.prices.create.return_value = SimpleNamespace(id='price_2')
    call_command('setup_stripe')
    params = stripe_v1.prices.create.call_args.kwargs['params']
    assert params['product'] == 'prod_1'
    assert params['unit_amount'] == 3500
    assert params['transfer_lookup_key'] is True


def test_without_key(settings):
    settings.STRIPE_SECRET_KEY = ''
    with pytest.raises(CommandError):
        call_command('setup_stripe')
