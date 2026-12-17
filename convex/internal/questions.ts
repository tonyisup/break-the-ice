import { publicLibraryText, reviewedPairs, examplesForPrompt } from "../lib/duplicateFeedback.js";
import { v, type ObjectType } from "convex/values";
import { findSessionUser } from "../lib/users.js";
import { rankFeed, userPreferenceProfile } from "../lib/feedCuration.js";
import { shuffleWithSeed } from "../lib/random.js";
import { internalQuery, internalMutation, internalAction, type QueryCtx } from "../_generated/server.js";
import type { Doc, Id } from "../_generated/dataModel.js";
import { internal } from "../_generated/api.js";
import { embed } from "../lib/retriever.js";
import { getActiveTakeoverTopicsHelper } from "../lib/takeover.js";
import { cosineSimilarity } from "../lib/embeddings.js";
import { doc } from "convex-helpers/validators";
import schema from "../schema.js";
import { duplicateGroup } from "../lib/questionReferences.js";
import { isPrivateUserQuestion, isQuestionPublic, isRetiredQuestion } from "../lib/questionAccess.js";
import { isQuestionAllowedByPreferences, resolveQuestionPreferenceFilters, type QuestionPreferenceFilters } from "../lib/questionPreferences.js";

export const questionByIdResultValidator = v.nullable(doc(schema, "questions"));

export const getQuestionById = internalQuery({
	args: { id: v.id("questions") },
	returns: questionByIdResultValidator,
	handler: async (ctx, args) => {
		return await ctx.db.get(args.id);
	},
});

export const getQuestionsToEmbed = internalQuery({
	args: {},
	returns: v.array(v.object({
		_id: v.id("questions"),
		_creationTime: v.number(),
		text: v.optional(v.string()),
		styleId: v.optional(v.id("styles")),
		toneId: v.optional(v.id("tones")),
		topicId: v.optional(v.id("topics")),
		status: v.optional(v.union(
			v.literal("pending"),
			v.literal("approved"),
			v.literal("public"),
			v.literal("private"),
			v.literal("pruning"),
			v.literal("pruned")
		)),
	})),
	handler: async (ctx) => {
		const withEmbeddingIds = new Set(
			(await ctx.db.query("question_embeddings").collect()).map((e) => e.questionId)
		);
		const raw = await ctx.db.query("questions").take(500);
		const questions = raw.filter((q) => q.text !== undefined);
		const missing = questions.filter((q) => !withEmbeddingIds.has(q._id));
		return missing.slice(0, 10);
	},
});

export const addEmbedding = internalMutation({
	args: {
		questionId: v.id("questions"),
		embedding: v.array(v.float64()),
		expectedText: v.string(),
	},
	returns: v.null(),
	handler: async (ctx, args) => {
		const question = await ctx.db.get(args.questionId);
		if (!question || (question.text ?? question.customText) !== args.expectedText) return null;
		// A question that turned private while its embedding job was queued keeps none.
		if (isPrivateUserQuestion(question)) return null;
		const existing = await ctx.db
			.query("question_embeddings")
			.withIndex("by_questionId", (q) => q.eq("questionId", args.questionId))
			.first();
		const payload = {
			questionId: args.questionId,
			embedding: args.embedding,
			status: question.status,
			styleId: question.styleId,
			toneId: question.toneId,
			topicId: question.topicId,
		};
		if (existing) {
			await ctx.db.patch(existing._id, payload);
		} else {
			await ctx.db.insert("question_embeddings", payload);
		}
		return null;
	},
});

/** Sync status, styleId, toneId, topicId from question to its question_embeddings row (for vector search filters). */
export const syncQuestionEmbeddingFilters = internalMutation({
	args: { questionId: v.id("questions") },
	returns: v.null(),
	handler: async (ctx, args) => {
		const question = await ctx.db.get(args.questionId);
		if (!question) return null;
		const row = await ctx.db
			.query("question_embeddings")
			.withIndex("by_questionId", (q) => q.eq("questionId", args.questionId))
			.first();
		if (!row) return null;
		await ctx.db.patch(row._id, {
			status: question.status,
			styleId: question.styleId,
			toneId: question.toneId,
			topicId: question.topicId,
		});
		return null;
	},
});

// Get all questions for duplicate detection (minimal data for efficiency)
export const getAllQuestionsForDuplicateDetection = internalQuery({
	args: {},
	returns: v.array(v.object({
		_id: v.id("questions"),
		text: v.optional(v.string()),
		style: v.string(),
	})),
	handler: async (ctx) => {
		const questions = await ctx.db.query("questions").collect();
		const duplicateDetections = await ctx.db.query("duplicateDetections").collect();
		const duplicateQuestionIds = duplicateDetections.flatMap(d => d.questionIds);
		const filteredQuestions = questions.filter(q => !duplicateQuestionIds.includes(q._id));

		const result: Array<{ _id: Id<"questions">, text: string, style: string }> = [];
		for (const q of filteredQuestions) {
			if (q._id && q.text) {
				result.push({
					_id: q._id,
					text: q.text,
					style: q.style ?? "",
				});
			}
		}
		return result;
	},
});

// Save duplicate detection results
export const saveDuplicateDetection = internalMutation({
	args: {
		questionIds: v.array(v.id("questions")),
		expectedText: v.optional(v.array(v.string())),
		reason: v.string(),
		confidence: v.number(),
	},
	returns: v.union(v.id("duplicateDetections"), v.null()),
	handler: async (ctx, args) => {
		// Detection runs across many batches in an action, so a member can be deleted between
		// the batch read and this save.
		const liveIds: typeof args.questionIds = [];
		for (const [index, questionId] of args.questionIds.entries()) {
			const question = await ctx.db.get(questionId);
			if (args.expectedText && (question?.duplicateOf || publicLibraryText(question) !== args.expectedText[index])) return null;
			if (question) liveIds.push(questionId);
		}
		if (liveIds.length < 2) return null;
		const { questionIds: sortedIds, uniqueKey } = duplicateGroup(liveIds);
		const existing = await ctx.db
			.query("duplicateDetections")
			.withIndex("by_uniqueKey", (q) => q.eq("uniqueKey", uniqueKey))
			.first();

		if (existing) {
			return null;
		}

		return await ctx.db.insert("duplicateDetections", {
			questionIds: sortedIds,
			uniqueKey,
			reason: args.reason,
			confidence: args.confidence,
			status: "pending",
		});
	},
});

