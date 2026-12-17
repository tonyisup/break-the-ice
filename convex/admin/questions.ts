import { categoryForReason } from "../lib/questionReviewValidators.js";
import { findSessionUser } from "../lib/users.js";
import { ConvexError, v } from "convex/values";
import { mutation, query, action, internalMutation, MutationCtx } from "../_generated/server.js";
import type { Doc, Id } from "../_generated/dataModel.js";
import { ensureAdmin } from "../auth.js";
import { internal } from "../_generated/api.js";

import { fingerprintText } from "../lib/promptArchitecture.js";
import { screenSubmission } from "../lib/personalQuestions.js";
import { isPersonalDraft, isPrivateUserQuestion, isQuestionPublic, isRetiredQuestion, isUnlistedAiQuestion, isUserWrittenQuestion } from "../lib/questionAccess.js";
import { resolveTaxonomySlug } from "../lib/taxonomyLookup.js";
import { PENDING_QUEUE_LIMIT } from "../constants.js";
import { recordReview, reviewReason, shownWording, syncReviewedEmbedding } from "../lib/questionReview.js";
import { removeQuestionReferences } from "../lib/questionReferences.js";
import { NO_VERDICT, sameJudgedSubject } from "../lib/qualityCheck.js";

const FIX_EXISTING_QUESTIONS_BATCH_SIZE = 100;

async function getOldestQuestion(ctx: MutationCtx) {
	return await ctx.db
		.query("questions")
		.withIndex("by_creation_time")
		.order("asc")
		.first();
}

export const getQuestions = query({
	args: {},
	returns: v.array(v.any()),
	handler: async (ctx) => {
		await ensureAdmin(ctx);
		// Pending questions have their own queue (getPendingQuestions), so they don't
		// crowd reviewed questions out of this list.
		return await ctx.db
			.query("questions")
			.withIndex("by_creation_time")
			.order("desc")
			.filter((q) => q.and(
				q.neq(q.field("status"), "pending"),
				q.or(
					q.neq(q.field("status"), "private"),
					q.and(q.eq(q.field("authorId"), undefined), q.eq(q.field("kind"), undefined)),
				),
			))
			.take(100);
	},
});

/**
 * The review queue, oldest first: up to PENDING_QUEUE_LIMIT pending questions, plus one more
 * so the page can tell when there are others waiting. Oldest first means new arrivals can't
 * push waiting questions out of view, and reading the status index means reviewed questions
 * don't either.
 */
export const getPendingQuestions = query({
	args: {},
	returns: v.array(v.any()),
	handler: async (ctx) => {
		await ensureAdmin(ctx);
		return await ctx.db
			.query("questions")
			.withIndex("by_status", (q) => q.eq("status", "pending"))
			.order("asc")
			.take(PENDING_QUEUE_LIMIT + 1);
	},
});

// Create a new question (admin only)
export const createQuestion = mutation({
	args: {
		text: v.string(),
		tags: v.optional(v.array(v.string())),
		style: v.optional(v.string()),
		tone: v.optional(v.string()),
		status: v.optional(v.union(
			v.literal("pending"),
			v.literal("approved"),
			v.literal("public"),
			v.literal("private"),
			v.literal("pruning"),
			v.literal("pruned")
		)),
		styleId: v.optional(v.id("styles")),
		toneId: v.optional(v.id("tones")),
	},
	returns: v.id("questions"),
	handler: async (ctx, args) => {
		await ensureAdmin(ctx);

		let styleId = args.styleId;
		if (args.style && !styleId) {
			styleId = (await resolveTaxonomySlug(ctx.db, "styles", args.style))?._id;
		}

		let toneId = args.toneId;
		if (args.tone && !toneId) {
			toneId = (await resolveTaxonomySlug(ctx.db, "tones", args.tone))?._id;
		}

		const questionId = await ctx.db.insert("questions", {
			text: args.text,
			// A library question, so generation treats a candidate with the same text as a duplicate.
			fingerprint: fingerprintText(args.text),
			tags: args.tags ?? [],
			style: args.style ?? undefined,
			styleId: styleId ?? undefined,
			tone: args.tone ?? undefined,
			toneId: toneId ?? undefined,
			status: args.status ?? "pending",
			totalLikes: 0,
			totalThumbsDown: 0,
			totalShows: 0,
			averageViewDuration: 0,
		});
		await ctx.scheduler.runAfter(0, internal.internal.questions.syncQuestionEmbeddingFilters, {
			questionId,
		});
		return questionId;
	},
});

export const generateUploadUrl = mutation({
	args: {},
	returns: v.string(),
	handler: async (ctx) => {
		const identity = await ctx.auth.getUserIdentity();
		if (!identity) {
			throw new Error("Not authenticated");
		}
		const user = await findSessionUser(ctx, identity);
		if (!user?.isAdmin) {
			throw new Error("Not an admin");
		}
		return await ctx.storage.generateUploadUrl();
	},
});

/** Admin-only: delete an orphaned storage blob (e.g. after failed updateQuestion). */
export const deleteStorageId = mutation({
	args: { storageId: v.id("_storage") },
	returns: v.null(),
	handler: async (ctx, args) => {
		await ensureAdmin(ctx);
		await ctx.storage.delete(args.storageId);
		return null;
	},
});

