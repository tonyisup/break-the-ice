import { v } from "convex/values";
import { query, type QueryCtx } from "../_generated/server.js";
import type { Doc } from "../_generated/dataModel.js";
import { publicSpanish, translatedQuestion } from "../lib/questionTranslations.js";
import { createLabelResolver, readListableQuestions } from "../lib/occasionQuestions.js";
import { isQuestionAllowedByPreferences, resolveQuestionPreferenceFilters } from "../lib/questionPreferences.js";
import { shuffleWithSeed } from "../lib/random.js";
import { MAX_OCCASION_SAMPLES } from "../lib/occasions.js";

/*
 * The published occasion decks, as the public pages and the feed read them. Drafts are only
 * visible in the admin portal (admin/occasions.ts).
 */

const MAX_DECK_BATCH = 20;

const labelValidator = v.union(v.null(), v.object({ name: v.string(), color: v.string() }));

const occasionSummary = v.object({
  slug: v.string(),
  name: v.string(),
  shortName: v.string(),
  tagline: v.string(),
  accentColor: v.string(),
  icon: v.string(),
  // The first public sample card's text, for the /occasions grid.
  preview: v.string(),
  previewSpanish: v.optional(v.string()),
});

async function publishedBySlug(ctx: QueryCtx, slug: string): Promise<Doc<"occasions"> | null> {
  const occasion = await ctx.db
    .query("occasions")
    .withIndex("by_slug", (q) => q.eq("slug", slug))
    .unique();
  return occasion?.status === "published" ? occasion : null;
}

/**
 * Every published occasion visitors can see, in the admin's order. One whose sample cards have
 * all stopped being public is left out until the admin stars another (see occasionPublishBlockers).
 */
export const listOccasions = query({
  args: {},
  returns: v.array(occasionSummary),
  handler: async (ctx) => {
    const occasions = await ctx.db
      .query("occasions")
      .withIndex("by_status_and_order", (q) => q.eq("status", "published"))
      .collect();
    const listed = await Promise.all(
      occasions.map(async (occasion) => {
        const [preview] = await readListableQuestions(ctx, occasion.sampleQuestionIds);
        if (!preview) return null;
        const previewSpanish = await publicSpanish(ctx, preview);
        return {
          slug: occasion.slug,
          name: occasion.name,
          shortName: occasion.shortName,
          tagline: occasion.tagline,
          accentColor: occasion.accentColor,
          icon: occasion.icon,
          preview: preview.text,
          ...(previewSpanish && { previewSpanish }),
        };
      }),
    );
    return listed.filter((occasion) => occasion !== null);
  },
});

/** One visible occasion's page: its copy and sample cards. Null when there is none. */
export const getOccasion = query({
  args: { slug: v.string() },
  returns: v.union(
    v.null(),
    v.object({
      slug: v.string(),
      name: v.string(),
      shortName: v.string(),
      tagline: v.string(),
      seoTitle: v.string(),
      seoDescription: v.string(),
      heroHeading: v.string(),
      heroCopy: v.string(),
      accentColor: v.string(),
      icon: v.string(),
      tips: v.array(v.string()),
      sampleCards: v.array(
        v.object({
          _id: v.id("questions"),
          text: v.string(),
          spanish: v.optional(v.string()),
          style: labelValidator,
          tone: labelValidator,
          topic: labelValidator,
        }),
      ),
    }),
  ),
  handler: async (ctx, { slug }) => {
    const occasion = await publishedBySlug(ctx, slug);
    if (!occasion) return null;
    const labelsOf = createLabelResolver(ctx);
    // Capped here too: a pruned sample that comes back can push the stored list past the limit.
    const samples = (await readListableQuestions(ctx, occasion.sampleQuestionIds)).slice(0, MAX_OCCASION_SAMPLES);
    if (samples.length === 0) return null;
    const sampleCards = await Promise.all(
      samples.map(async (question) => {
        const spanish = await publicSpanish(ctx, question);
        return { _id: question._id, text: question.text, ...(spanish && { spanish }), ...(await labelsOf(question)) };
      }),
    );
    return {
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
      sampleCards,
    };
  },
});

/**
 * The next cards of a published occasion's deck for the feed: questions the reader hasn't
 * seen or hidden, outside their hidden styles and tones, shuffled by `randomSeed`.
 * `remaining` is how many such questions are left after this batch; at 0 the deck is done.
 */
export const getOccasionDeck = query({
  args: {
    slug: v.string(),
    count: v.number(),
    seen: v.optional(v.array(v.id("questions"))),
    hidden: v.optional(v.array(v.id("questions"))),
    hiddenStyles: v.optional(v.array(v.id("styles"))),
    hiddenTones: v.optional(v.array(v.id("tones"))),
    randomSeed: v.optional(v.number()),
  },
  returns: v.union(
    v.null(),
    v.object({ questions: v.array(v.any()), remaining: v.number() }),
  ),
  handler: async (ctx, args) => {
    const occasion = await publishedBySlug(ctx, args.slug);
    if (!occasion || (await readListableQuestions(ctx, occasion.sampleQuestionIds)).length === 0) return null;
    const skip = new Set<string>([...(args.seen ?? []), ...(args.hidden ?? [])]);
    const preferences = await resolveQuestionPreferenceFilters(ctx, args.hiddenStyles ?? [], args.hiddenTones ?? []);
    const unseenIds = occasion.questionIds.filter((id) => !skip.has(id));
    const candidates = (await readListableQuestions(ctx, unseenIds)).filter((question) =>
      isQuestionAllowedByPreferences(question, preferences),
    );
    shuffleWithSeed(candidates, args.randomSeed);
    const count = Math.max(0, Math.min(MAX_DECK_BATCH, Math.floor(args.count)));
    return {
      questions: await Promise.all(candidates.slice(0, count).map((question) => translatedQuestion(ctx, question))),
      remaining: Math.max(0, candidates.length - count),
    };
  },
});
