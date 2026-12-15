import { v } from "convex/values";
import { internalQuery, mutation } from "../_generated/server.js";
import type { Doc } from "../_generated/dataModel.js";
import { summarizeOccasions } from "../lib/curationMetrics.js";
import { canReadQuestion } from "../lib/questionAccess.js";
import { findSessionUser } from "../lib/users.js";

const MAX_ID_LENGTH = 64;

function pickTaxonomy(question: Doc<"questions">) {
  return { styleId: question.styleId, toneId: question.toneId, topicId: question.topicId };
}
const MAX_SLUG_LENGTH = 100;
const MAX_DWELL_MS = 10 * 60 * 1000;

export const interactionSurfaceValidator = v.union(
  v.literal("occasion"),
  v.literal("feed"),
);

export const interactionUiModeValidator = v.union(
  v.literal("deck"),
  v.literal("scroll"),
);

export const interactionInputMethodValidator = v.union(
  v.literal("gesture"),
  v.literal("button"),
  v.literal("keyboard"),
  v.literal("system"),
);

export const interactionActionValidator = v.union(
  v.literal("impression"),
  v.literal("like"),
  v.literal("unlike"),
  v.literal("pass"),
  v.literal("next"),
  v.literal("hide"),
  v.literal("share"),
  v.literal("undo"),
);

/**
 * Append one card interaction event to `questionInteractions`.
 * Kept separate from `recordAnalytics` / `userQuestions` so soft passes, neutral
 * advances, and rapid swipes never distort admin pruning metrics.
 */
export const recordQuestionInteraction = mutation({
  args: {
    eventId: v.string(),
    sessionId: v.optional(v.string()),
    deckRunId: v.string(),
    questionId: v.id("questions"),
    surface: interactionSurfaceValidator,
    occasionSlug: v.optional(v.string()),
    uiMode: interactionUiModeValidator,
    inputMethod: interactionInputMethodValidator,
    action: interactionActionValidator,
    position: v.number(),
    dwellMs: v.optional(v.number()),
    reversesEventId: v.optional(v.string()),
    deckSize: v.optional(v.number()),
    isReplay: v.optional(v.boolean()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const eventId = args.eventId.trim();
    const deckRunId = args.deckRunId.trim();
    if (
      eventId.length === 0 ||
      eventId.length > MAX_ID_LENGTH ||
      deckRunId.length === 0 ||
      deckRunId.length > MAX_ID_LENGTH
    ) {
      return null;
    }

    const identity = await ctx.auth.getUserIdentity();
    const user = identity ? await findSessionUser(ctx, identity) : null;
    const userId = user?._id;
    const rawSessionId = args.sessionId?.trim();
    // Signed-in events are tied only to the account; signed-out events require a consented session id.
    const sessionId =
      !identity && rawSessionId && rawSessionId.length <= MAX_ID_LENGTH
        ? rawSessionId
        : undefined;

    if (!userId && !sessionId) {
      return null;
    }

    const existing = await ctx.db
      .query("questionInteractions")
      .withIndex("by_eventId", (q) => q.eq("eventId", eventId))
      .first();
    if (existing) {
      return null;
    }

    const rawReverses = args.reversesEventId?.trim();
    const reversesEventId =
      args.action === "undo" && rawReverses && rawReverses.length <= MAX_ID_LENGTH
        ? rawReverses
        : undefined;

    // An undo retracts this reader's own earlier decision, so it must land even if the
    // question has since become unreadable (made private, retired or deleted). It reuses
    // the original event's snapshot instead of reading the question again.
    let snapshot: Pick<Doc<"questionInteractions">, "questionId" | "styleId" | "toneId" | "topicId"> | null = null;
    if (reversesEventId) {
      const original = await ctx.db
        .query("questionInteractions")
        .withIndex("by_eventId", (q) => q.eq("eventId", reversesEventId))
        .first();
      if (
        original &&
        original.userId === userId &&
        original.sessionId === sessionId &&
        original.deckRunId === deckRunId &&
        original.questionId === args.questionId &&
        original.surface === args.surface &&
        original.uiMode === args.uiMode
      ) {
        snapshot = original;
      }
    }
    if (!snapshot) {
      const question = await ctx.db.get(args.questionId);
      if (!question) return null;
      if (!(await canReadQuestion(ctx, question, userId))) return null;
      snapshot = { questionId: question._id, ...pickTaxonomy(question) };
    }

    const dwellMs =
      args.dwellMs !== undefined && Number.isFinite(args.dwellMs)
        ? Math.min(Math.max(Math.round(args.dwellMs), 0), MAX_DWELL_MS)
        : undefined;
    const position = Number.isFinite(args.position)
      ? Math.max(0, Math.floor(args.position))
      : 0;
    const rawSlug = args.occasionSlug?.trim();
    const occasionSlug =
      rawSlug && rawSlug.length <= MAX_SLUG_LENGTH ? rawSlug : undefined;
    await ctx.db.insert("questionInteractions", {
      eventId,
      userId,
      sessionId,
      deckRunId,
      questionId: snapshot.questionId,
      styleId: snapshot.styleId,
      toneId: snapshot.toneId,
      topicId: snapshot.topicId,
      surface: args.surface,
      occasionSlug,
      uiMode: args.uiMode,
      inputMethod: args.inputMethod,
      action: args.action,
      position,
      dwellMs,
      reversesEventId,
      deckSize: args.deckSize && Number.isSafeInteger(args.deckSize) && args.deckSize > position
        ? args.deckSize : undefined,
      isReplay: args.isReplay,
      createdAt: Date.now(),
    });

    return null;
  },
});

/** Bounded, aggregate-only diagnostics for the deck rollout. */
export const occasionMetrics = internalQuery({
  args: {},
  handler: async (ctx) => {
    const events = await ctx.db.query("questionInteractions").order("desc").take(2000);
    return summarizeOccasions(events);
  },
});