export const updateQuestion = mutation({
	args: {
		id: v.id("questions"),
        reviewReason: v.optional(v.string()),
        reviewSource: v.optional(v.union(v.literal("pruning"), v.literal("duplicates"), v.literal("question"))),
        reviewOutcome: v.optional(v.union(v.literal("edit"), v.literal("remix"))),
        expectedRevision: v.optional(v.number()),
		text: v.optional(v.string()),
		tags: v.optional(v.array(v.string())),
		style: v.optional(v.string()),
		tone: v.optional(v.string()),
		styleId: v.optional(v.id("styles")),
		toneId: v.optional(v.id("tones")),
		topic: v.optional(v.string()),
		topicId: v.optional(v.id("topics")),
		status: v.optional(v.union(
			v.literal("pending"),
			v.literal("approved"),
			v.literal("public"),
			v.literal("private"),
			v.literal("pruning"),
			v.literal("pruned")
		)),
		imageStorageId: v.optional(v.union(v.id("_storage"), v.null())),
	},
	returns: v.null(),
	handler: async (ctx, args) => {
		const reviewer = await ensureAdmin(ctx);
        const before = await ctx.db.get(args.id);
        if (!before || isPersonalDraft(before)) throw new Error("Question not found");
        const changesReviewedContent =
            (args.text !== undefined && args.text.trim() !== before.text) ||
            (args.status !== undefined && args.status !== before.status);
        if (changesReviewedContent && args.expectedRevision === undefined) {
            throw new Error("An expected revision is required for text or status changes");
        }
        if (args.expectedRevision !== undefined && (!Number.isSafeInteger(args.expectedRevision) || args.expectedRevision < 0)) {
            throw new Error("Expected revision must be a non-negative integer");
        }
        const reason = reviewReason(changesReviewedContent ? (args.reviewReason ?? "") : (args.reviewReason ?? "Admin metadata edit"));
        if (args.expectedRevision !== undefined && args.expectedRevision !== (before.reviewRevision ?? 0)) {
            throw new Error("Question changed during review. Reload before saving.");
        }
		const { id, text, tags, style, tone, status, styleId, toneId, topic, topicId, imageStorageId } = args;

		const updateData: any = {};

		if (text !== undefined) {
			if (!text.trim()) throw new Error("Question text cannot be empty");
            updateData.text = text.trim();
		}

		if (tags !== undefined) {
			updateData.tags = tags;
		}

		// Only a changed slug is resolved again. Approve and Reject resend the current slugs,
		// and the question keeps the version it was written for.
		if (style !== undefined) {
			updateData.style = style;
			if (!styleId && (style !== before.style || !before.styleId)) {
				const styleDoc = await resolveTaxonomySlug(ctx.db, "styles", style);
				if (styleDoc) updateData.styleId = styleDoc._id;
			}
		}

		if (styleId !== undefined) {
			updateData.styleId = styleId;
		}

		if (tone !== undefined) {
			updateData.tone = tone;
			if (!toneId && (tone !== before.tone || !before.toneId)) {
				const toneDoc = await resolveTaxonomySlug(ctx.db, "tones", tone);
				if (toneDoc) updateData.toneId = toneDoc._id;
			}
		}

		if (toneId !== undefined) {
			updateData.toneId = toneId;
		}

		if (topic !== undefined) {
			updateData.topic = topic;
			if (!topicId && (topic !== before.topic || !before.topicId)) {
				const topicDoc = await resolveTaxonomySlug(ctx.db, "topics", topic);
				if (topicDoc) updateData.topicId = topicDoc._id;
			}
		}

		if (topicId !== undefined) {
			updateData.topicId = topicId;
		}

		if (status !== undefined) {
			if (before.duplicateOf) throw new Error("Undo duplicate resolution before changing its status");
            updateData.status = status;
            // Approving or rejecting ends the hold: moving the question back to pending later
            // hides it instead of reopening its link. Undo restores the marker from the snapshot.
            if (status !== before.status) updateData.heldForReview = undefined;
            updateData.prunedAt = status === "pruned" ? (before.prunedAt ?? Date.now()) : undefined;
		}

        // Only a library question keeps a fingerprint (see isPrivateUserQuestion). The questions
        // page resends the text with every status change, Mark Personal included.
        const after: Doc<"questions"> = { ...before, ...updateData };
        // Also cover submissions waiting in the queue before screening was introduced.
        if (isUserWrittenQuestion(after) && isQuestionPublic(after) &&
            (!isQuestionPublic(before) || text !== undefined || tags !== undefined)) {
            screenSubmission(shownWording(after) ?? "", after.tags);
        }
        // The quality check's verdict is about the wording, style, tone and topic it read. Its
        // run keeps the record of what it said.
        if (before.qualityCheck && !sameJudgedSubject(before, after)) Object.assign(updateData, NO_VERDICT);
        if (isPrivateUserQuestion(after)) {
            if (before.fingerprint !== undefined) updateData.fingerprint = undefined;
        } else if (text !== undefined || isPrivateUserQuestion(before)) {
            const fingerprintSource = after.text ?? after.customText;
            updateData.fingerprint = fingerprintSource ? fingerprintText(fingerprintSource) : undefined;
        }

		if (imageStorageId !== undefined) {
			const existing = await ctx.db.get(id);
			if (existing?.imageStorageId && imageStorageId !== existing.imageStorageId) {
				await ctx.storage.delete(existing.imageStorageId);
			}
			updateData.imageStorageId = imageStorageId === null ? undefined : imageStorageId;
		}

		await ctx.db.patch(id, updateData);
        // Approve on the questions page resends the shown wording as text and the detail page
        // sends the status alone, so this compares what the question showed, not its text.
        await syncReviewedEmbedding(ctx, (await ctx.db.get(id))!, shownWording(before));
        const hasOtherEdits = [tags, style, tone, styleId, toneId, topic, topicId, imageStorageId].some(value => value !== undefined);
        await recordReview(ctx, [before], {
            reviewer: reviewer.tokenIdentifier,
            reason,
            source: args.reviewSource ?? "question",
            outcome: args.reviewOutcome ?? "edit",
            undoable: !hasOtherEdits,
        });
		if (
			status !== undefined ||
			updateData.styleId !== undefined ||
			updateData.toneId !== undefined ||
            updateData.topicId !== undefined
		) {
			await ctx.scheduler.runAfter(0, internal.internal.questions.syncQuestionEmbeddingFilters, {
				questionId: id,
			});
		}
		return null;
	},
});

