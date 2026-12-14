import { ConvexError, v } from "convex/values";
import { defineRateLimits } from "convex-helpers/server/rateLimit";
import { ERROR_CODES, ERROR_MESSAGES } from "../constants.js";
import { internalMutation, internalQuery, type MutationCtx, type QueryCtx } from "../_generated/server.js";
import type { Doc, Id } from "../_generated/dataModel.js";
import { changeCredits } from "../lib/aiUsage.js";
import {
  PACK_CURRENCY,
  PACK_PRICE_CENTS,
  creditPurchaseStatus as creditPurchaseStatusValidator,
  refundedCredits,
  type DisputeOutcome,
  type CreditLedgerReason,
  type CreditPurchaseStatus,
} from "../lib/credits.js";
import { PACK_OFFER } from "../lib/packOffer.js";

// Applies Stripe payments, refunds and disputes to credit balances. Both the webhook
// (http.ts) and the check the /credits page makes on return (core/credits.ts) come through
// here, so whichever arrives first grants the credits and the other changes nothing.
//
// Every change works the same way: update what is known about the purchase, work out what
// it should now be worth to the person (purchaseWorth), and apply the difference.
//
//   checkout paid ─► amount, currency, pack and person check out? ─ no ─► needs_review, 0 credits
//                                │ yes
//                                ▼
//   worth = credits − refunded share, or 0 while disputed (open or lost)
//   refund, dispute, dispute won ─► same rule ─► balance += worth − applied so far

type Purchase = Doc<"creditPurchases">;

// Opening checkout must never use up the return page's two checks per purchase.
const { rateLimit } = defineRateLimits({
  startCheckout: { kind: "token bucket", rate: 5, period: 60_000, capacity: 5 },
  confirmCheckout: { kind: "token bucket", rate: 10, period: 60_000, capacity: 10 },
});

export const consumeCheckoutLimit = internalMutation({
  args: { name: v.union(v.literal("startCheckout"), v.literal("confirmCheckout")), userId: v.id("users") },
  returns: v.null(),
  handler: async (ctx, { name, userId }) => {
    const { ok, retryAt } = await rateLimit(ctx, { name, key: userId });
    if (!ok) throw new ConvexError({
      code: ERROR_CODES.CHECKOUT_RATE_LIMITED,
      message: ERROR_MESSAGES.CHECKOUT_RATE_LIMITED,
      retryAt,
    });
    return null;
  },
});

/** What a purchase should have added to the person's balance, given what is known of it. */
export function purchaseWorth(purchase: Pick<Purchase, "paidAt" | "status" | "credits" | "amountRefunded" | "amountCharged" | "disputeStatus" | "userId">): number {
  if (!purchase.paidAt || purchase.status === "needs_review" || !purchase.userId) return 0;
  if (purchase.disputeStatus === "open" || purchase.disputeStatus === "lost") return 0;
  const charged = purchase.amountCharged ?? 0;
  return Math.max(0, purchase.credits - refundedCredits(purchase.credits, purchase.amountRefunded ?? 0, charged));
}

function statusOf(purchase: Pick<Purchase, "paidAt" | "status" | "credits" | "amountRefunded" | "amountCharged" | "disputeStatus">): CreditPurchaseStatus {
  const charged = purchase.amountCharged ?? 0;
  // A payment refunded in full is settled, also one that was waiting for review.
  if (charged > 0 && (purchase.amountRefunded ?? 0) >= charged) return "refunded";
  if (purchase.status === "needs_review") return "needs_review";
  if (purchase.disputeStatus === "open" || purchase.disputeStatus === "lost") return "disputed";
  return purchase.paidAt ? "paid" : "pending";
}

/**
 * Brings the person's balance in line with what the purchase is now worth and saves the
 * purchase. Taking back more than the person has left takes what is there, logs the rest and
 * waives it (creditsWaived), so a later event on this purchase never takes it from credits
 * bought since. Giving credits back first cancels what was waived: only what was actually
 * taken comes back.
 */
