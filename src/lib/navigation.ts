/** Leaves the app for another site, such as Stripe Checkout. A seam for tests: jsdom can't navigate. */
export function leaveTo(url: string): void {
  window.location.assign(url);
}