// Get a single question by ID with resolved style/tone/topic for the admin detail page
export const getQuestionById = query({
	args: { id: v.id("questions") },
	returns: v.any(),
	handler: async (ctx, args) => {
		await ensureAdmin(ctx);
		const question = await ctx.db.get(args.id);
		if (!question || isPersonalDraft(question)) return null;

		const [styleDoc, toneDoc, topicDoc, imageUrl] = await Promise.all([
			question.styleId ? ctx.db.get(question.styleId) : null,
			question.toneId ? ctx.db.get(question.toneId) : null,
			question.topicId ? ctx.db.get(question.topicId) : null,
			question.imageStorageId ? ctx.storage.getUrl(question.imageStorageId) : null,
		]);

		return {
			...question,
			_style: styleDoc ? { _id: styleDoc._id, id: styleDoc.id, name: styleDoc.name, icon: styleDoc.icon, color: styleDoc.color } : null,
			_tone: toneDoc ? { _id: toneDoc._id, id: toneDoc.id, name: toneDoc.name, icon: toneDoc.icon, color: toneDoc.color } : null,
			_topic: topicDoc ? { _id: topicDoc._id, id: topicDoc.id, name: topicDoc.name, description: topicDoc.description } : null,
			imageUrl: imageUrl ?? null,
		};
	},
});

// Get analytics for a single question
export const getQuestionAnalytics = query({
	args: { questionId: v.id("questions") },
	returns: v.any(),
	handler: async (ctx, args) => {
		await ensureAdmin(ctx);

		const events = await ctx.db
			.query("analytics")
			.withIndex("by_questionId_event_timestamp", (q) => q.eq("questionId", args.questionId))
			.collect();

		// Count events by type
		const seenEvents = events.filter(e => e.event === "seen");
		const likedEvents = events.filter(e => e.event === "liked");
		const sharedEvents = events.filter(e => e.event === "shared");
		const hiddenEvents = events.filter(e => e.event === "hidden");

		// View duration stats
		const durations = seenEvents.map(e => e.viewDuration).filter(d => d > 0);
		const avgDuration = durations.length > 0 ? durations.reduce((a, b) => a + b, 0) / durations.length : 0;
		const maxDuration = durations.length > 0 ? Math.max(...durations) : 0;

		// Daily breakdown for last 30 days
		const thirtyDaysAgo = Date.now() - (30 * 24 * 60 * 60 * 1000);
		const recentEvents = events.filter(e => e.timestamp >= thirtyDaysAgo);

		const dailyMap = new Map<string, { seen: number; liked: number; shared: number; hidden: number }>();
		for (const e of recentEvents) {
			const day = new Date(e.timestamp).toISOString().split('T')[0];
			if (!dailyMap.has(day)) {
				dailyMap.set(day, { seen: 0, liked: 0, shared: 0, hidden: 0 });
			}
			const counts = dailyMap.get(day)!;
			if (e.event === "seen") counts.seen++;
			else if (e.event === "liked") counts.liked++;
			else if (e.event === "shared") counts.shared++;
			else if (e.event === "hidden") counts.hidden++;
		}

		// Unique users who interacted
		const uniqueUsers = new Set(events.filter(e => e.userId).map(e => e.userId!.toString()));
		const uniqueSessions = new Set(events.filter(e => e.sessionId).map(e => e.sessionId!));

		// Get userQuestion records for this question
		const userQuestions = await ctx.db
			.query("userQuestions")
			.withIndex("by_questionId", (q) => q.eq("questionId", args.questionId))
			.collect();

		const statusDistribution = {
			unseen: userQuestions.filter(uq => uq.status === "unseen").length,
			seen: userQuestions.filter(uq => uq.status === "seen").length,
			liked: userQuestions.filter(uq => uq.status === "liked").length,
			hidden: userQuestions.filter(uq => uq.status === "hidden").length,
			sent: userQuestions.filter(uq => uq.status === "sent").length,
		};

		return {
			totals: {
				seen: seenEvents.length,
				liked: likedEvents.length,
				shared: sharedEvents.length,
				hidden: hiddenEvents.length,
			},
			viewDuration: {
				average: Math.round(avgDuration),
				max: Math.round(maxDuration),
				totalViews: durations.length,
			},
			reach: {
				uniqueUsers: uniqueUsers.size,
				uniqueSessions: uniqueSessions.size,
			},
			userStatusDistribution: statusDistribution,
			dailyBreakdown: Array.from(dailyMap.entries())
				.sort(([a], [b]) => a.localeCompare(b))
				.map(([date, counts]) => ({ date, ...counts })),
		};
	},
});

