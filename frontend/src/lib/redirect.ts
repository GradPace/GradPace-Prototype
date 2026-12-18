// Leaves the app for another site (Stripe's checkout and billing pages).
// Its own module so tests can mock it: jsdom can't navigate, and
// window.location can't be stubbed there.
export function redirectTo(url: string) {
  window.location.assign(url)
}
