from django.urls import path

from . import views

app_name = 'billing'

urlpatterns = [
    path('subscription/', views.SubscriptionView.as_view(), name='subscription'),
    path('checkout/', views.CheckoutView.as_view(), name='checkout'),
    path('portal/', views.PortalView.as_view(), name='portal'),
    path('payments/', views.PaymentListView.as_view(), name='payments'),
    path('webhook/', views.stripe_webhook, name='webhook'),
]