export const deleteQuestion = mutation({
	args: {
		id: v.id("questions"),
	},
	returns: v.null(),
	handler: async (ctx, args) => {
		await ensureAdmin(ctx);
		const question = await ctx.db.get(args.id);
		if (!question || isPersonalDraft(question)) throw new Error("Question not found");
		await removeQuestionReferences(ctx, args.id);
		await ctx.db.delete(args.id);
		return null;
	},
});


// Function to fix existing questions by adding lastShownAt field
export const fixExistingQuestions = mutation({
	args: {},
	returns: v.object({
		processedCount: v.number(),
		fixedCount: v.number(),
		hasMore: v.boolean(),
	}),
	handler: async (ctx) => {
		await ensureAdmin(ctx);
		return await fixExistingQuestionsBatchHelper(ctx);
	},
});

async function fixExistingQuestionsBatchHelper(ctx: MutationCtx) {
	const questions = await ctx.db
		.query("questions")
		.withIndex("by_last_shown_at", (q) => q.eq("lastShownAt", undefined))
		.order("asc")
		.take(FIX_EXISTING_QUESTIONS_BATCH_SIZE);

	for (const question of questions) {
		await ctx.db.patch(question._id, {
			lastShownAt: 0,
		});
	}

	if (questions.length === FIX_EXISTING_QUESTIONS_BATCH_SIZE) {
		await ctx.scheduler.runAfter(0, internal.admin.questions.fixExistingQuestionsBatch, {});
	}

	return {
		processedCount: questions.length,
		fixedCount: questions.length,
		hasMore: questions.length === FIX_EXISTING_QUESTIONS_BATCH_SIZE,
	};
}

export const fixExistingQuestionsBatch = internalMutation({
	args: {},
	returns: v.object({
		processedCount: v.number(),
		fixedCount: v.number(),
		hasMore: v.boolean(),
	}),
	handler: async (ctx) => {
		return await fixExistingQuestionsBatchHelper(ctx);
	},
});

// Function to update multiple question categories at once
export const updateCategories = mutation({
	args: {
		updates: v.array(v.object({
			id: v.id("questions"),
			style: v.optional(v.string()),
			tone: v.optional(v.string()),
		})),
	},
	returns: v.array(v.object({
		id: v.id("questions"),
		success: v.boolean(),
		error: v.optional(v.string()),
	})),
	handler: async (ctx, args) => {
		await ensureAdmin(ctx);
		const results = [];
		for (const update of args.updates) {
			try {
				const question = await ctx.db.get(update.id);
				if (!question || isPersonalDraft(question)) throw new Error("Question not found");
				let styleId: Id<"styles"> | undefined;
				let toneId: Id<"tones"> | undefined;
				if (update.style !== undefined) {
					styleId = (await resolveTaxonomySlug(ctx.db, "styles", update.style))?._id;
				}
				if (update.tone !== undefined) {
					toneId = (await resolveTaxonomySlug(ctx.db, "tones", update.tone))?._id;
				}
				// The patch below writes both slugs, so one that isn't given is removed.
				const recategorized = { ...question, style: update.style, tone: update.tone };
				await ctx.db.patch(update.id, {
					style: update.style,
					tone: update.tone,
					...(styleId !== undefined && { styleId }),
					...(toneId !== undefined && { toneId }),
					...(question.qualityCheck && !sameJudgedSubject(question, recategorized) ? NO_VERDICT : {}),
				});
				if (update.style !== undefined || update.tone !== undefined) {
					await ctx.scheduler.runAfter(0, internal.internal.questions.syncQuestionEmbeddingFilters, {
						questionId: update.id,
					});
				}
				results.push({ id: update.id, success: true });
			} catch (error) {
				const errorMessage = error instanceof Error ? error.message : String(error);
				results.push({ id: update.id, success: false, error: errorMessage });
			}
		}
		return results;
	},
});

// to be executed on a daily schedule
export const cleanDuplicateQuestions = mutation({
    args: {},
    returns: v.number(),
    handler: async (ctx) => {
        await ensureAdmin(ctx);
        throw new Error("Bulk duplicate deletion is disabled. Review groups in /admin/duplicates to preserve references and undo history.");
    },
});

