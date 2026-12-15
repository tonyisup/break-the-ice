import { spanishForReview } from "../lib/questionTranslations.js";
import { isPersonalDraft } from "../lib/questionAccess.js";
import { ConvexError, v } from "convex/values";
import { mutation, query, type QueryCtx } from "../_generated/server.js";
import type { Doc, Id } from "../_generated/dataModel.js";
import { ensureAdmin } from "../auth.js";
import {
  DEFAULT_OCCASION_ACCENT,
  MAX_OCCASION_QUESTIONS,
  MAX_OCCASION_SAMPLES,
  OCCASION_FIELD_LIMITS,
  normalizeOccasionCopy,
  occasionCopyErrors,
  occasionCopyFields,
  occasionPublishBlockers,
  occasionStatus,
  type OccasionCopy,
  type OccasionDeckCounts,
} from "../lib/occasions.js";
import { createLabelResolver, isListableQuestion, questionWording, readListableQuestions } from "../lib/occasionQuestions.js";

/*
 * Curating occasion decks: their page copy, which library questions each holds, which of
 * those are the page's sample cards, their order and whether they are live.
 */

/**
 * The library picker lists at most this many public questions, newest first. It reads up to
 * this many per status, so it stays well inside a query's read limits.
 */
const MAX_PICKABLE_QUESTIONS = 2000;

const fail = (message: string): never => {
  throw new ConvexError(message);
};

async function getOccasionOrFail(ctx: QueryCtx, id: Id<"occasions">): Promise<Doc<"occasions">> {
  return (await ctx.db.get(id)) ?? fail("That occasion no longer exists.");
}

async function slugTaken(ctx: QueryCtx, slug: string, except?: Id<"occasions">): Promise<boolean> {
  const existing = await ctx.db
    .query("occasions")
    .withIndex("by_slug", (q) => q.eq("slug", slug))
    .first();
  return existing !== null && existing._id !== except;
}

const KEEP_A_SAMPLE =
  "Visitors see a published occasion only while it has a public sample card. Star another question first, or unpublish it.";

/** How many of these deck questions, and of these sample cards, are public. */
async function deckCounts(
  ctx: QueryCtx,
  questionIds: Id<"questions">[],
  sampleQuestionIds: Id<"questions">[],
): Promise<OccasionDeckCounts> {
  const listable = new Set<string>((await readListableQuestions(ctx, questionIds)).map((question) => question._id));
  return {
    publicQuestions: listable.size,
    publicSamples: sampleQuestionIds.filter((id) => listable.has(id)).length,
  };
}

const copyOf = (occasion: Doc<"occasions">): OccasionCopy => ({
  slug: occasion.slug,
  name: occasion.name,
  shortName: occasion.shortName,
  tagline: occasion.tagline,
  seoTitle: occasion.seoTitle,
  seoDescription: occasion.seoDescription,
  heroHeading: occasion.heroHeading,
  heroCopy: occasion.heroCopy,
  accentColor: occasion.accentColor,
  icon: occasion.icon,
  tips: occasion.tips,
});

/** Every occasion, drafts too, in display order, with how full each deck is. */
export const listOccasionsAdmin = query({
  args: {},
  returns: v.array(v.any()),
  handler: async (ctx) => {
    await ensureAdmin(ctx);
    const occasions = await ctx.db.query("occasions").withIndex("by_order").collect();
    return await Promise.all(
      occasions.map(async (occasion) => {
        const listable = await readListableQuestions(ctx, occasion.questionIds);
        const listableIds = new Set(listable.map((question) => question._id));
        return {
          _id: occasion._id,
          slug: occasion.slug,
          name: occasion.name,
          tagline: occasion.tagline,
          icon: occasion.icon,
          accentColor: occasion.accentColor,
          status: occasion.status,
          order: occasion.order,
          updatedAt: occasion.updatedAt,
          questionCount: occasion.questionIds.length,
          publicQuestionCount: listable.length,
          sampleCount: occasion.sampleQuestionIds.filter((id) => listableIds.has(id)).length,
          publishBlockers: occasionPublishBlockers(copyOf(occasion), {
            publicQuestions: listable.length,
            publicSamples: occasion.sampleQuestionIds.filter((id) => listableIds.has(id)).length,
          }),
        };
      }),
    );
  },
});

