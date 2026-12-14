"use node";

import Stripe from "stripe";
import { v } from "convex/values";
import { internalAction, type ActionCtx } from "../_generated/server.js";
import { internal } from "../_generated/api.js";
import { paymentIntentOf, sessionFields, stripeClient } from "../lib/stripe.js";
import { PACK_OFFER } from "../lib/packOffer.js";

// A refund or dispute may beat checkout. Only create a pending purchase if the intent
// carries the pack marker set by startCheckout. Let lookup failures reach the retry path.
async function isPackPayment(ctx: ActionCtx, paymentIntentId: string): Promise<boolean> {
  if (await ctx.runQuery(internal.internal.credits.hasPurchase, { paymentIntentId })) return true;
  const intent = await stripeClient().paymentIntents.retrieve(paymentIntentId);
  return intent.metadata.packId === PACK_OFFER.id;
}

/**
 * Checks a Stripe webhook's signature against STRIPE_WEBHOOK_SECRET and applies the event
 * (internal/credits.ts). Returns the HTTP status for Stripe: 400 for a bad signature, 500 when
 * applying failed so Stripe sends it again, 200 otherwise (also for events it doesn't use).
 */
export const handle = internalAction({
  args: { payload: v.string(), signature: v.string() },
  returns: v.number(),
  handler: async (ctx, args): Promise<number> => {
    const secret = process.env.STRIPE_WEBHOOK_SECRET?.trim();
    if (!secret) {
      console.error("STRIPE_WEBHOOK_SECRET is not set; Stripe events are refused");
      return 500;
    }
    let event: Stripe.Event;
    try {
      event = Stripe.webhooks.constructEvent(args.payload, args.signature, secret);
    } catch (error) {
      console.error("A Stripe webhook failed its signature check", error);
      return 400;
    }

    try {
      switch (event.type) {
        case "checkout.session.completed":
        case "checkout.session.async_payment_succeeded":
          await ctx.runMutation(internal.internal.credits.applyCheckoutSession, {
            eventId: event.id,
            eventType: event.type,
            session: sessionFields(event.data.object),
          });
          break;
        case "charge.refunded": {
          const charge = event.data.object;
          const paymentIntentId = paymentIntentOf(charge);
          if (!paymentIntentId || !(await isPackPayment(ctx, paymentIntentId))) break;
          await ctx.runMutation(internal.internal.credits.applyChargeRefunded, {
            eventId: event.id,
            paymentIntentId,
            amountCharged: charge.amount,
            amountRefunded: charge.amount_refunded,
          });
          break;
        }
        case "charge.dispute.created":
        case "charge.dispute.closed": {
          const dispute = event.data.object;
          const paymentIntentId = paymentIntentOf(dispute);
          if (!paymentIntentId || !(await isPackPayment(ctx, paymentIntentId))) break;
          await ctx.runMutation(internal.internal.credits.applyDispute, {
            eventId: event.id,
            paymentIntentId,
            disputeId: dispute.id,
            disputeStatus: dispute.status,
          });
          break;
        }
        default:
          break;
      }
      return 200;
    } catch (error) {
      console.error(`Failed to apply Stripe event ${event.id} (${event.type})`, error);
      return 500;
    }
  },
});