async function settle(ctx: MutationCtx, purchase: Purchase, reason: CreditLedgerReason): Promise<Purchase> {
  const worth = purchaseWorth(purchase);
  let applied = purchase.creditsApplied;
  let waived = purchase.creditsWaived ?? 0;
  let wanted = worth - (applied - waived);
  if (wanted > 0 && waived > 0) {
    const unwaived = Math.min(waived, wanted);
    waived -= unwaived;
    wanted -= unwaived;
  }
  if (purchase.userId && wanted !== 0) {
    const changed = await changeCredits(ctx, purchase.userId, wanted, reason, purchase._id);
    if (changed !== wanted) {
      console.error(
        `Credit purchase ${purchase._id}: wanted to change the balance by ${wanted} for ${reason}, changed it by ${changed}; the person had already spent the rest, which is waived.`,
      );
      waived += changed - wanted;
    }
    applied += changed;
  }
  const next = {
    ...purchase,
    creditsApplied: applied,
    ...(waived > 0 || purchase.creditsWaived !== undefined ? { creditsWaived: waived } : {}),
    status: statusOf(purchase),
    updatedAt: Date.now(),
  };
  const { _id, _creationTime, ...fields } = next;
  await ctx.db.replace(_id, fields);
  return next;
}

/** Records a webhook event, or says it was already handled. */
async function firstDelivery(ctx: MutationCtx, eventId: string | undefined, type: string): Promise<boolean> {
  if (!eventId) return true;
  const seen = await ctx.db
    .query("stripeEvents")
    .withIndex("by_eventId", (q) => q.eq("eventId", eventId))
    .unique();
  if (seen) return false;
  await ctx.db.insert("stripeEvents", { eventId, type, handledAt: Date.now() });
  return true;
}

async function byPaymentIntent(ctx: QueryCtx, paymentIntentId: string): Promise<Purchase | null> {
  return await ctx.db
    .query("creditPurchases")
    .withIndex("by_stripePaymentIntentId", (q) => q.eq("stripePaymentIntentId", paymentIntentId))
    .first();
}

export const hasPurchase = internalQuery({
  args: { paymentIntentId: v.string() },
  returns: v.boolean(),
  handler: async (ctx, { paymentIntentId }) => !!(await byPaymentIntent(ctx, paymentIntentId)),
});

/** The purchase a charge event is about, made as a `pending` row if the payment hasn't arrived yet. */
async function purchaseForCharge(ctx: MutationCtx, paymentIntentId: string): Promise<Purchase> {
  const found = await byPaymentIntent(ctx, paymentIntentId);
  if (found) return found;
  const now = Date.now();
  const id = await ctx.db.insert("creditPurchases", {
    stripePaymentIntentId: paymentIntentId,
    status: "pending",
    credits: 0,
    creditsApplied: 0,
    createdAt: now,
    updatedAt: now,
  });
  return (await ctx.db.get(id))!;
}

const sessionFields = v.object({
  id: v.string(),
  // Stripe's payment_status: "paid", "unpaid" or "no_payment_required".
  paymentStatus: v.string(),
  paymentIntentId: v.optional(v.string()),
  // client_reference_id: the buyer's users id, set by startCheckout.
  clientReferenceId: v.optional(v.string()),
  packId: v.optional(v.string()),
  amountSubtotal: v.optional(v.number()),
  amountTotal: v.optional(v.number()),
  currency: v.optional(v.string()),
});

const sessionOutcome = v.union(
  v.literal("granted"),
  v.literal("already_applied"),
  v.literal("unpaid"),
  v.literal("needs_review"),
  v.literal("duplicate_event"),
);

/**
 * Grants a pack for a paid Checkout Session: from checkout.session.completed or
 * checkout.session.async_payment_succeeded (with the event id), or from the return check
 * (without). An unpaid session changes nothing; Stripe sends async_payment_succeeded when it
 * pays.
 */