/** One occasion with its questions, each marked as public or not and as a sample or not. */
export const getOccasionAdmin = query({
  // A string, so a mistyped id in the editor's URL reads as "no such occasion".
  args: { id: v.string() },
  returns: v.any(),
  handler: async (ctx, args) => {
    await ensureAdmin(ctx);
    const id = ctx.db.normalizeId("occasions", args.id);
    const occasion = id ? await ctx.db.get(id) : null;
    if (!occasion) return null;
    const labelsOf = createLabelResolver(ctx);
    const samples = new Set<string>(occasion.sampleQuestionIds);
    const rows = await Promise.all(occasion.questionIds.map((questionId) => ctx.db.get(questionId)));
    const questions = await Promise.all(
      occasion.questionIds.map(async (questionId, index) => {
        const row = rows[index];
        const question = row && !isPersonalDraft(row) ? row : null;
        return {
          _id: questionId,
          // A deleted question is stripped from decks; this covers one deleted some other way.
          text: question ? questionWording(question) : "(deleted question)",
          spanish: question ? await spanishForReview(ctx, question) : null,
          status: question?.status ?? "deleted",
          isPublic: isListableQuestion(question),
          isSample: samples.has(questionId),
          totalLikes: question?.totalLikes ?? 0,
          totalShows: question?.totalShows ?? 0,
          ...(question ? await labelsOf(question) : { style: null, tone: null, topic: null }),
        };
      }),
    );
    return {
      ...occasion,
      questions,
      publishBlockers: occasionPublishBlockers(copyOf(occasion), {
        publicQuestions: questions.filter((question) => question.isPublic).length,
        publicSamples: questions.filter((question) => question.isPublic && question.isSample).length,
      }),
    };
  },
});

/**
 * The public library, newest first, for picking an occasion's questions: each question's
 * text, labels and engagement. `truncated` is set when there were more than the page lists.
 */
export const listPickableQuestions = query({
  args: {},
  returns: v.object({ questions: v.array(v.any()), truncated: v.boolean() }),
  handler: async (ctx) => {
    await ensureAdmin(ctx);
    const read = (status: "public" | "approved" | undefined) =>
      ctx.db
        .query("questions")
        .withIndex("by_status", (q) => q.eq("status", status))
        .order("desc")
        .take(MAX_PICKABLE_QUESTIONS + 1);
    const batches = await Promise.all([read("public"), read("approved"), read(undefined)]);
    const all = batches
      .flat()
      .filter(isListableQuestion)
      .sort((a, b) => b._creationTime - a._creationTime);
    const listed = all.slice(0, MAX_PICKABLE_QUESTIONS);
    const labelsOf = createLabelResolver(ctx);
    const questions = await Promise.all(
      listed.map(async (question) => ({
        _id: question._id,
        text: questionWording(question),
        totalLikes: question.totalLikes,
        totalShows: question.totalShows,
        ...(await labelsOf(question)),
      })),
    );
    return { questions, truncated: all.length > MAX_PICKABLE_QUESTIONS };
  },
});

/** Starts a draft occasion with only a name and URL name; the rest is filled in later. */
export const createOccasion = mutation({
  args: { name: v.string(), slug: v.string() },
  returns: v.id("occasions"),
  handler: async (ctx, args) => {
    await ensureAdmin(ctx);
    const name = args.name.trim();
    const copy = normalizeOccasionCopy({
      slug: args.slug,
      name,
      // A name too long for the short-name field starts it empty; publishing asks for one.
      shortName: name.length <= OCCASION_FIELD_LIMITS.shortName ? name : "",
      tagline: "",
      seoTitle: "",
      seoDescription: "",
      heroHeading: "",
      heroCopy: "",
      accentColor: DEFAULT_OCCASION_ACCENT,
      icon: "sparkles",
      tips: [],
    });
    const errors = occasionCopyErrors(copy);
    if (errors.length) fail(errors.join(" "));
    if (await slugTaken(ctx, copy.slug)) fail(`Another occasion already uses /occasions/${copy.slug}.`);
    const last = await ctx.db.query("occasions").withIndex("by_order").order("desc").first();
    return await ctx.db.insert("occasions", {
      ...copy,
      questionIds: [],
      sampleQuestionIds: [],
      status: "draft",
      order: (last?.order ?? -1) + 1,
      updatedAt: Date.now(),
    });
  },
});

