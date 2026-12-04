"""Local development settings."""

import os

from dotenv import load_dotenv

from .base import *

load_dotenv(BASE_DIR / 'config' / 'settings' / '.env.dev')
# Per-developer secrets that must not be committed - gitignored (.env.*).
# Today that's only the Stripe test keys (see backend/docs/billing-api.md).
load_dotenv(BASE_DIR / 'config' / 'settings' / '.env.local')

# Billing is off (endpoints answer 503) until these are set in .env.local.
STRIPE_SECRET_KEY = os.environ.get('STRIPE_SECRET_KEY', '')
STRIPE_WEBHOOK_SECRET = os.environ.get('STRIPE_WEBHOOK_SECRET', '')

DEBUG = True
ALLOWED_HOSTS = ['*']
SECRET_KEY = 'django-insecure-29g0%p31*!h%*7izn$yyh_4uk03r$mg3ez0_1i*hbh+u47x#hp'
# Paired with SECRET_KEY to derive the encrypted fields' key (accounts/fields.py).
SALT_KEY = 'dev-only-salt-not-a-secret'

DATABASES = {
    'default': {
        'ENGINE': 'django.db.backends.sqlite3',
        'NAME': BASE_DIR / 'db.sqlite3',
    }
}

MAILERS = {
    'default': {
        'BACKEND': 'django.core.mail.backends.console.EmailBackend',
    },
}
# The e2e suite (k8s/e2e/backend-pod.yaml) sets EMAIL_FILE_PATH so the emails
# the backend sends - the verification link - land in files its browser test
# can read, instead of only being printed to the pod's log.
if os.environ.get('EMAIL_FILE_PATH'):
    MAILERS = {
        'default': {
            'BACKEND': 'django.core.mail.backends.filebased.EmailBackend',
            'OPTIONS': {'file_path': os.environ['EMAIL_FILE_PATH']},
        },
    }

# accounts.validators.PwnedPasswordValidator - skip the network call locally.
PWNED_PASSWORDS_CHECK_ENABLED = False

# Cloudflare's public "always passes" testing secret - pairs with the testing
# site key in frontend/.env.development. Also what the e2e suite runs with.
# https://developers.cloudflare.com/turnstile/troubleshooting/testing/
TURNSTILE_ENABLED = True
TURNSTILE_SECRET_KEY = '1x0000000000000000000000000000000AA'

# Where accounts.views.PasswordResetRequestView points the reset link. The
# 5173 is Vite's default port
FRONTEND_URL = 'http://localhost:5173'

CORS_ALLOWED_ORIGINS = [
    'http://localhost:5173',
]
