import { v } from "convex/values";
import { internalMutation, type QueryCtx } from "../_generated/server.js";
import type { Doc } from "../_generated/dataModel.js";
import { OCCASION_SEEDS, type OccasionSeed } from "../data/occasionSeeds.js";
import { MAX_OCCASION_QUESTIONS, RECOMMENDED_OCCASION_SAMPLES } from "../lib/occasions.js";
import { isListableQuestion } from "../lib/occasionQuestions.js";

/** Questions a seeded deck starts with, unless the run asks for another number. */
const DEFAULT_SEED_PREFILL = 30;
/** Public questions the seed reads per status to fill decks from. */
const SEED_SCAN_LIMIT = 3000;

type SeedFilterKey = "style" | "tone" | "topic";

function filedUnder(question: Doc<"questions">, key: SeedFilterKey, slug: string, ids: Set<string>): boolean {
  const id = key === "style" ? question.styleId : key === "tone" ? question.toneId : question.topicId;
  if (id && ids.has(id)) return true;
  const slugs =
    key === "style"
      ? [question.styleSlug, question.style]
      : key === "tone"
        ? [question.toneSlug, question.tone]
        : [question.topicSlug, question.topic];
  return slugs.includes(slug);
}

async function idsOfEveryVersion(ctx: QueryCtx, key: SeedFilterKey, slug: string): Promise<Set<string>> {
  const table = key === "style" ? "styles" : key === "tone" ? "tones" : "topics";
  const rows = await ctx.db
    .query(table)
    .withIndex("by_slug", (q) => q.eq("slug", slug))
    .collect();
  return new Set(rows.map((row) => row._id as string));
}

/**
 * Copies the occasions the app shipped with (data/occasionSeeds.ts) into the occasions table,
 * skipping any URL name that already exists, so it is safe to run again. Each new deck starts
 * with up to `prefill` of the best-liked public questions under the style, tone or topic it
 * used to show, the first four as sample cards. A deck that finds questions is published, so
 * the live pages keep working; one that finds none stays a draft.
 *
 * Run: npx convex run internal/occasions:seedOccasions '{"dryRun": true}'
 */
export const seedOccasions = internalMutation({
  args: { dryRun: v.boolean(), prefill: v.optional(v.number()) },
  returns: v.object({
    dryRun: v.boolean(),
    created: v.array(v.object({ slug: v.string(), questions: v.number(), status: v.string() })),
    skipped: v.array(v.string()),
  }),
  handler: async (ctx, { dryRun, prefill }) => {
    const limit = Math.max(0, Math.min(MAX_OCCASION_QUESTIONS, Math.floor(prefill ?? DEFAULT_SEED_PREFILL)));
    const existing = await ctx.db.query("occasions").collect();
    const existingSlugs = new Set(existing.map((occasion) => occasion.slug));
    let nextOrder = existing.reduce((max, occasion) => Math.max(max, occasion.order), -1) + 1;

    const library = (
      await Promise.all(
        (["public", "approved", undefined] as const).map((status) =>
          ctx.db
            .query("questions")
            .withIndex("by_status", (q) => q.eq("status", status))
            .take(SEED_SCAN_LIMIT),
        ),
      )
    )
      .flat()
      .filter(isListableQuestion)
      .sort((a, b) => b.totalLikes - a.totalLikes || b.totalShows - a.totalShows || b._creationTime - a._creationTime);

    const created: { slug: string; questions: number; status: string }[] = [];
    const skipped: string[] = [];
    for (const seed of OCCASION_SEEDS as readonly OccasionSeed[]) {
      if (existingSlugs.has(seed.slug)) {
        skipped.push(seed.slug);
        continue;
      }
      const [key, slug] = Object.entries(seed.filters).find(([, value]) => value) as [SeedFilterKey, string];
      const ids = await idsOfEveryVersion(ctx, key, slug);
      const questionIds = library
        .filter((question) => filedUnder(question, key, slug, ids))
        .slice(0, limit)
        .map((question) => question._id);
      const status = questionIds.length > 0 ? "published" : "draft";
      created.push({ slug: seed.slug, questions: questionIds.length, status });
      if (dryRun) continue;
      const { filters: _filters, ...copy } = seed;
      await ctx.db.insert("occasions", {
        ...copy,
        tips: [...copy.tips],
        questionIds,
        sampleQuestionIds: questionIds.slice(0, RECOMMENDED_OCCASION_SAMPLES),
        status,
        order: nextOrder++,
        updatedAt: Date.now(),
      });
    }
    return { dryRun, created, skipped };
  },
});