/** Saves an occasion's page copy. Its URL name can change only while it is a draft. */
export const updateOccasion = mutation({
  args: { id: v.id("occasions"), ...occasionCopyFields },
  returns: v.null(),
  handler: async (ctx, { id, ...fields }) => {
    await ensureAdmin(ctx);
    const occasion = await getOccasionOrFail(ctx, id);
    const copy = normalizeOccasionCopy(fields);
    const errors = occasionCopyErrors(copy);
    if (errors.length) fail(errors.join(" "));
    if (copy.slug !== occasion.slug) {
      if (occasion.status === "published") {
        fail("Unpublish the occasion before changing its URL; links to the old one would break.");
      }
      if (await slugTaken(ctx, copy.slug, id)) fail(`Another occasion already uses /occasions/${copy.slug}.`);
    }
    if (occasion.status === "published") {
      const blockers = occasionPublishBlockers(copy, await deckCounts(ctx, occasion.questionIds, occasion.sampleQuestionIds));
      if (blockers.length) fail(`A published occasion needs all of its page copy. ${blockers.join(" ")}`);
    }
    await ctx.db.patch(id, { ...copy, updatedAt: Date.now() });
    return null;
  },
});

/** Publishes or unpublishes an occasion. Publishing needs its page copy and a public sample card. */
export const setOccasionStatus = mutation({
  args: { id: v.id("occasions"), status: occasionStatus },
  returns: v.null(),
  handler: async (ctx, { id, status }) => {
    await ensureAdmin(ctx);
    const occasion = await getOccasionOrFail(ctx, id);
    if (status === "published") {
      const blockers = occasionPublishBlockers(
        copyOf(occasion),
        await deckCounts(ctx, occasion.questionIds, occasion.sampleQuestionIds),
      );
      if (blockers.length) fail(`Not ready to publish. ${blockers.join(" ")}`);
    }
    await ctx.db.patch(id, { status, updatedAt: Date.now() });
    return null;
  },
});

/** Adds public questions to the end of a deck, skipping ones it already holds. */
export const addOccasionQuestions = mutation({
  args: { id: v.id("occasions"), questionIds: v.array(v.id("questions")) },
  returns: v.object({ added: v.number(), skipped: v.number() }),
  handler: async (ctx, args) => {
    await ensureAdmin(ctx);
    const occasion = await getOccasionOrFail(ctx, args.id);
    const held = new Set<string>(occasion.questionIds);
    const toAdd: Id<"questions">[] = [];
    for (const questionId of args.questionIds) {
      if (held.has(questionId)) continue;
      const question = await ctx.db.get(questionId);
      if (!isListableQuestion(question)) continue;
      held.add(questionId);
      toAdd.push(questionId);
    }
    if (occasion.questionIds.length + toAdd.length > MAX_OCCASION_QUESTIONS) {
      fail(`A deck holds at most ${MAX_OCCASION_QUESTIONS} questions.`);
    }
    if (toAdd.length) {
      await ctx.db.patch(args.id, { questionIds: [...occasion.questionIds, ...toAdd], updatedAt: Date.now() });
    }
    return { added: toAdd.length, skipped: args.questionIds.length - toAdd.length };
  },
});

/**
 * Takes questions out of a deck (and its sample cards). A published deck keeps at least one
 * public sample card; unpublish it to empty it.
 */
export const removeOccasionQuestions = mutation({
  args: { id: v.id("occasions"), questionIds: v.array(v.id("questions")) },
  returns: v.null(),
  handler: async (ctx, args) => {
    await ensureAdmin(ctx);
    const occasion = await getOccasionOrFail(ctx, args.id);
    const removing = new Set<string>(args.questionIds);
    const questionIds = occasion.questionIds.filter((id) => !removing.has(id));
    const sampleQuestionIds = occasion.sampleQuestionIds.filter((id) => !removing.has(id));
    if (occasion.status === "published") {
      const deck = await deckCounts(ctx, questionIds, sampleQuestionIds);
      if (deck.publicQuestions === 0) {
        fail("A published deck needs at least one public question. Unpublish it first to empty it.");
      }
      if (deck.publicSamples === 0) fail(KEEP_A_SAMPLE);
    }
    await ctx.db.patch(args.id, {
      questionIds,
      sampleQuestionIds,
      updatedAt: Date.now(),
    });
    return null;
  },
});

