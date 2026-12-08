import { describe, expect, it } from 'vitest'
import { ApiError } from './api'
import { formatBillingDate, formatPrice, isSubscriptionRequired } from './billing'

describe('billing api helpers', () => {
  it('recognizes the paywall 403 by its code', () => {
    const paywall = new ApiError(
      403,
      { detail: 'An active subscription is required.', code: 'subscription_required' },
      'x',
    )
    expect(isSubscriptionRequired(paywall)).toBe(true)
  })

  it('leaves every other error alone', () => {
    expect(isSubscriptionRequired(new ApiError(403, { detail: 'Forbidden.' }, 'x'))).toBe(false)
    expect(
      isSubscriptionRequired(new ApiError(401, { code: 'subscription_required' }, 'x')),
    ).toBe(false)
    expect(isSubscriptionRequired(new Error('network'))).toBe(false)
  })

  it('formats whole-dollar prices without cents', () => {
    expect(formatPrice(3000, 'usd')).toBe('$30')
    expect(formatPrice(464, 'usd')).toBe('$4.64')
  })

  it('shows billing dates in Eastern time', () => {
    // Midnight Jan 1 Eastern is still Dec 31 in Pacific time.
    expect(formatBillingDate('2027-01-01T05:00:00Z')).toBe('January 1, 2027')
  })
})