export const applyCheckoutSession = internalMutation({
  args: { eventId: v.optional(v.string()), eventType: v.optional(v.string()), session: sessionFields },
  returns: sessionOutcome,
  handler: async (ctx, { eventId, eventType, session }) => {
    if (!(await firstDelivery(ctx, eventId, eventType ?? "checkout.session"))) return "duplicate_event";
    if (session.paymentStatus !== "paid") return "unpaid";

    const existing =
      (await ctx.db
        .query("creditPurchases")
        .withIndex("by_stripeSessionId", (q) => q.eq("stripeSessionId", session.id))
        .unique()) ?? (session.paymentIntentId ? await byPaymentIntent(ctx, session.paymentIntentId) : null);
    if (existing?.paidAt) return "already_applied";

    const userId = session.clientReferenceId ? ctx.db.normalizeId("users", session.clientReferenceId) : null;
    const user = userId ? await ctx.db.get(userId) : null;
    const problems: string[] = [];
    if (!user) problems.push("the buyer's account no longer exists");
    if (session.packId !== PACK_OFFER.id) problems.push(`pack ${session.packId ?? "(none)"} is not ${PACK_OFFER.id}`);
    if (session.amountSubtotal !== PACK_PRICE_CENTS) problems.push(`subtotal ${session.amountSubtotal} is not ${PACK_PRICE_CENTS}`);
    if (session.currency?.toLowerCase() !== PACK_CURRENCY) problems.push(`currency ${session.currency} is not ${PACK_CURRENCY}`);
    if (problems.length) {
      console.error(`Stripe session ${session.id} paid but granted no credits: ${problems.join("; ")}. Refund it or grant by hand.`);
    }

    const now = Date.now();
    const fields = {
      userId: user?._id,
      stripeSessionId: session.id,
      stripePaymentIntentId: session.paymentIntentId ?? existing?.stripePaymentIntentId,
      packId: session.packId,
      credits: problems.length ? 0 : PACK_OFFER.generations,
      amountSubtotal: session.amountSubtotal,
      // A charge event may already have said what was charged; otherwise the session's total.
      amountCharged: existing?.amountCharged ?? session.amountTotal,
      currency: session.currency,
      note: problems.length ? problems.join("; ") : undefined,
      paidAt: now,
      updatedAt: now,
    };
    let purchase: Purchase;
    if (existing) {
      purchase = { ...existing, ...fields, status: problems.length ? "needs_review" : existing.status };
    } else {
      const id = await ctx.db.insert("creditPurchases", {
        ...fields,
        status: problems.length ? "needs_review" : "paid",
        creditsApplied: 0,
        createdAt: now,
      });
      purchase = (await ctx.db.get(id))!;
    }
    await settle(ctx, purchase, "purchase");
    return problems.length ? "needs_review" : "granted";
  },
});

const chargeOutcome = v.union(v.literal("applied"), v.literal("duplicate_event"));

/**
 * charge.refunded: takes back the refunded share of the pack's credits. Stripe's
 * amount_refunded is the running total, so partial refunds add up and a repeat changes nothing.
 * A refund that arrives before the payment is kept, so the payment then grants only what is
 * left.
 */
export const applyChargeRefunded = internalMutation({
  args: {
    eventId: v.string(),
    paymentIntentId: v.string(),
    amountCharged: v.number(),
    amountRefunded: v.number(),
  },
  returns: chargeOutcome,
  handler: async (ctx, args) => {
    if (!(await firstDelivery(ctx, args.eventId, "charge.refunded"))) return "duplicate_event";
    const purchase = await purchaseForCharge(ctx, args.paymentIntentId);
    await settle(
      ctx,
      {
        ...purchase,
        amountCharged: args.amountCharged,
        // Events can arrive out of order: never lower the running total.
        amountRefunded: Math.max(purchase.amountRefunded ?? 0, args.amountRefunded),
      },
      "refund",
    );
    return "applied";
  },
});

/**
 * What a Stripe dispute status means for the pack's credits. The merchant keeps the money on
 * "won", on an inquiry closed without a chargeback ("warning_closed") and on a prevented
 * dispute ("prevented"): all three give the credits back. "lost" keeps them taken. Anything
 * else, an inquiry or an appeal included, is still open and holds them.
 */
