import { ApiError, apiFetch, apiGet } from './api'

// The subscription endpoints (backend/billing/views.py). Payments are
// simulated: Stripe runs in test mode, so only test cards work and no real
// money moves.

// GET /api/billing/subscription/ - always 200 for a logged-in user.
export interface SubscriptionStatus {
  // 'none' if they never subscribed, otherwise Stripe's status: 'active',
  // 'past_due', 'canceled', 'incomplete', ...
  status: string
  // Paid up. Use this rather than reading `status`.
  active: boolean
  // The next renewal - or, when cancel_at_period_end, when access ends.
  current_period_end: string | null
  cancel_at_period_end: boolean
  // Whether openBillingPortal() has a Stripe customer to open.
  has_billing_account: boolean
  current_term: string
  next_billing_date: string
  price_cents: number
  currency: string
}

// One (simulated) charge. GET /api/billing/payments/.
export interface Payment {
  id: string
  amount_cents: number
  currency: string
  status: 'paid' | 'failed'
  period_start: string | null
  period_end: string | null
  hosted_invoice_url: string
  created_at: string
}

interface Page<T> {
  count: number
  next: string | null
  previous: string | null
  results: T[]
}

export function getSubscription(): Promise<SubscriptionStatus> {
  return apiGet<SubscriptionStatus>('/api/billing/subscription/')
}

// The URL of Stripe's checkout page - send the browser there. Stripe sends it
// back to /subscription?checkout=success (or =cancel).
export async function startCheckout(): Promise<string> {
  const { url } = await apiFetch<{ url: string }>('/api/billing/checkout/', undefined, true)
  return url
}

// The URL of Stripe's billing page (cancel, change card, invoices). It links
// back to /subscription.
export async function openBillingPortal(): Promise<string> {
  const { url } = await apiFetch<{ url: string }>('/api/billing/portal/', undefined, true)
  return url
}

// The newest 50 charges - plenty at two a year.
export async function listPayments(): Promise<Payment[]> {
  const page = await apiGet<Page<Payment>>('/api/billing/payments/')
  return page.results
}

// The `code` a paid feature's endpoints send with their 403 when the user
// has no active subscription (backend/billing/permissions.py).
export const SUBSCRIPTION_REQUIRED = 'subscription_required'

export function isSubscriptionRequired(err: unknown): boolean {
  if (!(err instanceof ApiError) || err.status !== 403) return false
  const data = err.data as { code?: unknown } | null
  return data?.code === SUBSCRIPTION_REQUIRED
}

// "$30" for whole dollars, "$4.64" otherwise.
export function formatPrice(cents: number, currency: string): string {
  const digits = cents % 100 === 0 ? 0 : 2
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: currency.toUpperCase(),
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(cents / 100)
}

// Billing dates are midnight Eastern (backend BILLING_TERMS in TIME_ZONE), so
// show them in Eastern time - in the user's own zone Jan 1 could read Dec 31.
export function formatBillingDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'America/New_York',
  })
}
