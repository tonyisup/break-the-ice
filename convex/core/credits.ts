"use node";

import { ConvexError, v } from "convex/values";
import { action } from "../_generated/server.js";
import { api, internal } from "../_generated/api.js";
import { ERROR_CODES, ERROR_MESSAGES } from "../constants.js";
import { packSurface } from "../lib/credits.js";
import { PACK_OFFER } from "../lib/packOffer.js";
import { returnOrigin, safeReturnPath, sessionFields, stripeClient } from "../lib/stripe.js";

// Buying a pack of AI credits (lib/credits.ts) with Stripe Checkout, Stripe Managed Payments
// as merchant of record:
//
//   Buy ─► startCheckout ─► Stripe Checkout ─► /credits?session_id=… ─► confirmCheckout ─┐
//                                  │                                                     ▼
//                                  └─ signed event ─► /stripe-webhook ─► internal/credits.ts
//
// Whichever of the webhook and confirmCheckout arrives first grants the credits.

function checkoutUnavailable() {
  return new ConvexError({ code: ERROR_CODES.CHECKOUT_UNAVAILABLE, message: ERROR_MESSAGES.CHECKOUT_UNAVAILABLE });
}

/** Opens a Stripe Checkout for one pack and returns its URL. Signed-in people only. */
export const startCheckout = action({
  args: {
    surface: v.optional(packSurface),
    // window.location.origin, so a dev server gets people back to itself (lib/stripe.ts).
    origin: v.optional(v.string()),
    // Where to go back to if they cancel.
    returnPath: v.optional(v.string()),
  },
  returns: v.object({ url: v.string() }),
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Sign in to buy credits.");
    if (process.env.PACKS_ENABLED !== "true") throw checkoutUnavailable();
    const priceId = process.env.STRIPE_PRICE_ID?.trim();
    if (!priceId) {
      console.error("STRIPE_PRICE_ID is not set, so checkout can't open");
      throw checkoutUnavailable();
    }
    const user = await ctx.runQuery(api.core.users.getCurrentUser, {});
    if (!user) throw new Error("Sign in to buy credits.");

    await ctx.runMutation(internal.internal.credits.consumeCheckoutLimit, { name: "startCheckout", userId: user._id });

    const metadata = {
      userId: user._id as string,
      packId: PACK_OFFER.id,
      ...(args.surface ? { surface: args.surface } : {}),
    };
    try {
      // Inside the try: a malformed NEXT_PUBLIC_APP_URL throws here.
      const origin = returnOrigin(args.origin);
      const session = await stripeClient().checkout.sessions.create({
        mode: "payment",
        line_items: [{ price: priceId, quantity: 1 }],
        client_reference_id: user._id,
        metadata,
        payment_intent_data: { metadata },
        ...(identity.email ? { customer_email: identity.email } : {}),
        success_url: `${origin}/credits?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${origin}${safeReturnPath(args.returnPath)}`,
        // Stripe is merchant of record: it works out and remits sales tax and VAT.
        managed_payments: { enabled: true },
      });
      if (!session.url) throw new Error(`Checkout Session ${session.id} has no URL`);
      return { url: session.url };
    } catch (error) {
      console.error("Couldn't create a Stripe Checkout Session", error);
      throw checkoutUnavailable();
    }
  },
});

const confirmOutcome = v.union(
  v.literal("granted"),
  v.literal("already_applied"),
  v.literal("unpaid"),
  v.literal("needs_review"),
  v.literal("not_found"),
);

/**
 * The /credits page's check on return from Stripe: asks Stripe for the session and grants it
 * through the same mutation as the webhook, so credits arrive even when the webhook doesn't.
 * `late` is the page's second check, a minute on: still no payment then is logged.
 */
export const confirmCheckout = action({
  args: { sessionId: v.string(), late: v.optional(v.boolean()) },
  returns: confirmOutcome,
  handler: async (ctx, args): Promise<typeof confirmOutcome.type> => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Sign in to see your credits.");
    const user = await ctx.runQuery(api.core.users.getCurrentUser, {});
    if (!user || !args.sessionId.startsWith("cs_")) return "not_found";

    await ctx.runMutation(internal.internal.credits.consumeCheckoutLimit, { name: "confirmCheckout", userId: user._id });

    let session;
    try {
      session = await stripeClient().checkout.sessions.retrieve(args.sessionId);
    } catch (error) {
      console.error(`Couldn't look up Stripe session ${args.sessionId} on return`, error);
      return "not_found";
    }
    // Only the buyer can apply their session.
    if (session.client_reference_id !== user._id) return "not_found";

    const outcome = await ctx.runMutation(internal.internal.credits.applyCheckoutSession, {
      session: sessionFields(session),
    });
    if (outcome === "granted") {
      console.warn(`Credits for Stripe session ${session.id} were granted by the return check, not the webhook. Check the webhook if this repeats.`);
    } else if (args.late && outcome === "unpaid") {
      console.error(`Stripe session ${session.id} is still unpaid a minute after the buyer returned.`);
    }
    // Only a webhook delivery carries an event id, so this check is never a repeated event.
    return outcome === "duplicate_event" ? "already_applied" : outcome;
  },
});