/** Shows a deck question as a sample card on the occasion page, or stops showing it. */
export const setOccasionSample = mutation({
  args: { id: v.id("occasions"), questionId: v.id("questions"), isSample: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { id, questionId, isSample }) => {
    await ensureAdmin(ctx);
    const occasion = await getOccasionOrFail(ctx, id);
    const current = occasion.sampleQuestionIds.filter((sampleId) => sampleId !== questionId);
    if (isSample) {
      if (!occasion.questionIds.includes(questionId)) fail("Add the question to the deck first.");
      if (!isListableQuestion(await ctx.db.get(questionId))) fail("Only a public question can be a sample card.");
      const listable = await readListableQuestions(ctx, current);
      if (listable.length >= MAX_OCCASION_SAMPLES) {
        fail(`An occasion shows at most ${MAX_OCCASION_SAMPLES} sample cards. Unstar one first.`);
      }
      current.push(questionId);
    } else if (occasion.status === "published" && (await readListableQuestions(ctx, current)).length === 0) {
      fail(KEEP_A_SAMPLE);
    }
    await ctx.db.patch(id, { sampleQuestionIds: current, updatedAt: Date.now() });
    return null;
  },
});

/** Reorders the sample cards; the list must hold exactly the current samples. */
export const reorderOccasionSamples = mutation({
  args: { id: v.id("occasions"), sampleQuestionIds: v.array(v.id("questions")) },
  returns: v.null(),
  handler: async (ctx, { id, sampleQuestionIds }) => {
    await ensureAdmin(ctx);
    const occasion = await getOccasionOrFail(ctx, id);
    const same =
      sampleQuestionIds.length === occasion.sampleQuestionIds.length &&
      new Set(sampleQuestionIds).size === sampleQuestionIds.length &&
      sampleQuestionIds.every((sampleId) => occasion.sampleQuestionIds.includes(sampleId));
    if (!same) fail("The sample cards changed meanwhile. Reload and try again.");
    await ctx.db.patch(id, { sampleQuestionIds, updatedAt: Date.now() });
    return null;
  },
});

/** Swaps an occasion with its neighbour in the display order. */
export const moveOccasion = mutation({
  args: { id: v.id("occasions"), direction: v.union(v.literal("up"), v.literal("down")) },
  returns: v.null(),
  handler: async (ctx, { id, direction }) => {
    await ensureAdmin(ctx);
    const occasions = await ctx.db.query("occasions").withIndex("by_order").collect();
    const index = occasions.findIndex((occasion) => occasion._id === id);
    if (index < 0) fail("That occasion no longer exists.");
    const otherIndex = direction === "up" ? index - 1 : index + 1;
    if (otherIndex < 0 || otherIndex >= occasions.length) return null;
    // Renumber all of them, so equal or missing orders from earlier writes settle too.
    const reordered = [...occasions];
    [reordered[index], reordered[otherIndex]] = [reordered[otherIndex], reordered[index]];
    await Promise.all(
      reordered.map((occasion, order) =>
        occasion.order === order ? null : ctx.db.patch(occasion._id, { order }),
      ),
    );
    return null;
  },
});

/** Deletes a draft occasion. A published one must be unpublished first. */
export const deleteOccasion = mutation({
  args: { id: v.id("occasions") },
  returns: v.null(),
  handler: async (ctx, { id }) => {
    await ensureAdmin(ctx);
    const occasion = await getOccasionOrFail(ctx, id);
    if (occasion.status === "published") fail("Unpublish the occasion before deleting it.");
    await ctx.db.delete(id);
    return null;
  },
});

/** A translation follows its question across decks. Never approve against changed wording. */
export const saveSpanish = mutation({
  args: {
    id: v.id("occasions"),
    questionId: v.id("questions"),
    sourceText: v.string(),
    text: v.string(),
    published: v.boolean(),
  },
  returns: v.null(),
  handler: async (ctx, { id, questionId, sourceText, text, published }) => {
    await ensureAdmin(ctx);
    const occasion = await getOccasionOrFail(ctx, id);
    const question = await ctx.db.get(questionId);
    if (!occasion.questionIds.includes(questionId) || !isListableQuestion(question)) {
      return fail("This question is no longer public in this deck.");
    }
    if (questionWording(question) !== sourceText) return fail("The English changed. Review it again before saving.");
    text = text.trim();
    if (!text || text.length > 500) return fail("Enter a Spanish translation of 1 to 500 characters.");
    const existing = await ctx.db.query("questionTranslations")
      .withIndex("by_questionId_and_language", (q) => q.eq("questionId", questionId).eq("language", "es"))
      .unique();
    const fields = { sourceText, text, published };
    if (existing) await ctx.db.patch(existing._id, fields);
    else await ctx.db.insert("questionTranslations", { questionId, language: "es", ...fields });
    return null;
  },
});
