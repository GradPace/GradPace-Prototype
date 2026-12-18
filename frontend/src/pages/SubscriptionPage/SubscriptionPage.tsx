import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import Navbar from "../../components/Navbar/Navbar";
import { ApiError } from "../../lib/api/api";
import {
  formatBillingDate,
  formatPrice,
  getSubscription,
  listPayments,
  openBillingPortal,
  startCheckout,
  type Payment,
  type SubscriptionStatus,
} from "../../lib/api/billing";
import { redirectTo } from "../../lib/redirect";

// After Stripe sends the user back (?checkout=success), the subscription only
// turns active once Stripe's webhook reaches the backend - usually a second or
// two. Check again this often, this many times, before giving up.
export const ACTIVATION_POLL_MS = 2000;
export const ACTIVATION_POLL_TRIES = 10;

// The `detail` of an error response - the backend's own message.
function errorDetail(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    if (err.status === 503) {
      return "Subscriptions aren't available right now. Please try again later.";
    }
    const data = err.data as { detail?: unknown } | null;
    if (typeof data?.detail === "string") return data.detail;
  }
  return fallback;
}

export default function SubscriptionPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  // Set by Stripe when it sends the user back: "success" or "cancel".
  const checkout = searchParams.get("checkout");

  const [subscription, setSubscription] = useState<SubscriptionStatus | null>(
    null,
  );
  const [loadError, setLoadError] = useState<string | null>(null);
  // Back from a successful checkout, waiting for the webhook.
  const [activating, setActivating] = useState(checkout === "success");
  const [payments, setPayments] = useState<Payment[]>([]);
  const [redirecting, setRedirecting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let tries = 0;

    async function load() {
      try {
        const status = await getSubscription();
        if (cancelled) return;
        setSubscription(status);
        tries += 1;
        if (
          checkout === "success" &&
          !status.active &&
          tries < ACTIVATION_POLL_TRIES
        ) {
          timer = setTimeout(load, ACTIVATION_POLL_MS);
        } else {
          setActivating(false);
        }
      } catch (err) {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 401) {
          navigate("/login", { replace: true });
          return;
        }
        setLoadError(errorDetail(err, "Could not load your subscription."));
        setActivating(false);
      }
    }

    load();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [checkout, navigate]);

  const hasBillingAccount = subscription?.has_billing_account ?? false;
  const active = subscription?.active ?? false;
  useEffect(() => {
    if (!hasBillingAccount) return;
    listPayments()
      .then(setPayments)
      .catch(() => setPayments([])); // the history is extra - don't block the page
  }, [hasBillingAccount, active]);

  // Sends the browser to a Stripe page (checkout, or billing management).
  async function goToStripe(getUrl: () => Promise<string>, fallback: string) {
    setRedirecting(true);
    setActionError(null);
    try {
      redirectTo(await getUrl());
    } catch (err) {
      setRedirecting(false);
      if (err instanceof ApiError && err.status === 401) {
        navigate("/login", { replace: true });
      } else {
        setActionError(errorDetail(err, fallback));
      }
    }
  }

  const subscribe = () =>
    goToStripe(startCheckout, "Could not start checkout. Please try again.");
  const manageBilling = () =>
    goToStripe(
      openBillingPortal,
      "Could not open billing. Please try again.",
    );

  return (
    <div className="min-h-screen bg-canvas font-sans text-ink">
      <Navbar />

      <main className="mx-auto max-w-4xl px-8 pt-2 pb-12">
        <div className="mb-8">
          <h1 className="text-3xl font-semibold text-ink">Subscription</h1>
          <p className="mt-1 text-sm text-slate">
            One GradPace membership for students and alumni.
          </p>
        </div>

        <p className="mb-6 rounded-2xl border border-line bg-surface px-4 py-3 text-sm text-slate">
          <span className="font-medium text-ink">Test mode:</span> no real
          charges. Pay with card{" "}
          <span className="font-mono">4242 4242 4242 4242</span>, any future
          expiry date and any CVC.
        </p>

        {checkout === "cancel" && (
          <p className="mb-6 text-sm text-slate">
            Checkout canceled. You weren't charged.
          </p>
        )}

        {loadError && <p className="text-sm text-pink">{loadError}</p>}
        {!subscription && !loadError && (
          <p className="text-sm text-slate">Loading...</p>
        )}

        {subscription && (
          <>
            <MembershipCard
              subscription={subscription}
              activating={activating}
              stillProcessing={checkout === "success" && !activating}
              redirecting={redirecting}
              onSubscribe={subscribe}
              onManageBilling={manageBilling}
            />
            {actionError && (
              <p className="mt-4 text-sm text-pink">{actionError}</p>
            )}

            <HowBillingWorks subscription={subscription} />

            {payments.length > 0 && <PaymentHistory payments={payments} />}
          </>
        )}
      </main>
    </div>
  );
}