export function disputeOutcome(status: string): DisputeOutcome {
  if (status === "won" || status === "warning_closed" || status === "prevented") return "won";
  if (status === "lost") return "lost";
  return "open";
}

/**
 * What all of a payment's disputes come to: lost if any was lost, open if any is still open,
 * else won. A buyer can open an inquiry and then a separate chargeback, so one dispute closing in
 * the merchant's favour never outweighs another.
 */
function combinedOutcome(disputes: { outcome: DisputeOutcome }[]): DisputeOutcome | undefined {
  if (disputes.length === 0) return undefined;
  if (disputes.some((d) => d.outcome === "lost")) return "lost";
  if (disputes.some((d) => d.outcome === "open")) return "open";
  return "won";
}

/**
 * charge.dispute.created and charge.dispute.closed: a dispute takes the pack's credits back
 * while it is open and keeps them back if it is lost; one the merchant keeps the money on gives
 * them back (disputeOutcome), once no other dispute on the payment is open or lost. A dispute
 * that arrives before the payment is kept, so the payment then grants nothing until it is won.
 */
export const applyDispute = internalMutation({
  args: {
    eventId: v.string(),
    paymentIntentId: v.string(),
    // Stripe's dispute id: each dispute on a payment is tracked on its own.
    disputeId: v.string(),
    // Stripe's dispute status, read by disputeOutcome.
    disputeStatus: v.string(),
  },
  returns: chargeOutcome,
  handler: async (ctx, args) => {
    if (!(await firstDelivery(ctx, args.eventId, "charge.dispute"))) return "duplicate_event";
    const purchase = await purchaseForCharge(ctx, args.paymentIntentId);
    const outcome = disputeOutcome(args.disputeStatus);
    const disputes = [...(purchase.disputes ?? [])];
    const known = disputes.findIndex((d) => d.id === args.disputeId);
    if (known >= 0) {
      // A late "created" event can't reopen a dispute that has already closed.
      if (outcome === "open" && disputes[known].outcome !== "open") return "applied";
      disputes[known] = { id: args.disputeId, outcome };
    } else {
      disputes.push({ id: args.disputeId, outcome });
    }
    const disputeStatus = combinedOutcome(disputes);
    await settle(ctx, { ...purchase, disputes, disputeStatus }, disputeStatus === "won" ? "dispute_won" : "dispute");
    return "applied";
  },
});

export async function grantPurchaseForReview(
  ctx: MutationCtx,
  purchaseId: Id<"creditPurchases">,
): Promise<{ credits: number; status: CreditPurchaseStatus }> {
  const purchase = await ctx.db.get(purchaseId);
  if (!purchase) throw new Error("No such purchase.");
  if (purchase.status !== "needs_review") throw new Error(`Purchase is ${purchase.status}, not needs_review.`);
  if (!purchase.userId || !(await ctx.db.get(purchase.userId))) throw new Error("The buyer's account is gone; refund it in Stripe instead.");
  if (!purchase.paidAt) throw new Error("The purchase was never paid.");
  const settled = await settle(
    ctx,
    {
      ...purchase,
      status: "paid",
      credits: PACK_OFFER.generations,
      note: [purchase.note, "granted by hand"].filter(Boolean).join("; "),
    },
    "admin_grant",
  );
  return { credits: settled.creditsApplied, status: settled.status };
}

/**
 * Grants the pack for a purchase saved as needs_review, once the owner has checked it: for one
 * whose amount, currency or pack didn't match, when the payment was right after all. Goes
 * through the ledger like any grant, so a later refund or dispute takes it back. Run it with
 * `npx convex run internal/credits:grantPurchase '{"purchaseId":"<id>"}'` (add --prod after run
 * for production).
 */
export const grantPurchase = internalMutation({
  args: { purchaseId: v.id("creditPurchases") },
  returns: v.object({ credits: v.number(), status: creditPurchaseStatusValidator }),
  handler: async (ctx, args) => {
    return await grantPurchaseForReview(ctx, args.purchaseId);
  },
});