// Get all pending duplicate detections for admin review
export const getPendingDuplicateDetections = query({
	args: {},
	returns: v.array(v.object({
		_id: v.id("duplicateDetections"),
		_creationTime: v.number(),
		questionIds: v.array(v.id("questions")),
		uniqueKey: v.optional(v.string()),
		reason: v.string(),
		rejectReason: v.optional(v.string()),
		confidence: v.number(),
		status: v.union(v.literal("pending"), v.literal("approved"), v.literal("rejected"), v.literal("deleted")),
		reviewedAt: v.optional(v.number()),
		reviewedBy: v.optional(v.string()),
		questions: v.array(v.object({
			_id: v.id("questions"),
			_creationTime: v.number(),
            reviewRevision: v.optional(v.number()),
			text: v.string(),
			style: v.union(v.null(), v.object({
				_id: v.id("styles"),
				icon: v.string(),
				name: v.string(),
				color: v.string(),
			})),
			tone: v.union(v.null(), v.object({
				_id: v.id("tones"),
				icon: v.string(),
				name: v.string(),
				color: v.string(),
			})),
			totalLikes: v.number(),
			totalShows: v.number(),
		})),
	})),
	handler: async (ctx) => {
		await ensureAdmin(ctx);

		const detections = await ctx.db
			.query("duplicateDetections")
			.withIndex("by_status_and_confidence", (q) => q.eq("status", "pending"))
			.order("desc")
			.collect();

		const detectionsWithQuestions = await Promise.all(
			detections.map(async (detection) => {
				const questions = await Promise.all(
					detection.questionIds.map(async (id) => {
						const question = await ctx.db.get(id);
						if (question && isPersonalDraft(question)) return "withdrawn" as const;
						if (!question || isRetiredQuestion(question)) return null;

						const [styleRaw, toneRaw] = await Promise.all([
							question.styleId ? ctx.db.get(question.styleId) : null,
							question.toneId ? ctx.db.get(question.toneId) : null,
						]);


						return {
							_id: question._id,
							_creationTime: question._creationTime,
                            reviewRevision: question.reviewRevision,
							text: question.text ?? question.customText ?? "",
							style: styleRaw ? {
								_id: styleRaw._id,
								icon: styleRaw.icon,
								name: styleRaw.name,
								color: styleRaw.color,
							} : null,
							tone: toneRaw ? {
								_id: toneRaw._id,
								icon: toneRaw.icon,
								name: toneRaw.name,
								color: toneRaw.color,
							} : null,
							totalLikes: question.totalLikes,
							totalShows: question.totalShows,
						};
					})
				);

				if (questions.includes("withdrawn")) return null;
				const validQuestions = questions.filter(q => q !== null && q !== "withdrawn");
				if (validQuestions.length < 2) return null;

				return {
					...detection,
					questions: validQuestions,
				};
			})
		);

		return detectionsWithQuestions.filter((d): d is NonNullable<typeof d> => d !== null);
	},
});

// Get all completed duplicate detections for admin review
export const getCompletedDuplicateDetections = query({
	args: {},
	returns: v.array(v.object({
		_id: v.id("duplicateDetections"),
		_creationTime: v.number(),
		questionIds: v.array(v.id("questions")),
		uniqueKey: v.optional(v.string()),
		reason: v.string(),
		rejectReason: v.optional(v.string()),
		confidence: v.number(),
		status: v.union(v.literal("pending"), v.literal("approved"), v.literal("rejected"), v.literal("deleted")),
		reviewedAt: v.optional(v.number()),
		reviewedBy: v.optional(v.string()),
		questions: v.array(v.object({
			_id: v.id("questions"),
			_creationTime: v.number(),
            reviewRevision: v.optional(v.number()),
			text: v.string(),
			style: v.union(v.null(), v.object({
				_id: v.id("styles"),
				icon: v.string(),
				name: v.string(),
				color: v.string(),
			})),
			tone: v.union(v.null(), v.object({
				_id: v.id("tones"),
				icon: v.string(),
				name: v.string(),
				color: v.string(),
			})),
			totalLikes: v.number(),
			totalShows: v.number(),
		})),
	})),
	handler: async (ctx) => {
		await ensureAdmin(ctx);

		const approvedDetections = await ctx.db
			.query("duplicateDetections")
			.withIndex("by_status_and_confidence", (q) => q.eq("status", "approved"))
			.order("desc")
			.collect();

		const rejectedDetections = await ctx.db
			.query("duplicateDetections")
			.withIndex("by_status_and_confidence", (q) => q.eq("status", "rejected"))
			.order("desc")
			.collect();

		const detections = [...approvedDetections, ...rejectedDetections].sort((a, b) => (b.reviewedAt ?? 0) - (a.reviewedAt ?? 0));

		const detectionsWithDetails = await Promise.all(
			detections.map(async (detection) => {
				const questions = await Promise.all(
					detection.questionIds.map(async (id) => {
						const question = await ctx.db.get(id);
						if (!question || isPersonalDraft(question)) return null;

						let style = null;
						let tone = null;

						if (question.styleId) {
							const styleRaw = await ctx.db.get(question.styleId);
							if (styleRaw) {
								style = {
									_id: styleRaw._id,
									icon: styleRaw.icon,
									name: styleRaw.name,
									color: styleRaw.color,
								};
							}
						}

						if (question.toneId) {
							const toneRaw = await ctx.db.get(question.toneId);
							if (toneRaw) {
								tone = {
									_id: toneRaw._id,
									icon: toneRaw.icon,
									name: toneRaw.name,
									color: toneRaw.color,
								};
							}
						}

						return {
							_id: question._id,
							_creationTime: question._creationTime,
                            reviewRevision: question.reviewRevision,
							text: question.text ?? question.customText ?? "",
							style,
							tone,
							totalLikes: question.totalLikes,
							totalShows: question.totalShows,
						};
					})
				);
				return {
					...detection,
					questions: questions.filter((q): q is NonNullable<typeof q> => q !== null),
				};
			})
		);

		return detectionsWithDetails;
	},
});