// The membership and what the user can do with it, depending on its state.
function MembershipCard({
  subscription,
  activating,
  stillProcessing,
  redirecting,
  onSubscribe,
  onManageBilling,
}: {
  subscription: SubscriptionStatus;
  activating: boolean;
  stillProcessing: boolean;
  redirecting: boolean;
  onSubscribe: () => void;
  onManageBilling: () => void;
}) {
  const price = formatPrice(subscription.price_cents, subscription.currency);
  const periodEnd = formatBillingDate(
    subscription.current_period_end ?? subscription.next_billing_date,
  );
  const needsNewCard = ["past_due", "unpaid"].includes(subscription.status);

  let badge: string | null = null;
  let message: string;
  let action: "subscribe" | "manage" | null;
  if (subscription.active) {
    badge = "Active";
    message = subscription.cancel_at_period_end
      ? `Your membership ends on ${periodEnd}. It won't renew.`
      : `Renews on ${periodEnd} for ${price}.`;
    action = "manage";
  } else if (activating) {
    message = "Payment received. Activating your membership...";
    action = null;
  } else if (stillProcessing) {
    // Don't offer Subscribe again: that would charge them a second time.
    message =
      "Your payment is still being processed. Refresh this page in a minute - there's no need to pay again.";
    action = null;
  } else if (needsNewCard) {
    message =
      "Your last payment didn't go through. Update your card to keep your membership.";
    action = subscription.has_billing_account ? "manage" : null;
  } else {
    message = `Full access to the Events page: upcoming career events in Hampton Roads, an event picked for you, and answers to your questions about each one.`;
    action = "subscribe";
  }

  return (
    <div className="flex flex-col justify-between rounded-2xl border border-line bg-surface p-6">
      <div>
        <span className="inline-block rounded bg-blue/10 px-2.5 py-1 text-xs font-medium text-blue">
          {badge ?? "Students and alumni"}
        </span>
        <h2 className="mt-4 text-xl font-semibold text-ink">
          GradPace Membership
        </h2>
        <p className="mt-2 text-3xl font-bold text-ink">
          {price}{" "}
          <span className="text-sm font-normal text-slate">/ semester</span>
        </p>
        <p className="mt-3 text-sm text-slate">{message}</p>
      </div>

      {action && (
        <button
          type="button"
          onClick={action === "subscribe" ? onSubscribe : onManageBilling}
          disabled={redirecting}
          className="mt-6 w-full rounded-md bg-blue px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-blue/90 disabled:opacity-60"
        >
          {redirecting
            ? "Opening Stripe..."
            : action === "subscribe"
              ? "Subscribe"
              : "Manage billing"}
        </button>
      )}
    </div>
  );
}

function HowBillingWorks({
  subscription,
}: {
  subscription: SubscriptionStatus;
}) {
  const price = formatPrice(subscription.price_cents, subscription.currency);
  return (
    <div className="mt-10 rounded-2xl border border-line bg-surface p-6">
      <h2 className="text-lg font-semibold text-ink">How billing works</h2>
      <p className="mt-2 text-sm leading-relaxed text-slate">
        Membership is {price} per semester, the same for students and alumni.
        Everyone is billed on the same two dates: January 1 for Spring and July
        1 for Fall. If you join partway through a semester, your first charge
        covers only the rest of that semester. The next billing date is{" "}
        <span className="font-medium text-ink">
          {formatBillingDate(subscription.next_billing_date)}
        </span>
        .
      </p>
      <p className="mt-2 text-sm leading-relaxed text-slate">
        You can cancel any time from Manage billing. You keep access until the
        end of the semester you paid for.
      </p>
    </div>
  );
}

// Table cells styled like the admin dashboard's (AdminDashboardPage/ui.tsx).
const TH =
  "border-b border-line px-3 py-2 text-xs font-medium tracking-wide text-slate uppercase";
const TD = "border-b border-line px-3 py-3 text-ink";

function PaymentHistory({ payments }: { payments: Payment[] }) {
  return (
    <div className="mt-10">
      <h2 className="text-lg font-semibold text-ink">Payment history</h2>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr>
              <th className={TH}>Date</th>
              <th className={TH}>Covers</th>
              <th className={TH}>Amount</th>
              <th className={TH}>Status</th>
              <th className={TH}>Receipt</th>
            </tr>
          </thead>
          <tbody>
            {payments.map((payment) => (
              <tr key={payment.id}>
                <td className={TD}>
                  {formatBillingDate(payment.created_at)}
                </td>
                <td className={TD}>
                  {payment.period_start && payment.period_end
                    ? `${formatBillingDate(payment.period_start)} - ${formatBillingDate(payment.period_end)}`
                    : "-"}
                </td>
                <td className={TD}>
                  {formatPrice(payment.amount_cents, payment.currency)}
                </td>
                <td className={TD}>
                  {payment.status === "paid" ? "Paid" : "Failed"}
                </td>
                <td className={TD}>
                  {payment.hosted_invoice_url ? (
                    <a
                      href={payment.hosted_invoice_url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-blue underline"
                    >
                      View
                    </a>
                  ) : (
                    "-"
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