// Internal query to get question counts by style and tone combination
export const getQuestionCountsByStyleAndTone = internalQuery({
	args: {},
	returns: v.array(v.object({
		style: v.string(),
		tone: v.string(),
		count: v.number(),
	})),
	handler: async (ctx) => {
		const questions = await ctx.db
			.query("questions")
			.filter((q) => q.and(
				q.neq(q.field("style"), undefined),
				q.neq(q.field("tone"), undefined)
			))
			.collect();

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

export const getQuestionsWithMissingEmbeddings = internalQuery({
	args: {},
	returns: v.array(v.object({
		_id: v.id("questions"),
		text: v.optional(v.string()),
	})),
	handler: async (ctx) => {
		const withEmbeddingIds = new Set(
			(await ctx.db.query("question_embeddings").collect()).map((e) => e.questionId)
		);
		const raw = await ctx.db.query("questions").collect();
		// Embeddings follow the reviewed wording: a public submission may show only the author's
		// wording, and a private user-written question has no embedding (see syncReviewedEmbedding).
		const questions = raw.filter((q) => (q.text ?? q.customText) !== undefined && !isPrivateUserQuestion(q));
		return questions
			.filter((q) => !withEmbeddingIds.has(q._id))
			.map((q) => ({ _id: q._id, text: q.text }));
	},
});

export const getQuestionEmbedding = internalQuery({
	args: {
		questionId: v.id("questions"),
	},
	returns: v.union(v.null(), v.array(v.float64())),
	handler: async (ctx, args) => {
		const row = await ctx.db
			.query("question_embeddings")
			.withIndex("by_questionId", (q) => q.eq("questionId", args.questionId))
			.first();
		if (!row) return null;
		return row.embedding;
	},
});

/** Resolve question_embeddings row ids to question ids (for vector search results).
 * Returns one entry per input embedding row id; null where the row is missing.
 * Positional correspondence with the input array is preserved for alignment with scores. */
export const getQuestionIdsByEmbeddingRowIds = internalQuery({
	args: { embeddingRowIds: v.array(v.id("question_embeddings")) },
	returns: v.array(v.union(v.id("questions"), v.null())),
	handler: async (ctx, args) => {
		const ids: Array<Id<"questions"> | null> = [];
		for (const rowId of args.embeddingRowIds) {
			const row = await ctx.db.get(rowId);
			ids.push(row?.questionId ?? null);
		}
		return ids;
	},
});

/** Returns embedding for each question id (only for ids that have an embedding). */
export const getEmbeddingsByQuestionIds = internalQuery({
	args: { questionIds: v.array(v.id("questions")) },
	returns: v.array(v.object({ questionId: v.id("questions"), embedding: v.array(v.float64()) })),
	handler: async (ctx, args) => {
		const out: Array<{ questionId: Id<"questions">; embedding: Array<number> }> = [];
		for (const questionId of args.questionIds) {
			const row = await ctx.db
				.query("question_embeddings")
				.withIndex("by_questionId", (q) => q.eq("questionId", questionId))
				.first();
			if (row) out.push({ questionId, embedding: row.embedding });
		}
		return out;
	},
});

export const getQuestionsWithEmbeddingsBatch = internalQuery({
	args: {
		cursor: v.union(v.string(), v.null()),
		limit: v.number(),
	},
	returns: v.object({
		questions: v.array(v.object({
			_id: v.id("questions"),
			text: v.optional(v.union(v.string(), v.null())),
			embedding: v.array(v.float64()),
		})),
		continueCursor: v.string(),
		isDone: v.boolean(),
	}),
	handler: async (ctx, args) => {
		const { cursor, limit } = args;
		const paginationResult = await ctx.db
			.query("question_embeddings")
			.paginate({ cursor, numItems: limit });
		const questionIds = paginationResult.page.map((e) => e.questionId);
		const questions = await Promise.all(questionIds.map((id) => ctx.db.get(id)));
		const questionMap = new Map(questions.filter(Boolean).map((q) => [q!._id, q!]));
		const questionsWithEmbeddings = paginationResult.page.map((e) => {
			const q = questionMap.get(e.questionId);
			return {
				_id: e.questionId,
				text: q?.text,
				embedding: e.embedding,
			};
		});
		return {
			questions: questionsWithEmbeddings,
			continueCursor: paginationResult.continueCursor,
			isDone: paginationResult.isDone,
		};
	},
});

export const countQuestions = internalQuery({
	args: {},
	returns: v.number(),
	handler: async (ctx) => {
		return (await ctx.db.query("questions").collect()).length;
	},
});

// Helper: Check if exact question text already exists
export const checkExactDuplicate = internalQuery({
	args: {
		text: v.string(),
	},
	returns: v.boolean(),
	handler: async (ctx, args) => {
		const existing = await ctx.db
			.query("questions")
			.withIndex("by_text", (q) => q.eq("text", args.text))
			.first();
		return existing !== null;
	},
});

/** The most pool questions read for one date. A pool run writes a few dozen. */
const POOL_READ_LIMIT = 1000;

// Get available pool questions for a specific date. A pool question waits for review like any
// generated one, so only the ones an admin has approved are handed out, and never one that
// was retired since (a retired duplicate still opens by link, which isQuestionPublic allows).
export const getAvailablePoolQuestions = internalQuery({
	args: {
		poolDate: v.string(),
		limit: v.optional(v.number()),
	},
	returns: v.array(v.any()),
	handler: async (ctx, args) => {
		const limit = args.limit ?? 100;
		const available = await ctx.db
			.query("questions")
			.withIndex("by_poolDate_and_poolStatus", (q) =>
				q.eq("poolDate", args.poolDate).eq("poolStatus", "available")
			)
			.take(POOL_READ_LIMIT);
		return available.filter((question) => isQuestionPublic(question) && !isRetiredQuestion(question)).slice(0, limit);
	},
});

// Mark pool questions as distributed
export const markPoolQuestionsDistributed = internalMutation({
	args: {
		questionIds: v.array(v.id("questions")),
	},
	returns: v.null(),
	handler: async (ctx, args) => {
		for (const id of args.questionIds) {
			// Skip a question deleted since the pool was read.
			if (await ctx.db.get(id)) await ctx.db.patch(id, { poolStatus: "distributed" });
		}
		return null;
	},
});

// Assign pool questions to a single user as unseen
export const assignPoolQuestionsToUser = internalMutation({
	args: {
		userId: v.id("users"),
		questionIds: v.array(v.id("questions")),
	},
	returns: v.number(),
	handler: async (ctx, args) => {
		const { userId, questionIds } = args;
		let assigned = 0;

		for (const questionId of questionIds) {
			// The pool is read once for every subscriber, so a question can be deleted meanwhile.
			if (!(await ctx.db.get(questionId))) continue;
			const existing = await ctx.db
				.query("userQuestions")
				.withIndex("by_userIdAndQuestionId", (q) =>
					q.eq("userId", userId).eq("questionId", questionId)
				)
				.first();

			if (!existing) {
				await ctx.db.insert("userQuestions", {
					userId,
					questionId,
					status: "unseen",
					updatedAt: Date.now(),
				});
				assigned++;
			}
		}

		return assigned;
	},
});

// Internal query: Check if any newsletter subscriber has fewer than N unseen questions
export const getUsersWithLowUnseenCount = internalQuery({
	args: {
		threshold: v.number(),
	},
	returns: v.array(v.id("users")),
	handler: async (ctx, args) => {
		const subscribers = await ctx.db
			.query("users")
			.withIndex("by_newsletterSubscriptionStatus", (q) =>
				q.eq("newsletterSubscriptionStatus", "subscribed")
			)
			.collect();

		if (subscribers.length === 0) {
			return [];
		}

		for (const user of subscribers) {
			const unseenQuestions = await ctx.db
				.query("userQuestions")
				.withIndex("by_userId_status_updatedAt", (q) =>
					q.eq("userId", user._id).eq("status", "unseen")
				)
				.take(args.threshold);

			if (unseenQuestions.length < args.threshold) {
				return subscribers.map(s => s._id);
			}
		}

		return [];
	},
});

// Internal action: Assign pool questions to all newsletter subscribers
export const assignPoolQuestionsToUsers = internalAction({
	args: {
		questionsPerUser: v.number(),
		/**
		 * The pool to hand out, by the date it was written (YYYY-MM-DD, UTC). Today's when
		 * omitted. A pool is reviewed before it is handed out, which can be a day or more later.
		 */
		poolDate: v.optional(v.string()),
	},
	returns: v.object({
		usersProcessed: v.number(),
		totalAssigned: v.number(),
		errors: v.array(v.string()),
	}),
	handler: async (ctx, args) => {
		const { questionsPerUser } = args;
		const poolDate = args.poolDate ?? new Date().toISOString().split('T')[0];

		let usersProcessed = 0;
		let totalAssigned = 0;
		const errors: Array<string> = [];

		const poolQuestions: Array<Doc<"questions">> = await ctx.runQuery(
			internal.internal.questions.getAvailablePoolQuestions,
			{ poolDate, limit: 200 }
		);

		if (poolQuestions.length === 0) {
			console.log(`No approved pool questions available for ${poolDate}`);
			return { usersProcessed: 0, totalAssigned: 0, errors: ["No pool questions available. A pool question is handed out once it has been approved in the review queue."] };
		}

		const subscribers: Array<Doc<"users">> = await ctx.runQuery(
			internal.internal.users.getNewsletterSubscribers,
			{}
		);

		const { hiddenStyles: allHiddenStyles, hiddenTones: allHiddenTones }: { hiddenStyles: Array<any>, hiddenTones: Array<any> } = await ctx.runQuery(
			internal.internal.users.getHiddenPreferencesForUsers,
			{ userIds: subscribers.map(u => u._id) }
		);

		const hiddenStylesByUser = new Map<string, Set<string>>();
		const hiddenTonesByUser = new Map<string, Set<string>>();

		for (const hs of allHiddenStyles) {
			const userId = hs.userId.toString();
			if (!hiddenStylesByUser.has(userId)) {
				hiddenStylesByUser.set(userId, new Set());
			}
			hiddenStylesByUser.get(userId)!.add(hs.styleId.toString());
		}

		for (const ht of allHiddenTones) {
			const userId = ht.userId.toString();
			if (!hiddenTonesByUser.has(userId)) {
				hiddenTonesByUser.set(userId, new Set());
			}
			hiddenTonesByUser.get(userId)!.add(ht.toneId.toString());
		}

		const assignedQuestionIds = new Set<Id<"questions">>();

		for (const user of subscribers) {
			try {
				usersProcessed++;

				const hiddenStyleIds = hiddenStylesByUser.get(user._id.toString()) ?? new Set();
				const hiddenToneIds = hiddenTonesByUser.get(user._id.toString()) ?? new Set();

				const userQuestions = poolQuestions.filter(q => {
					if (q.styleId && hiddenStyleIds.has(q.styleId.toString())) return false;
					if (q.toneId && hiddenToneIds.has(q.toneId.toString())) return false;
					return true;
				});

				const userEmb = await ctx.runQuery(internal.internal.users.getUserEmbedding, { userId: user._id });
				const poolIds = userQuestions.map((q) => q._id);
				const embMap = new Map(
					(await ctx.runQuery(internal.internal.questions.getEmbeddingsByQuestionIds, { questionIds: poolIds })).map(
						(e: { questionId: Id<"questions">; embedding: number[] }) => [e.questionId, e.embedding] as const
					)
				);
				if (userEmb && userEmb.length > 0) {
					userQuestions.sort((a, b) => {
						const embA = embMap.get(a._id);
						const embB = embMap.get(b._id);
						if (!embA || !embB) return 0;
						const simA = cosineSimilarity(userEmb, embA);
						const simB = cosineSimilarity(userEmb, embB);
						return simB - simA;
					});
				} else {
					for (let i = userQuestions.length - 1; i > 0; i--) {
						const j = Math.floor(Math.random() * (i + 1));
						[userQuestions[i], userQuestions[j]] = [userQuestions[j], userQuestions[i]];
					}
				}

				const toAssign = userQuestions.slice(0, questionsPerUser);
				const questionIds = toAssign.map(q => q._id);

				if (questionIds.length > 0) {
					const assigned: number = await ctx.runMutation(
						internal.internal.questions.assignPoolQuestionsToUser,
						{ userId: user._id, questionIds }
					);
					totalAssigned += assigned;

					for (const qid of questionIds) {
						assignedQuestionIds.add(qid);
					}
				}

			} catch (error: any) {
				errors.push(`Error assigning to user ${user._id}: ${error.message}`);
			}
		}

		if (assignedQuestionIds.size > 0) {
			const _: null = await ctx.runMutation(internal.internal.questions.markPoolQuestionsDistributed, {
				questionIds: Array.from(assignedQuestionIds),
			});
		}

		if (usersProcessed > 0) {
			const subject = `📬 Pool Questions Assigned: ${totalAssigned} to ${usersProcessed} users`;
			const html = `
        <h2>Pool Question Assignment Summary</h2>
        <p><strong>Pool date:</strong> ${poolDate}</p>
        <p><strong>Users Processed:</strong> ${usersProcessed}</p>
        <p><strong>Total Questions Assigned:</strong> ${totalAssigned}</p>
        <p><strong>Questions Per User Target:</strong> ${questionsPerUser}</p>
        ${errors.length > 0 ? `<h3>Errors (${errors.length})</h3><ul>${errors.map(e => `<li>${e}</li>`).join('')}</ul>` : ''}
      `;
			await ctx.runAction(internal.email.sendEmail, { subject, html });
		}

		return { usersProcessed, totalAssigned, errors };
	},
});

// Check for similarity using vector search (Action-only in Convex)
export const checkSimilarity = internalAction({
	args: {
		text: v.string(),
	},
	returns: v.boolean(),
	handler: async (ctx, args): Promise<boolean> => {
		const embedding = await embed(args.text);
		if (embedding.length === 0) return false;

		const results = await ctx.vectorSearch("question_embeddings", "by_embedding", {
			vector: embedding,
			limit: 1,
		});

		if (results.length === 0) return false;

		const topScore = results[0]._score;
		return topScore >= 0.9;
	},
});

const randomQuestionArgs = {
	count: v.number(),
	seen: v.array(v.id("questions")),
	hidden: v.array(v.id("questions")),
	hiddenStyles: v.array(v.id("styles")),
	hiddenTones: v.array(v.id("tones")),
	anchoredStyleId: v.optional(v.id("styles")),
	anchoredToneId: v.optional(v.id("tones")),
	anchoredTopicId: v.optional(v.id("topics")),
};

// Only tests call this directly; the live feed goes through selectFeedBatch, which always
// passes the calling action's time.
export const getRandomQuestionsInternal = internalQuery({
	args: { ...randomQuestionArgs, currentTime: v.optional(v.number()) },
	returns: v.array(v.any()),
	handler: (ctx, { currentTime, ...args }) => readQuestionPool(ctx, args, false, currentTime ?? Date.now()),
});

// Resolve the reader here, never from a user id supplied by a feed client.
// The profile and the complete eligible pool stay within this query.
export const selectFeedBatch = internalQuery({
	args: {
		...randomQuestionArgs,
		randomSeed: v.number(),
		sessionId: v.optional(v.string()),
		currentTime: v.number(),
	},
	returns: v.object({ questions: v.array(v.any()), personalized: v.boolean() }),
	handler: async (ctx, { randomSeed, sessionId, currentTime, ...poolArgs }) => {
		const identity = await ctx.auth.getUserIdentity();
		const user = identity ? await findSessionUser(ctx, identity) : null;
		const profile = await userPreferenceProfile(ctx, user?._id, identity ? undefined : sessionId);
		const pool = await readQuestionPool(ctx, poolArgs, !!profile, currentTime);
		const count = Math.max(0, Math.min(500, Math.floor(poolArgs.count)));

		// A saved hide on the account excludes a card even when this device's list lacks it.
		// Look up only the cards about to be returned, never the account's whole hide list,
		// so the work stays within the pool size however many cards the reader has hidden.
		const savedHide = new Map<Id<"questions">, boolean>();
		const isSavedHide = async (questionId: Id<"questions">) => {
			if (!user) return false;
			let hidden = savedHide.get(questionId);
			if (hidden === undefined) {
				const row = await ctx.db.query("userQuestions")
					.withIndex("by_userIdAndQuestionId", q => q.eq("userId", user._id).eq("questionId", questionId))
					.first();
				hidden = row?.status === "hidden";
				savedHide.set(questionId, hidden);
			}
			return hidden;
		};

		const questions: Doc<"questions">[] = [];
		if (profile) {
			// Ranking depends on earlier picks, so rank again without any hidden pick. Each pass
			// drops at least one card, and each card is looked up at most once.
			let candidates = pool;
			for (;;) {
				const picks = rankFeed(candidates, profile, count, randomSeed, currentTime);
				const dropped = new Set<Id<"questions">>();
				for (const question of picks) {
					if (await isSavedHide(question._id)) dropped.add(question._id);
				}
				if (dropped.size === 0) {
					questions.push(...picks);
					break;
				}
				candidates = candidates.filter(question => !dropped.has(question._id));
			}
		} else {
			for (const question of shuffleWithSeed(pool, randomSeed)) {
				if (questions.length >= count) break;
				if (!(await isSavedHide(question._id))) questions.push(question);
			}
		}
		return { questions, personalized: !!profile };
	},
});

async function readQuestionPool(
	ctx: QueryCtx,
	args: ObjectType<typeof randomQuestionArgs>,
	fullPool: boolean,
	now: number,
): Promise<Doc<"questions">[]> {
	const {
		count,
		seen,
		hidden,
		hiddenStyles,
		hiddenTones,
		anchoredStyleId,
		anchoredToneId,
		anchoredTopicId
	} = args;
	const seenIds = new Set(seen);
	const hiddenIds = new Set(hidden);
	const preferenceFilters = await resolveQuestionPreferenceFilters(
		ctx,
		hiddenStyles,
		hiddenTones,
	);

	const sevenDaysAgo = now - 7 * 24 * 60 * 60 * 1000;

	const applyFilters = (q: any) => q.neq(q.field("text"), undefined);

	const wasShownRecently = (question: { lastShownAt?: number }) =>
		question.lastShownAt !== undefined && question.lastShownAt >= sevenDaysAgo;

	// The feed selects by status "public", which still includes rows older pruning marked with
	// only prunedAt. They are dropped here rather than in the index filter, so every read stays
	// within its take() limit (see isRetiredQuestion).
	const isVisible = (question: any, excludedIds?: Set<any>) => {
		if (isRetiredQuestion(question)) return false;
		if (seenIds.has(question._id)) return false;
		if (hiddenIds.has(question._id)) return false;
		if (excludedIds?.has(question._id)) return false;
		if (!isQuestionAllowedByPreferences(question, preferenceFilters)) return false;
		return true;
	};

	const partitionByRecency = (questions: any[], excludedIds?: Set<any>) => {
		const preferred: any[] = [];
		const fallback: any[] = [];

		for (const question of questions) {
			if (!isVisible(question, excludedIds)) continue;
			if (wasShownRecently(question)) {
				fallback.push(question);
			} else {
				preferred.push(question);
			}
		}

		return { preferred, fallback };
	};

	// Collect all public questions so we can sample across the full set
	// rather than always returning the oldest rows via _creationTime order.
	// With ~300-1000 questions this is very efficient; the 1000-row cap
	// protects against unbounded growth.
	let preferredCandidates: any[] = [];
	let fallbackCandidates: any[] = [];
	let anchoredCandidateIds: Set<any> | undefined;
	const hasAnchors = !!(anchoredStyleId || anchoredToneId || anchoredTopicId);

	if (hasAnchors) {
		// Targeted fetch for anchored attributes to ensure "heavier weight"
		const anchorMatchPool: any[] = [];
		if (anchoredStyleId) {
			const styleMatches = await ctx.db.query("questions")
				.withIndex("by_styleId_status", (q) => q.eq("styleId", anchoredStyleId).eq("status", "public"))
				.filter(applyFilters)
				.take(100);
			anchorMatchPool.push(...styleMatches);
		}
		if (anchoredToneId) {
			const toneMatches = await ctx.db.query("questions")
				.withIndex("by_toneId_status", (q) => q.eq("toneId", anchoredToneId).eq("status", "public"))
				.filter(applyFilters)
				.take(100);
			anchorMatchPool.push(...toneMatches);
		}
		if (anchoredTopicId) {
			const topicMatches = await ctx.db.query("questions")
				.withIndex("by_topicId_status", (q) => q.eq("topicId", anchoredTopicId).eq("status", "public"))
				.filter(applyFilters)
				.take(100);
			anchorMatchPool.push(...topicMatches);
		}

		// De-duplicate anchored matches
		const uniqueAnchored = Array.from(new Map(anchorMatchPool.map(q => [q._id, q])).values());
		anchoredCandidateIds = new Set(uniqueAnchored.map((question) => question._id));

		const { preferred, fallback } = partitionByRecency(uniqueAnchored);

		for (let i = preferred.length - 1; i > 0; i--) {
			const j = Math.floor(Math.random() * (i + 1));
			[preferred[i], preferred[j]] = [preferred[j], preferred[i]];
		}
		for (let i = fallback.length - 1; i > 0; i--) {
			const j = Math.floor(Math.random() * (i + 1));
			[fallback[i], fallback[j]] = [fallback[j], fallback[i]];
		}

		preferredCandidates = preferred.slice(0, count * 5);
		fallbackCandidates = fallback.slice(0, count * 5);
	}

	// Fill with general public questions
	const allPublic = await ctx.db
		.query("questions")
		.withIndex("by_status", (q) => q.eq("status", "public"))
		.filter((q) => applyFilters(q))
		.take(1000);

	const filteredGeneral = partitionByRecency(allPublic, anchoredCandidateIds);

	if (!fullPool) {
		shuffleWithSeed(filteredGeneral.preferred);
		shuffleWithSeed(filteredGeneral.fallback);
	}

	// Combine pools: Anchored first, then general
	const filtered = [
		...preferredCandidates,
		...filteredGeneral.preferred,
		...fallbackCandidates,
		...filteredGeneral.fallback,
	];

	const activeTakeoverTopics = await getActiveTakeoverTopicsHelper(ctx, now);

	if (activeTakeoverTopics.length > 0) {
		const takeoverTopicIds = activeTakeoverTopics
			.filter((t): t is NonNullable<typeof t> => t !== null)
			.map((t) => t._id);
		let takeoverCandidates: any[] = [];

		for (const topicId of takeoverTopicIds) {
			const topicQs = await ctx.db.query("questions")
				.withIndex("by_topicId_status", (q) => q.eq("topicId", topicId).eq("status", "public"))
				.filter((q) => applyFilters(q))
				.collect();

			takeoverCandidates = takeoverCandidates.concat(topicQs);
		}

		const filteredTakeover = partitionByRecency(takeoverCandidates);

		if (!fullPool) {
			shuffleWithSeed(filteredTakeover.preferred);
			shuffleWithSeed(filteredTakeover.fallback);
		}

		const takeover = [...filteredTakeover.preferred, ...filteredTakeover.fallback];
		return fullPool ? takeover : takeover.slice(0, count + 10);
	}

	// Return enough candidates to fill the requested count after the
	// caller's own shuffle + slice. Account for all exclusion sources.
	const exclusionCount =
		seenIds.size +
		hiddenIds.size +
		preferenceFilters.hiddenStyleIds.size +
		preferenceFilters.hiddenToneIds.size;
	const returnCount = Math.min(Math.max(count + exclusionCount + 10, 50), 500);

	// pull any active topics, find a question that has that topic, and inject it if there is one
	const activeTopics = await ctx.db.query("topics")
		.withIndex("by_startDate_endDate_order", (q) => q.lt("startDate", now))
		.filter((q) => q.or(q.eq(q.field("endDate"), undefined), q.gt(q.field("endDate"), now)))
		.collect()

	if (activeTopics.length > 0) {
		const existingIds = new Set(filtered.map(q => q._id));
		for (const activeTopic of activeTopics) {
			const topicQuestions = await ctx.db.query("questions")
				.withIndex("by_topicId_status", (q) => q.eq("topicId", activeTopic._id).eq("status", "public"))
				.filter((q) => applyFilters(q))
				.take(10); // Take a few to find one that isn't filtered out

			const prioritizedTopicQuestions = partitionByRecency(topicQuestions, existingIds);
			const validTopicQuestion = [...prioritizedTopicQuestions.preferred, ...prioritizedTopicQuestions.fallback][0];

			if (validTopicQuestion) {
				filtered.push(validTopicQuestion);
				existingIds.add(validTopicQuestion._id);
			}
		}
	}

	return fullPool ? filtered : filtered.slice(0, returnCount);
}

/**
 * Build a filtered feed batch: only questions that match every chosen style, tone and
 * topic. The batch may be short of `count`, or empty; the feed makes up the difference
 * with generated questions, never with questions that do not match.
 * Taxonomy versions sharing a slug are treated as the same user-facing attribute.
 */
export const getAnchoredQuestionsInternal = internalQuery({
	args: {
		count: v.number(),
		seen: v.array(v.id("questions")),
		hidden: v.array(v.id("questions")),
		hiddenStyles: v.array(v.id("styles")),
		hiddenTones: v.array(v.id("tones")),
		anchoredStyleId: v.optional(v.id("styles")),
		anchoredToneId: v.optional(v.id("tones")),
		anchoredTopicId: v.optional(v.id("topics")),
		randomSeed: v.optional(v.number()),
		currentTime: v.number(),
	},
	returns: v.object({
		questions: v.array(v.any()),
		anchoredMatchCount: v.number(),
		targetAnchoredCount: v.number(),
	}),
	handler: async (ctx, args) => {
		// Kept in the result for the feed page, which generates up to this many matches.
		const targetAnchoredCount = args.count;
		const activeAnchorCount =
			Number(!!args.anchoredStyleId) + Number(!!args.anchoredToneId) + Number(!!args.anchoredTopicId);
		const seenIds = new Set(args.seen);
		const hiddenIds = new Set(args.hidden);
		const preferenceFilters = await resolveQuestionPreferenceFilters(
			ctx,
			args.hiddenStyles,
			args.hiddenTones,
		);
		const sevenDaysAgo = args.currentTime - 7 * 24 * 60 * 60 * 1000;

		let seed = args.randomSeed ?? Math.random();
		seed = ((seed % 1) + 1) % 1;
		let randomState = Math.floor(seed * 4294967296);
		const random = () => {
			randomState += 0x6d2b79f5;
			let value = randomState;
			value = Math.imul(value ^ (value >>> 15), value | 1);
			value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
			return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
		};
		const shuffle = <T>(items: T[]) => {
			for (let index = items.length - 1; index > 0; index--) {
				const swapIndex = Math.floor(random() * (index + 1));
				[items[index], items[swapIndex]] = [items[swapIndex], items[index]];
			}
			return items;
		};

		const applyFilters = (q: any) => q.neq(q.field("text"), undefined);
		// Rows older pruning marked with only prunedAt still have status "public"; dropped here so
		// every read stays within its take() limit (see isRetiredQuestion).
		const isVisible = (question: Doc<"questions">) => {
			if (isRetiredQuestion(question)) return false;
			if (seenIds.has(question._id) || hiddenIds.has(question._id)) return false;
			if (!isQuestionAllowedByPreferences(question, preferenceFilters)) return false;
			return true;
		};
		const wasShownRecently = (question: Doc<"questions">) => question.lastShownAt !== undefined && question.lastShownAt >= sevenDaysAgo;

		const styleIds = new Set<string>(args.anchoredStyleId ? [args.anchoredStyleId.toString()] : []);
		const toneIds = new Set<string>(args.anchoredToneId ? [args.anchoredToneId.toString()] : []);
		const topicIds = new Set<string>(args.anchoredTopicId ? [args.anchoredTopicId.toString()] : []);
		let styleSlug: string | undefined;
		let toneSlug: string | undefined;
		let topicSlug: string | undefined;

		if (args.anchoredStyleId) {
			const anchor = await ctx.db.get(args.anchoredStyleId);
			styleSlug = anchor?.slug ?? anchor?.id;
			if (anchor && styleSlug) {
				const versions = await ctx.db
					.query("styles")
					.withIndex("by_slug", (q) => q.eq("slug", styleSlug))
					.collect();
				for (const version of versions) {
					styleIds.add(version._id.toString());
				}
			}
		}
		if (args.anchoredToneId) {
			const anchor = await ctx.db.get(args.anchoredToneId);
			toneSlug = anchor?.slug ?? anchor?.id;
			if (anchor && toneSlug) {
				const versions = await ctx.db
					.query("tones")
					.withIndex("by_slug", (q) => q.eq("slug", toneSlug))
					.collect();
				for (const version of versions) {
					toneIds.add(version._id.toString());
				}
			}
		}
		if (args.anchoredTopicId) {
			const anchor = await ctx.db.get(args.anchoredTopicId);
			topicSlug = anchor?.slug ?? anchor?.id;
			if (anchor && topicSlug) {
				const versions = await ctx.db
					.query("topics")
					.withIndex("by_slug", (q) => q.eq("slug", topicSlug))
					.collect();
				for (const version of versions) {
					topicIds.add(version._id.toString());
				}
			}
		}

		const matchesSlugOrVersion = (questionId: string | undefined, questionSlug: string | undefined, legacySlug: string | undefined, versionIds: Set<string>, anchorSlug: string | undefined) =>
			!!((questionId && versionIds.has(questionId)) || (anchorSlug && (questionSlug === anchorSlug || legacySlug === anchorSlug)));
		const getAnchorScore = (question: Doc<"questions">) => {
			let score = 0;
			if (args.anchoredStyleId && matchesSlugOrVersion(question.styleId?.toString(), question.styleSlug, question.style, styleIds, styleSlug)) score++;
			if (args.anchoredToneId && matchesSlugOrVersion(question.toneId?.toString(), question.toneSlug, question.tone, toneIds, toneSlug)) score++;
			if (args.anchoredTopicId && matchesSlugOrVersion(question.topicId?.toString(), question.topicSlug, question.topic, topicIds, topicSlug)) score++;
			return score;
		};

		const allPublic = await ctx.db
			.query("questions")
			.withIndex("by_status", (q) => q.eq("status", "public"))
			.filter(applyFilters)
			.take(1000);
		const anchorMatchPool = new Map<Id<"questions">, Doc<"questions">>();
		for (const question of allPublic) {
			if (getAnchorScore(question) > 0) anchorMatchPool.set(question._id, question);
		}

		for (const styleId of styleIds) {
			const matches = await ctx.db
				.query("questions")
				.withIndex("by_styleId_status", (q) => q.eq("styleId", styleId as Id<"styles">).eq("status", "public"))
				.filter(applyFilters)
				.take(100);
			for (const question of matches) anchorMatchPool.set(question._id, question);
		}
		for (const toneId of toneIds) {
			const matches = await ctx.db
				.query("questions")
				.withIndex("by_toneId_status", (q) => q.eq("toneId", toneId as Id<"tones">).eq("status", "public"))
				.filter(applyFilters)
				.take(100);
			for (const question of matches) anchorMatchPool.set(question._id, question);
		}
		for (const topicId of topicIds) {
			const matches = await ctx.db
				.query("questions")
				.withIndex("by_topicId_status", (q) => q.eq("topicId", topicId as Id<"topics">).eq("status", "public"))
				.filter(applyFilters)
				.take(100);
			for (const question of matches) anchorMatchPool.set(question._id, question);
		}

		// A question is in only if it matches every active filter; ones not shown in the last
		// week come first.
		const matching = shuffle(
			Array.from(anchorMatchPool.values()).filter(
				(question) => isVisible(question) && getAnchorScore(question) === activeAnchorCount,
			),
		).sort((left, right) => Number(wasShownRecently(left)) - Number(wasShownRecently(right)));
		const selectedAnchored = matching.slice(0, args.count);

		return {
			questions: selectedAnchored,
			anchoredMatchCount: selectedAnchored.length,
			targetAnchoredCount,
		};
	},
});

// Get the time range of all questions for randomization
export const getQuestionTimeRange = internalQuery({
	args: {},
	returns: v.object({
		minTime: v.number(),
		maxTime: v.number(),
	}),
	handler: async (ctx) => {
		const firstQ = await ctx.db.query("questions").withIndex("by_creation_time").order("asc").first();
		const lastQ = await ctx.db.query("questions").withIndex("by_creation_time").order("desc").first();
		return {
			minTime: firstQ?._creationTime ?? 0,
			maxTime: lastQ?._creationTime ?? 0,
		};
	},
});

async function getNewsletterPreferenceFilters(
	ctx: QueryCtx,
	userId: Id<"users">,
): Promise<QuestionPreferenceFilters> {
	const [userHiddenStyles, userHiddenTones] = await Promise.all([
		ctx.db
			.query("userStyles")
			.withIndex("by_userId_status", (q) =>
				q.eq("userId", userId).eq("status", "hidden"),
			)
			.collect(),
		ctx.db
			.query("userTones")
			.withIndex("by_userId_status", (q) =>
				q.eq("userId", userId).eq("status", "hidden"),
			)
			.collect(),
	]);

	return await resolveQuestionPreferenceFilters(
		ctx,
		userHiddenStyles.map((style) => style.styleId),
		userHiddenTones.map((tone) => tone.toneId),
	);
}

function isQuestionEligibleForNewsletter(
	question: Doc<"questions">,
	filters: QuestionPreferenceFilters,
): boolean {
	if (!question.text || isRetiredQuestion(question)) {
		return false;
	}
	if (
		question.status !== "approved" &&
		question.status !== "public" &&
		question.status !== undefined
	) {
		return false;
	}
	return isQuestionAllowedByPreferences(question, filters);
}

export const getUnseenQuestionIdsForUser = internalQuery({
	args: {
		userId: v.id("users"),
		count: v.optional(v.number()),
	},
	returns: v.array(v.id("questions")),
	handler: async (ctx, args) => {
		const { userId, count } = args;
		const unseenUserQuestions = ctx.db
			.query("userQuestions")
			.withIndex("by_userId_status_updatedAt", (q) =>
				q.eq("userId", userId).eq("status", "unseen")
			);
		const filters = await getNewsletterPreferenceFilters(ctx, userId);
		const questionIds: Id<"questions">[] = [];

		for await (const userQuestion of unseenUserQuestions) {
			const question = await ctx.db.get(userQuestion.questionId);
			if (!question || !isQuestionEligibleForNewsletter(question, filters)) {
				continue;
			}

			questionIds.push(question._id);
			if (count !== undefined && questionIds.length >= count) {
				break;
			}
		}

		return questionIds;
	},
});

export const getFirstEligibleNewsletterQuestionForUser = internalQuery({
	args: {
		userId: v.id("users"),
		questionIds: v.array(v.id("questions")),
		excludedQuestionIds: v.array(v.id("questions")),
	},
	returns: questionByIdResultValidator,
	handler: async (ctx, args) => {
		const filters = await getNewsletterPreferenceFilters(ctx, args.userId);
		const excludedQuestionIds = new Set(
			args.excludedQuestionIds.map((questionId) => questionId.toString()),
		);

		for (const questionId of args.questionIds) {
			if (excludedQuestionIds.has(questionId.toString())) {
				continue;
			}

			const question = await ctx.db.get(questionId);
			if (!question || !isQuestionEligibleForNewsletter(question, filters)) {
				continue;
			}

			return question;
		}

		return null;
	},
});

export const getSentQuestionsForUser = internalQuery({
	args: {
		userId: v.id("users"),
	},
	returns: v.array(v.id("questions")),
	handler: async (ctx, args) => {
		const { userId } = args;
		const sentQuestions = await ctx.db
			.query("userQuestions")
			.withIndex("by_userId_status_updatedAt", (q) =>
				q.eq("userId", userId).eq("status", "sent")
			)
			.collect();
		return sentQuestions.map((q) => q.questionId);
	},
});


export const getQuestionForNewsletter = internalQuery({
	args: {
		userId: v.id("users"),
		randomSeed: v.optional(v.float64()),
	},
	returns: v.union(v.null(), v.any()),
	handler: async (ctx, args) => {
		const { userId, randomSeed } = args;
		const user = await ctx.db.get(userId);
		if (!user) {
			return null;
		}
		const preferenceFilters = await getNewsletterPreferenceFilters(ctx, userId);

		// PRIORITY 1: Check for unseen pool questions first
		const unseenUserQuestions = ctx.db
			.query("userQuestions")
			.withIndex("by_userId_status_updatedAt", (q) =>
				q.eq("userId", userId).eq("status", "unseen")
			)
			.order("asc");

		for await (const unseenUserQuestion of unseenUserQuestions) {
			const unseenQuestion = await ctx.db.get(unseenUserQuestion.questionId);
			if (unseenQuestion && isQuestionEligibleForNewsletter(unseenQuestion, preferenceFilters)) {
				return unseenQuestion;
			}
		}

		// FALLBACK: Random selection from pool
		const userQuestions = await ctx.db.query("userQuestions")
			.withIndex("by_userId", (q) => q.eq("userId", userId))
			.collect();
		const seenIds = new Set(userQuestions.map((uq) => uq.questionId));

		const rawCandidates = await ctx.db
			.query("questions")
			.withIndex("by_prunedAt_status_text", (q) => q.eq("prunedAt", undefined))
			.filter((q: any) => q.and(
				q.neq(q.field("text"), undefined),
				q.or(q.eq(q.field("status"), "approved"), q.eq(q.field("status"), "public"), q.eq(q.field("status"), undefined)),
			))
			.take(1000);

		const candidates = rawCandidates
			.filter((q) => !seenIds.has(q._id))
			.filter((q) => isQuestionEligibleForNewsletter(q, preferenceFilters))
			.slice(0, 50);

		if (candidates.length === 0) {
			return null;
		}

		const seed = randomSeed ?? Math.random();
		const normalizedSeed = seed - Math.floor(seed);
		const randomIndex = Math.floor(normalizedSeed * candidates.length);
		return candidates[randomIndex];
	},
});


/** Returns false when the question was deleted while its email was being prepared. */
export const markUserQuestionAsSent = internalMutation({
	args: {
		userId: v.id("users"),
		questionId: v.id("questions"),
	},
	returns: v.boolean(),
	handler: async (ctx, args) => {	
		if (!(await ctx.db.get(args.questionId))) return false;
		const userQuestion = await ctx.db
			.query("userQuestions")
			.withIndex("by_userIdAndQuestionId", (q) => q.eq("userId", args.userId).eq("questionId", args.questionId))
			.first();
		if (userQuestion) {
			await ctx.db.patch(userQuestion._id, {
				status: "sent",
				updatedAt: Date.now(),
			});
			return true;
		}	

		await ctx.db.insert("userQuestions", {
			userId: args.userId,
			questionId: args.questionId,
			status: "sent",	
			viewDuration: 0,
			seenCount: 0,
			updatedAt: Date.now(),
		});
		return true;
	},
});

// Only this query can supply wording to the optional AI pass. Avoid sending
// already queued/reviewed pairs and choose only live shared library questions.
export const borderlineContext = internalQuery({
  args: { candidates: v.array(v.object({
    first: v.id("questions"), second: v.id("questions"), score: v.number(),
  })) },
  returns: v.object({
    examples: v.array(v.object({ pair: v.array(v.string()), label: v.string() })),
    candidates: v.array(v.object({
      first: v.id("questions"), second: v.id("questions"), score: v.number(), pair: v.array(v.string()),
    })),
  }),
  handler: async (ctx, { candidates }) => {
    const examples = examplesForPrompt(await reviewedPairs(ctx));
    const eligible = [];
    if (examples.length) {
      for (const candidate of candidates.slice(0, 80)) {
        const { first, second } = candidate;
        const { uniqueKey } = duplicateGroup([first, second]);
        const existing = await ctx.db.query("duplicateDetections")
          .withIndex("by_uniqueKey", q => q.eq("uniqueKey", uniqueKey)).first();
        if (existing) continue;
        const a = await ctx.db.get(first);
        const b = await ctx.db.get(second);
        if (a?.duplicateOf || b?.duplicateOf) continue;
        const left = publicLibraryText(a);
        const right = publicLibraryText(b);
        if (!left || !right) continue;
        eligible.push({ ...candidate, pair: [left, right] });
        if (eligible.length === 12) break;
      }
    }
    return { examples, candidates: eligible };
  },
});