// Reviewer identity comes from auth, never from a client-supplied email.
export const updateDuplicateDetectionStatus = mutation({
    args: { detectionId: v.id("duplicateDetections"), status: v.literal("rejected"), rejectReason: v.string(), note: v.optional(v.string()) },
    returns: v.null(),
    handler: async (ctx, args) => {
        const reviewer = await ensureAdmin(ctx);
        const detection = await ctx.db.get(args.detectionId);
        if (!detection || detection.status !== "pending") throw new Error("Detection is no longer pending");
        const reason = reviewReason(args.rejectReason);
        const questions = await Promise.all(detection.questionIds.map(id => ctx.db.get(id)));
        // A draft may have been withdrawn since the group was shown. Don't copy its
        // new wording into the review history when dismissing the old group.
        if (questions.some(question => question && isPersonalDraft(question))) {
            throw new Error("Group membership is stale. Reload before reviewing.");
        }
        await ctx.db.patch(detection._id, { status: "rejected", reviewedBy: reviewer.tokenIdentifier, reviewedAt: Date.now(), rejectReason: reason });
        await recordReview(ctx, questions.filter((q): q is Doc<"questions"> => q !== null), { reviewer: reviewer.tokenIdentifier, reason, duplicateCategory: categoryForReason(reason), duplicateNote: args.note?.trim() ? reviewReason(args.note) : undefined, outcome: "reject_duplicates", source: "duplicates", detectionId: detection._id, undoable: true });
        return null;
    },
});

// Retain original IDs and content for likes, history and public links. Only discovery eligibility changes; no references are remapped.
// Keep the old endpoint name for client compatibility, but never delete records.
export const deleteDuplicateQuestions = mutation({
    args: {
        detectionId: v.id("duplicateDetections"),
        questionIdsToDelete: v.array(v.id("questions")),
        keepQuestionId: v.id("questions"),
        reason: v.string(),
        note: v.optional(v.string()),
        expectedRevisions: v.array(v.object({ questionId: v.id("questions"), revision: v.number() })),
    },
    returns: v.null(),
    handler: async (ctx, args) => {
        const reviewer = await ensureAdmin(ctx);
        const reason = reviewReason(args.reason);
        const detection = await ctx.db.get(args.detectionId);
        if (!detection || detection.status !== "pending") throw new Error("Detection is no longer pending");
        const group = new Set(detection.questionIds);
        const retiring = new Set(args.questionIdsToDelete);
        if (group.size < 2 || group.size > 50 || !group.has(args.keepQuestionId) || retiring.has(args.keepQuestionId) || retiring.size !== args.questionIdsToDelete.length || retiring.size !== group.size - 1 || [...retiring].some(id => !group.has(id))) {
            throw new Error("Select one retained question and all remaining members of this group");
        }
        const questions: Doc<"questions">[] = [];
        for (const id of group) {
            const question = await ctx.db.get(id);
            if (!question || isPersonalDraft(question) || question.duplicateOf || isRetiredQuestion(question)) throw new Error("Group membership is stale; a question is missing or retired");
            if (!args.expectedRevisions.some(item => item.questionId === id && item.revision === (question.reviewRevision ?? 0))) throw new Error("Question changed during review. Reload first.");
            questions.push(question);
        }
        // A held AI question is reviewed first: retiring it would break its email link, and
        // keeping it over a public copy would take that content out of every shared list.
        if (questions.some(isUnlistedAiQuestion)) throw new Error("Approve or reject the question held for review before resolving these duplicates");
        const keep = questions.find(q => q._id === args.keepQuestionId)!;
        if (questions.some(q => q.kind !== keep.kind)) throw new Error("Cannot resolve duplicates across library and personal questions");
        // Retiring a public copy in favor of a hidden one would take that content out of every shared list.
        if (!isQuestionPublic(keep) && questions.some(q => retiring.has(q._id) && isQuestionPublic(q))) throw new Error("Keep a public question when retiring a public copy");
        for (const question of questions) {
            if (!retiring.has(question._id)) continue;
            await ctx.db.patch(question._id, {
                status: "pruned", prunedAt: Date.now(), duplicateOf: keep._id,
                duplicateWasPublic: question.status === undefined || question.status === "public" || question.status === "approved",
            });
            await ctx.scheduler.runAfter(0, internal.internal.questions.syncQuestionEmbeddingFilters, { questionId: question._id });
        }
        await ctx.db.patch(detection._id, { status: "approved", reviewedAt: Date.now(), reviewedBy: reviewer.tokenIdentifier });
        await recordReview(ctx, questions, { reviewer: reviewer.tokenIdentifier, reason, duplicateCategory: categoryForReason(reason), duplicateNote: args.note?.trim() ? reviewReason(args.note) : undefined, outcome: "duplicates", source: "duplicates", detectionId: detection._id, undoable: true });
        return null;
    },
});

// Public query to get question counts by style and tone combination (for monitoring)
export const getQuestionCountsByStyleAndTonePublic = query({
	args: {},
	returns: v.array(v.object({
		style: v.string(),
		tone: v.string(),
		count: v.number(),
	})),
	handler: async (ctx) => {
		await ensureAdmin(ctx);

		// Fetch all questions and filter in JS - more explicit about performance
		const allQuestions = await ctx.db.query("questions").collect();

		// Filter to only questions with both style and tone
		const questions = allQuestions.filter(q => q.style && q.tone);

		const counts = new Map<string, number>();

		for (const question of questions) {
			if (question.style && question.tone) {
				const key = `${question.style}|${question.tone}`;
				counts.set(key, (counts.get(key) || 0) + 1);
			}
		}

		return Array.from(counts.entries()).map(([key, count]) => {
			const [style, tone] = key.split('|');
			return { style, tone, count };
		});
	},
});

