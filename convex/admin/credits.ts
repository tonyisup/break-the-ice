import { v } from "convex/values";
import { mutation, query } from "../_generated/server.js";
import type { Id } from "../_generated/dataModel.js";
import { ensureAdmin } from "../auth.js";
import { grantPurchaseForReview } from "../internal/credits.js";
import { creditPurchaseStatus } from "../lib/credits.js";

export const getPurchases = query({
	args: {},
	returns: v.object({
		purchases: v.array(v.any()),
		summary: v.object({
			total: v.number(),
			paid: v.number(),
			needsReview: v.number(),
			disputed: v.number(),
			refunded: v.number(),
			pending: v.number(),
			totalCreditsApplied: v.number(),
		}),
	}),
	handler: async (ctx) => {
		await ensureAdmin(ctx);

		const purchases = await ctx.db.query("creditPurchases").collect();
		purchases.sort((a, b) => b.createdAt - a.createdAt);

		const userIds = Array.from(
			new Set(purchases.map((p) => p.userId).filter((id): id is Id<"users"> => id !== undefined))
		);
		const userDocs = await Promise.all(userIds.map((id) => ctx.db.get(id)));
		const usersById = new Map(
			userDocs
				.filter((u): u is NonNullable<typeof u> => u !== null)
				.map((u) => [u._id, { _id: u._id, name: u.name, email: u.email }])
		);

		const summary = {
			total: purchases.length,
			paid: 0,
			needsReview: 0,
			disputed: 0,
			refunded: 0,
			pending: 0,
			totalCreditsApplied: 0,
		};

		const enriched = purchases.map((purchase) => {
			if (purchase.status === "paid") summary.paid += 1;
			else if (purchase.status === "needs_review") summary.needsReview += 1;
			else if (purchase.status === "disputed") summary.disputed += 1;
			else if (purchase.status === "refunded") summary.refunded += 1;
			else if (purchase.status === "pending") summary.pending += 1;

			summary.totalCreditsApplied += purchase.creditsApplied;

			return {
				...purchase,
				user: purchase.userId ? (usersById.get(purchase.userId) ?? null) : null,
			};
		});

		return { purchases: enriched, summary };
	},
});

export const grantPurchase = mutation({
	args: { purchaseId: v.id("creditPurchases") },
	returns: v.object({ credits: v.number(), status: creditPurchaseStatus }),
	handler: async (ctx, args) => {
		await ensureAdmin(ctx);
		return await grantPurchaseForReview(ctx, args.purchaseId);
	},
});
