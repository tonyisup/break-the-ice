import { isPersonalDraft } from "../lib/questionAccess.js";
import { v } from "convex/values";
import { query, mutation } from "../_generated/server.js";
import { ensureAdmin } from "../auth.js";
import { assertSubscribeAllowed } from "../lib/newsletterSending.js";
import { changeCredits } from "../lib/aiUsage.js";

export const makeAdmin = mutation({
	args: {
		email: v.string(),
	},
	returns: v.null(),
	handler: async (ctx, args) => {
		await ensureAdmin(ctx);

		const user = await ctx.db
			.query("users")
			.withIndex("email", (q) => q.eq("email", args.email))
			.unique();

		if (!user) {
			throw new Error("User not found");
		}

		await ctx.db.patch(user._id, { isAdmin: true });
		return null;
	},
});

export const updateUser = mutation({
	args: {
		userId: v.id("users"),
		aiUsageCount: v.optional(v.number()),
		aiCredits: v.optional(v.number()),
		newsletterSubscriptionStatus: v.optional(
			v.union(v.literal("subscribed"), v.literal("unsubscribed"))
		),
		confirmSubscribe: v.optional(v.boolean()),
	},
	returns: v.null(),
	handler: async (ctx, args) => {
		await ensureAdmin(ctx);
		const { userId, aiUsageCount, aiCredits, newsletterSubscriptionStatus } = args;

		const user = await ctx.db.get(userId);
		if (!user) throw new Error("User not found");
		if (newsletterSubscriptionStatus !== undefined) {
			assertSubscribeAllowed(user, newsletterSubscriptionStatus, args.confirmSubscribe);
		}
		if (aiUsageCount !== undefined) {
			if (aiUsageCount < 0) throw new Error("AI usage count cannot be negative");
			if (!Number.isInteger(aiUsageCount)) throw new Error("AI usage count must be an integer");
		}
		if (aiCredits !== undefined) {
			if (aiCredits < 0) throw new Error("AI credits cannot be negative");
			if (!Number.isInteger(aiCredits)) throw new Error("AI credits must be an integer");
		}

		const updates: {
			aiUsage?: { count: number; cycleStart: number };
			newsletterSubscriptionStatus?: "subscribed" | "unsubscribed";
		} = {};

		if (aiUsageCount !== undefined) {
			const cycleStart = user.aiUsage?.cycleStart ?? Date.now();
			updates.aiUsage = {
				cycleStart,
				count: aiUsageCount,
			};

			const personalUsage = await ctx.db
				.query("userAiUsage")
				.withIndex("by_userId", (q) => q.eq("userId", userId))
				.unique();

			if (personalUsage) {
				await ctx.db.patch(personalUsage._id, {
					count: aiUsageCount,
					cycleStart,
				});
			} else {
				await ctx.db.insert("userAiUsage", {
					userId,
					count: aiUsageCount,
					cycleStart,
				});
			}
		}

		if (aiCredits !== undefined) {
			const personalUsage = await ctx.db
				.query("userAiUsage")
				.withIndex("by_userId", (q) => q.eq("userId", userId))
				.unique();
			const currentCredits = personalUsage?.credits ?? 0;
			const delta = aiCredits - currentCredits;
			if (delta !== 0) {
				await changeCredits(ctx, userId, delta, "admin_adjust");
			}
		}

		// The edit forms always send a status. Saving one for someone who never chose must not
		// record them as having opted out.
		const neverChose = user.newsletterSubscriptionStatus === undefined;
		if (
			newsletterSubscriptionStatus !== undefined &&
			!(neverChose && newsletterSubscriptionStatus === "unsubscribed")
		) {
			updates.newsletterSubscriptionStatus = newsletterSubscriptionStatus;
		}

		if (Object.keys(updates).length > 0) {
			await ctx.db.patch(userId, updates);
		}
		return null;
	},
});

export const getUsers = query({
	args: {},
	returns: v.array(v.any()),
	handler: async (ctx) => {
		await ensureAdmin(ctx);

		const [users, usageRows] = await Promise.all([
			ctx.db.query("users").order("desc").collect(),
			ctx.db.query("userAiUsage").collect(),
		]);

		const creditsByUser = new Map(usageRows.map((row) => [row.userId, row.credits ?? 0]));

		return users.map((user) => ({
			...user,
			aiCredits: creditsByUser.get(user._id) ?? 0,
		}));
	},
});

export const getUser = query({
	args: { userId: v.id("users") },
	returns: v.union(v.null(), v.any()),
	handler: async (ctx, args) => {
		await ensureAdmin(ctx);
		const user = await ctx.db.get(args.userId);
		if (!user) return null;

		const usage = await ctx.db
			.query("userAiUsage")
			.withIndex("by_userId", (q) => q.eq("userId", args.userId))
			.unique();

		return {
			...user,
			aiCredits: usage?.credits ?? 0,
		};
	},
});

export const getUserCredits = query({
	args: { userId: v.id("users") },
	returns: v.object({
		balance: v.number(),
		purchases: v.array(v.any()),
		ledger: v.array(v.any()),
	}),
	handler: async (ctx, args) => {
		await ensureAdmin(ctx);
		const [usage, purchases, ledger] = await Promise.all([
			ctx.db
				.query("userAiUsage")
				.withIndex("by_userId", (q) => q.eq("userId", args.userId))
				.unique(),
			ctx.db
				.query("creditPurchases")
				.withIndex("by_userId", (q) => q.eq("userId", args.userId))
				.collect(),
			ctx.db
				.query("creditLedger")
				.withIndex("by_userId", (q) => q.eq("userId", args.userId))
				.collect(),
		]);

		purchases.sort((a, b) => b.createdAt - a.createdAt);
		ledger.sort((a, b) => b.createdAt - a.createdAt);

		return {
			balance: usage?.credits ?? 0,
			purchases,
			ledger,
		};
	},
});

export const getUserStyles = query({
	args: { userId: v.id("users") },
	returns: v.array(v.any()),
	handler: async (ctx, args) => {
		await ensureAdmin(ctx);
		const userStyles = await ctx.db
			.query("userStyles")
			.withIndex("by_userId", (q) => q.eq("userId", args.userId))
			.collect();

		// Join with styles table
		const results = await Promise.all(
			userStyles.map(async (us) => {
				const style = await ctx.db.get(us.styleId);
				return { ...us, style };
			})
		);
		return results;
	},
});

export const getUserTones = query({
	args: { userId: v.id("users") },
	returns: v.array(v.any()),
	handler: async (ctx, args) => {
		await ensureAdmin(ctx);
		const userTones = await ctx.db
			.query("userTones")
			.withIndex("by_userId", (q) => q.eq("userId", args.userId))
			.collect();

		// Join with tones table
		const results = await Promise.all(
			userTones.map(async (ut) => {
				const tone = await ctx.db.get(ut.toneId);
				return { ...ut, tone };
			})
		);
		return results;
	},
});

export const getUserQuestions = query({
	args: { userId: v.id("users"), limit: v.optional(v.number()) },
	returns: v.array(v.any()),
	handler: async (ctx, args) => {
		await ensureAdmin(ctx);
		const userQuestions = await ctx.db
			.query("userQuestions")
			.withIndex("by_userId", (q) => q.eq("userId", args.userId))
			.order("desc") // Most recent first
			.take(args.limit ?? 100);

		// Join with questions table
		const results = await Promise.all(
			userQuestions.map(async (uq) => {
				const question = await ctx.db.get(uq.questionId);
				return { ...uq, question: question && isPersonalDraft(question) ? null : question };
			})
		);
		return results;
	},
});