export const getAdminStats = query({
	args: {},
	returns: v.object({
		questions: v.object({
			total: v.number(),
			public: v.number(),
			pending: v.number(),
			pruned: v.number(),
		}),
		users: v.object({
			total: v.number(),
			admins: v.number(),
		}),
		feedback: v.object({
			total: v.number(),
			new: v.number(),
		}),
		duplicates: v.object({
			pending: v.number(),
		}),
		staleCount: v.number(),
	}),
	handler: async (ctx) => {
		await ensureAdmin(ctx);

		const questions = await ctx.db.query("questions").collect();
		const users = await ctx.db.query("users").collect();
		const feedback = await ctx.db.query("feedback").collect();
		// Use index for pending duplicates
		const duplicates = await ctx.db.query("duplicateDetections")
			.withIndex("by_status", q => q.eq("status", "pending"))
			.collect();

		const oneWeekAgo = Date.now() - (7 * 24 * 60 * 60 * 1000);
		const staleCount = questions.filter(q =>
			(q.lastShownAt ?? 0) < oneWeekAgo &&
			q.totalLikes === 0 &&
			q.totalShows > 0 &&
			!isRetiredQuestion(q)
		).length;

		return {
			questions: {
				total: questions.length,
				public: questions.filter(q => !isRetiredQuestion(q) && (q.status === "public" || q.status === "approved" || !q.status)).length,
				pending: questions.filter(q => q.status === "pending").length,
				pruned: questions.filter(isRetiredQuestion).length,
			},
			users: {
				total: users.length,
				admins: users.filter(u => u.isAdmin).length,
			},
			feedback: {
				total: feedback.length,
				new: feedback.filter(f => f.status === "new").length,
			},
			duplicates: {
				pending: duplicates.length,
			},
			staleCount,
		};
	},
});

// ============================================================
// Pool Management Admin Queries and Actions
// ============================================================

// Get pool statistics for a given date
export const getPoolStats = query({
	args: {
		poolDate: v.string(),
	},
	returns: v.object({
		totalQuestions: v.number(),
		/** Approved and not yet handed out. */
		availableQuestions: v.number(),
		/** Not handed out because they are still in the review queue. */
		awaitingReviewQuestions: v.number(),
		distributedQuestions: v.number(),
		byStyleTone: v.array(v.object({
			style: v.string(),
			styleName: v.string(),
			tone: v.string(),
			toneName: v.string(),
			count: v.number(),
		})),
	}),
	handler: async (ctx, args) => {
		await ensureAdmin(ctx);

		const allQuestions = await ctx.db
			.query("questions")
			.withIndex("by_poolDate_and_poolStatus", (q) => q.eq("poolDate", args.poolDate))
			.collect();

		// A pool question waits for review like any generated one, and is handed out once approved.
		// One rejected or retired since is neither: it is counted only in the total.
		const notHandedOut = allQuestions.filter(q => q.poolStatus === "available");
		const available = notHandedOut.filter(q => isQuestionPublic(q) && !isRetiredQuestion(q));
		const awaitingReview = notHandedOut.filter(q => q.status === "pending");
		const distributed = allQuestions.filter(q => q.poolStatus === "distributed");

		const styleToneCounts = new Map<string, { style: string; styleName: string; tone: string; toneName: string; count: number }>();

		const styles = await ctx.db.query("styles").collect();
		const tones = await ctx.db.query("tones").collect();
		const styleMap = new Map(styles.map(s => [s._id.toString(), s]));
		const toneMap = new Map(tones.map(t => [t._id.toString(), t]));

		for (const q of allQuestions) {
			const styleDoc = q.styleId ? styleMap.get(q.styleId.toString()) : null;
			const toneDoc = q.toneId ? toneMap.get(q.toneId.toString()) : null;
			const styleId = q.style || "unknown";
			const toneId = q.tone || "unknown";
			const key = `${styleId}|${toneId}`;

			if (!styleToneCounts.has(key)) {
				styleToneCounts.set(key, {
					style: styleId,
					styleName: styleDoc?.name || styleId,
					tone: toneId,
					toneName: toneDoc?.name || toneId,
					count: 0,
				});
			}
			styleToneCounts.get(key)!.count++;
		}

		return {
			totalQuestions: allQuestions.length,
			availableQuestions: available.length,
			awaitingReviewQuestions: awaitingReview.length,
			distributedQuestions: distributed.length,
			byStyleTone: Array.from(styleToneCounts.values()).sort((a, b) => b.count - a.count),
		};
	},
});

