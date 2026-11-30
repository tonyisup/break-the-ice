import Stripe from "stripe";

// Stripe for the credit packs. Only actions in the Node runtime ("use node") import this file.
// The SDK pins its own API version (2026-11-18.endive), which has managed_payments.

export function stripeClient(): Stripe {
  const key = process.env.STRIPE_SECRET_KEY?.trim();
  if (!key) throw new Error("STRIPE_SECRET_KEY is not set");
  return new Stripe(key);
}

function idOf(value: string | { id: string } | null | undefined): string | undefined {
  if (!value) return undefined;
  return typeof value === "string" ? value : value.id;
}

/**
 * The fields of a Checkout Session that internal/credits.ts:applyCheckoutSession reads. When
 * Stripe showed the buyer their own currency, the session's amounts are in that currency and the
 * price's own are under currency_conversion: the subtotal and currency the pack is checked
 * against come from there. The total stays in the currency the buyer paid in, like refunds.
 */
export function sessionFields(session: Stripe.Checkout.Session) {
  const converted = session.currency_conversion ?? undefined;
  return {
    id: session.id,
    paymentStatus: session.payment_status,
    paymentIntentId: idOf(session.payment_intent),
    clientReferenceId: session.client_reference_id ?? undefined,
    packId: session.metadata?.packId,
    amountSubtotal: (converted ? converted.amount_subtotal : session.amount_subtotal) ?? undefined,
    amountTotal: session.amount_total ?? undefined,
    currency: (converted ? converted.source_currency : session.currency) ?? undefined,
  };
}

/** The payment intent a charge or dispute belongs to. */
export function paymentIntentOf(object: { payment_intent?: string | { id: string } | null }): string | undefined {
  return idOf(object.payment_intent);
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1"]);

/**
 * Where Stripe sends people back to: the page's own origin when it is the app's
 * (NEXT_PUBLIC_APP_URL, breaktheiceberg.com) or a local dev server, otherwise the app's.
 */
export function returnOrigin(pageOrigin: string | undefined): string {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL?.trim() || "https://breaktheiceberg.com";
  const app = new URL(appUrl).origin;
  if (!pageOrigin) return app;
  try {
    const page = new URL(pageOrigin);
    const allowed =
      page.origin === app ||
      page.hostname === "breaktheiceberg.com" ||
      page.hostname === "www.breaktheiceberg.com" ||
      (LOCAL_HOSTS.has(page.hostname) && page.protocol === "http:");
    return allowed ? page.origin : app;
  } catch {
    return app;
  }
}

/** A path on this site to come back to, or "/" for anything else. */
export function safeReturnPath(path: string | undefined): string {
  if (!path || !path.startsWith("/") || path.startsWith("//") || path.includes("\\")) return "/";
  return path.slice(0, 500);
}
