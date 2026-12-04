# GradPace Subscriptions - Local Demo Guide

What this shows: a student subscribes to GradPace for $30 per semester using
a fake test card, and the app records the payment. Nothing is real money -
everything runs in the team's Stripe test sandbox ("GradPace sandbox").

Run all commands from the `GradPace-Prototype` folder unless a step says
`cd backend`.

## Part 1 - One-time setup

1. **Accept the Stripe invite.**
   Check your email for the invite to the GradPace Stripe account, accept
   it, and create your own Stripe login.

2. **Copy the Stripe secret key.**
   In the Stripe dashboard, switch to the "GradPace sandbox" (account picker,
   top left). Go to **Developers > API keys** and reveal the **Secret key**. It
   starts with `sk_test_`. Keep it private - don't post it or commit it.

3. **Create the key file.**
   Create a new file at:

   ```
   backend/config/settings/.env.local
   ```

   with these two lines (paste your key on the first one):

   ```
   STRIPE_SECRET_KEY=sk_test_...
   STRIPE_WEBHOOK_SECRET=
   ```

   Leave the second line empty for now. Git ignores this file.

4. **Install the Stripe CLI.**
   Download the Windows .zip from
   <https://github.com/stripe/stripe-cli/releases> and unzip it.
   Move `stripe.exe` into a folder that's already on your PATH. If you have
   uv installed, this works:

   ```powershell
   Move-Item "$env:USERPROFILE\Downloads\stripe.exe" "$env:USERPROFILE\.local\bin\"
   ```

   (That's a PowerShell command. Change the first path if `stripe.exe` ended
   up in a subfolder.) Open a NEW terminal and check:

   ```
   stripe --version
   ```

   (Mac: `brew install stripe/stripe-cli/stripe`)

5. **Log the Stripe CLI in.**

   ```
   stripe login
   ```

   Press Enter, approve in the browser, and choose "GradPace sandbox".
   It should say: `The Stripe CLI is authorized for GradPace sandbox.`

6. **Get your webhook secret.**

   ```
   stripe listen --forward-to localhost:8000/api/billing/webhook/ --all-snapshot
   ```

   It prints `Your webhook signing secret is whsec_...`. Copy that value
   onto the second line of `.env.local`:

   ```
   STRIPE_WEBHOOK_SECRET=whsec_...
   ```

   Save the file, then press Ctrl+C. This secret stays the same every time
   you run the command on your computer.

> Do NOT run `manage.py setup_stripe` - the $30 price already exists in the
> sandbox.

## Part 2 - Run the demo

You need two terminals: Terminal 1 for the Stripe listener, Terminal 2 for
everything else. Docker Desktop must be open and running.

1. **Terminal 1** - start the Stripe listener and leave it open:

   ```
   stripe listen --forward-to localhost:8000/api/billing/webhook/ --all-snapshot
   ```

   Wait for `Ready!`. **THIS MUST BE RUNNING BEFORE YOU PAY**, or the app never
   finds out about the payment.

2. **Terminal 2** - start the app:

   ```
   docker compose -f docker-compose.dev.yml up -d
   ```

   First start takes a few minutes. It's ready when this page loads:
   <http://localhost:8000/api/docs/>

3. Sign up as a student at <http://localhost:5173>

4. Get a login token for that student (put in your email):

   ```
   cd backend
   uv run manage.py shell -c "from accounts.models import CustomUser; from rest_framework_simplejwt.tokens import RefreshToken; print(RefreshToken.for_user(CustomUser.objects.get(email='student1@example.com')).access_token)"
   ```

   It prints a long token starting with `eyJ`. It lasts 60 minutes.

5. Open <http://localhost:8000/api/docs/> and click **Authorize** (top right).
   Paste the token, click **Authorize**, then **Close**.

6. **Show the "before" state.**
   Under "billing", open **GET /api/billing/subscription/ > Try it out >
   Execute**. It shows `"status": "none"` and `"active": false`.

7. **Start checkout.**
   Open **POST /api/billing/checkout/ > Try it out > Execute**. Copy the `"url"`
   from the response and open it in your browser. This is Stripe's payment
   page.

8. **Pay with the test card:**

   | Field | Value |
   |---|---|
   | Card number | `4242 4242 4242 4242` |
   | Expiry | any future date, e.g. `12/34` |
   | CVC | any 3 digits, e.g. `123` |
   | ZIP | any, e.g. `23529` |

   After paying, Stripe sends you to a localhost:5173 page that isn't built
   yet. That's expected.

9. Look at Terminal 1. Several events show up ending in `[200]`. That's Stripe
   telling the app the payment went through.

10. **Show the "after" state.**
    Run **GET /api/billing/subscription/** again. It now shows `"active": true`
    and renews January 1 (the next semester billing date).

11. **Show the payment.**
    Run **GET /api/billing/payments/**. It lists one paid charge. It's less than
    $30 because joining mid-semester only pays for the rest of the current
    semester. The full $30 is charged on each billing date (Jan 1 / Jul 1).