// Get pool questions for admin review
export const getPoolQuestions = query({
	args: {
		poolDate: v.string(),
		status: v.optional(v.union(v.literal("available"), v.literal("distributed"), v.literal("all"))),
		limit: v.optional(v.number()),
	},
	returns: v.array(v.object({
		_id: v.id("questions"),
		_creationTime: v.number(),
		text: v.optional(v.string()),
        reviewRevision: v.optional(v.number()),
		poolStatus: v.optional(v.union(v.literal("available"), v.literal("distributed"))),
		/** In the review queue, so it can't be handed out yet. */
		awaitingReview: v.boolean(),
		/** Approved, not retired and not yet handed out: what Assign hands out. */
		readyToAssign: v.boolean(),
		style: v.optional(v.object({
			_id: v.id("styles"),
			name: v.string(),
			icon: v.string(),
			color: v.string(),
		})),
		tone: v.optional(v.object({
			_id: v.id("tones"),
			name: v.string(),
			icon: v.string(),
			color: v.string(),
		})),
	})),
	handler: async (ctx, args) => {
		await ensureAdmin(ctx);

		const limit = args.limit ?? 100;
		const statusFilter = args.status ?? "all";

		let questions: Doc<"questions">[];

		if (statusFilter === "all") {
			questions = await ctx.db
				.query("questions")
				.withIndex("by_poolDate_and_poolStatus", (q) => q.eq("poolDate", args.poolDate))
				.take(limit);
		} else {
			questions = await ctx.db
				.query("questions")
				.withIndex("by_poolDate_and_poolStatus", (q) =>
					q.eq("poolDate", args.poolDate).eq("poolStatus", statusFilter)
				)
				.take(limit);
		}

		const styleIds = Array.from(new Set(questions.map(q => q.styleId).filter(Boolean))) as Id<"styles">[];
		const toneIds = Array.from(new Set(questions.map(q => q.toneId).filter(Boolean))) as Id<"tones">[];

		const [styles, tones] = await Promise.all([
			Promise.all(styleIds.map(id => ctx.db.get(id))),
			Promise.all(toneIds.map(id => ctx.db.get(id))),
		]);

		const styleMap = new Map(styles.filter(Boolean).map(s => [s!._id.toString(), s!]));
		const toneMap = new Map(tones.filter(Boolean).map(t => [t!._id.toString(), t!]));

		return questions.map(q => {
			const styleDoc = q.styleId ? styleMap.get(q.styleId.toString()) : null;
			const toneDoc = q.toneId ? toneMap.get(q.toneId.toString()) : null;

			return {
				_id: q._id,
				_creationTime: q._creationTime,
				text: q.text,
                reviewRevision: q.reviewRevision,
				poolStatus: q.poolStatus,
				awaitingReview: q.status === "pending",
				readyToAssign: q.poolStatus === "available" && isQuestionPublic(q) && !isRetiredQuestion(q),
				style: styleDoc ? {
					_id: styleDoc._id,
					name: styleDoc.name,
					icon: styleDoc.icon,
					color: styleDoc.color,
				} : undefined,
				tone: toneDoc ? {
					_id: toneDoc._id,
					name: toneDoc.name,
					icon: toneDoc.icon,
					color: toneDoc.color,
				} : undefined,
			};
		});
	},
});

// Manually trigger pool generation (admin action)
export const triggerPoolGeneration = action({
	args: {
		targetCount: v.optional(v.number()),
		maxCombinations: v.optional(v.number()),
	},
	returns: v.object({
		questionsGenerated: v.number(),
		combinationsProcessed: v.number(),
		errors: v.array(v.string()),
	}),
	handler: async (ctx, args): Promise<{ questionsGenerated: number; combinationsProcessed: number; errors: string[] }> => {
		await ensureAdmin(ctx);

		// A run generates once per combination, and each generation is at least one AI call, so
		// the number is checked before anything is generated.
		// gstack-shortcut(dec-ac90015f-ff40-41c9-a552-4ea9cc608703): the count is only checked to be a whole number of one or more, upgrade when the pool trigger follow-up in TODOS.md is picked up.
		const maxCombinations = args.maxCombinations ?? 10;
		if (!Number.isInteger(maxCombinations) || maxCombinations < 1) {
			throw new ConvexError({ code: "POOL_SETUP", message: "maxCombinations must be a whole number of 1 or more." });
		}

		const result: { questionsGenerated: number; combinationsProcessed: number; errors: string[] } = await ctx.runAction(internal.internal.ai.generateNightlyQuestionPool, {
			targetCount: args.targetCount ?? 5,
			maxCombinations,
		});
		return result;
	},
});

// Manually trigger pool assignment (admin action)
export const triggerPoolAssignment = action({
	args: {
		questionsPerUser: v.optional(v.number()),
		/** The pool to hand out, by the date it was written (YYYY-MM-DD). Today's when omitted. */
		poolDate: v.optional(v.string()),
	},
	returns: v.object({
		usersProcessed: v.number(),
		totalAssigned: v.number(),
		errors: v.array(v.string()),
	}),
	handler: async (ctx, args): Promise<{ usersProcessed: number; totalAssigned: number; errors: string[] }> => {
		await ensureAdmin(ctx);
		if (args.poolDate !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(args.poolDate)) {
			throw new ConvexError({ code: "POOL_SETUP", message: "poolDate must be a date written as YYYY-MM-DD." });
		}

		const result: { usersProcessed: number; totalAssigned: number; errors: string[] } = await ctx.runAction(internal.internal.questions.assignPoolQuestionsToUsers, {
			questionsPerUser: args.questionsPerUser ?? 6,
			poolDate: args.poolDate,
		});
		return result;
	},
});

// Remix a question (admin only)
export const remixQuestion = action({
	args: {
		id: v.id("questions"),
	},
	returns: v.string(),
	handler: async (ctx, args): Promise<string> => {
		await ensureAdmin(ctx);
		return await ctx.runAction(internal.internal.ai.remixQuestion, { questionId: args.id });
	},
});
