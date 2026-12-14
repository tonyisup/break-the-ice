"use node";

import { v } from "convex/values";
import { action, type ActionCtx } from "../_generated/server.js";
import { api, internal } from "../_generated/api.js";
import type { Doc, Id } from "../_generated/dataModel.js";
import { aiAllowanceOf, ensureAiRequestAllowed } from "../lib/aiRateLimit.js";
import { isProgressKey } from "../lib/generationProgress.js";
import { createProgressReporter } from "../lib/generationProgressReporter.js";
import { ignoredWorkspaceArg } from "../lib/ignoredWorkspaceArg.js";
import { clampBatchSize } from "../lib/promptArchitecture.js";
import { withoutVerdict } from "../lib/questionAccess.js";
import { MAX_FEED_GENERATION_COUNT } from "../constants.js";

export const generateAIQuestionForFeed = action({
	args: {
		count: v.optional(v.number()),
		...ignoredWorkspaceArg,
		anchoredStyleId: v.optional(v.id("styles")),
		anchoredToneId: v.optional(v.id("tones")),
		anchoredTopicId: v.optional(v.id("topics")),
		// True when the feed asks before the reader has reached its end. Such a request is
		// refused (AI_LAST_REQUEST_HELD) rather than use the person's last one.
		ahead: v.optional(v.boolean()),
		// The page's id for this request, to follow its progress (core/generationProgress.ts).
		progressKey: v.optional(v.string()),
	},
	returns: v.array(v.nullable(v.any())),
	handler: async (ctx, args): Promise<(Omit<Doc<"questions">, "qualityCheck" | "safetyFlags"> | null)[]> => {
		const requestStartedAt = Date.now();
		const user = await ctx.runQuery(api.core.users.getCurrentUser, {});

		if (!user) {
			throw new Error("You must be logged in to generate AI questions.");
		}
		const { freePaused } = await ensureAiRequestAllowed(ctx, aiAllowanceOf(user));

		// A request is charged to the person's plan at most once, however many questions it asks for.
		const count = Math.min(clampBatchSize(args.count ?? 1), MAX_FEED_GENERATION_COUNT);
		const takeoverTopics = await ctx.runQuery(api.core.topics.getActiveTakeoverTopics);
		let topicId = args.anchoredTopicId;
		let bypassAIUsage = false;
		const hasExplicitAnchor = !!(
			args.anchoredStyleId || args.anchoredToneId || args.anchoredTopicId
		);

		if (!hasExplicitAnchor && takeoverTopics.length > 0) {
			topicId = takeoverTopics[Math.floor(Math.random() * takeoverTopics.length)]._id;
			bypassAIUsage = true;
		}

		const progressId = args.progressKey && isProgressKey(args.progressKey)
			? await startProgress(ctx, user._id, args.progressKey)
			: undefined;
		const progress = progressId ? createProgressReporter(ctx, progressId) : null;

		try {
			const questions: (Doc<"questions"> | null)[] = await ctx.runAction(internal.internal.ai.generateAIQuestionForUser, {
				userId: user._id,
				count,
				topicId,
				bypassAIUsage,
				anchoredStyleId: args.anchoredStyleId,
				anchoredToneId: args.anchoredToneId,
				purpose: "feed",
				keepLastRequest: args.ahead,
				freeBudgetPaused: freePaused,
				requestStartedAt,
				progressId,
			});
			progress?.stage("done");
			return questions.map((question) => question && withoutVerdict(question));
		} catch (error) {
			progress?.stage("failed");
			throw error;
		} finally {
			await progress?.flush();
		}
	}
});

/** Progress is only for display, so a failed write never stops the generation. */
async function startProgress(
	ctx: ActionCtx,
	userId: Id<"users">,
	requestKey: string,
): Promise<Id<"generationProgress"> | undefined> {
	try {
		return await ctx.runMutation(internal.internal.generationProgress.startProgress, { userId, requestKey });
	} catch (error) {
		console.warn("Could not start generation progress", error);
		return undefined;
	}
}
