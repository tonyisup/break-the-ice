import { v } from "convex/values";
import { query } from "../_generated/server.js";
import { creditPurchaseStatus, disputeOutcomeValidator } from "../lib/credits.js";
import { findCanonicalUser } from "../lib/users.js";

/**
 * Where the caller's purchase for a Stripe Checkout Session stands, for the /credits page to
 * follow: null until the webhook or the return check (core/credits.ts) has recorded it, and for
 * anyone else's session.
 */
export const getMine = query({
  args: { sessionId: v.string() },
  returns: v.union(v.null(), v.object({
    status: creditPurchaseStatus,
    credits: v.number(),
    disputeStatus: v.optional(disputeOutcomeValidator),
  })),
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    const user = await findCanonicalUser(ctx, {
      clerkId: identity.subject,
      tokenIdentifier: identity.tokenIdentifier,
      email: identity.email,
    });
    if (!user) return null;
    const purchase = await ctx.db
      .query("creditPurchases")
      .withIndex("by_stripeSessionId", (q) => q.eq("stripeSessionId", args.sessionId))
      .unique();
    if (!purchase || purchase.userId !== user._id) return null;
    return { status: purchase.status, credits: purchase.credits, disputeStatus: purchase.disputeStatus };
  },
});
