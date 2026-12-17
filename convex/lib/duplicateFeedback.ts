import type { Doc, Id } from "../_generated/dataModel.js";
import type { QueryCtx } from "../_generated/server.js";
import { cosineSimilarity } from "./embeddings.js";
import { isQuestionPublic, isUserWrittenQuestion } from "./questionAccess.js";
import { categoryForReason, duplicateLabels } from "./questionReviewValidators.js";

export function publicLibraryText(q: Doc<"questions"> | null) {
  if (!q || isUserWrittenQuestion(q) || !isQuestionPublic(q) || !q.text?.trim() || q.text.length > 300)
    return null;
  return q.text;
}

export type ReviewedPair = {
  pair: string[];
  duplicate: boolean;
  questionIds: Id<"questions">[];
  label: string;
};

// Read live documents as well as snapshots. A review is not permission to reuse
// text that has since changed, disappeared, or become private.
export async function reviewedPairs(ctx: QueryCtx, styles?: Set<Id<"styles">>) {
  const reviews = await ctx.db
    .query("questionReviews")
    .withIndex("by_source", (q) => q.eq("source", "duplicates"))
    .order("desc")
    .take(60);
  const pairs = await Promise.all(
    reviews.map(async (review): Promise<ReviewedPair | null> => {
      if (
        review.undoneAt !== undefined ||
        !review.detectionId ||
        (review.outcome !== "duplicates" && review.outcome !== "reject_duplicates")
      )
        return null;
      const duplicate = review.outcome === "duplicates";
      const detection = await ctx.db.get(review.detectionId);
      if (
        !detection ||
        detection.status !== (duplicate ? "approved" : "rejected") ||
        detection.questionIds.length !== 2
      )
        return null;
      const changes = await ctx.db
        .query("questionReviewChanges")
        .withIndex("by_reviewId", (q) => q.eq("reviewId", review._id))
        .take(3);
      if (changes.length !== 2) return null;
      const questions = await Promise.all(detection.questionIds.map((id) => ctx.db.get(id)));
      if (styles && !questions.some((q) => q?.styleId && styles.has(q.styleId))) return null;
      const pair: string[] = [];
      for (const q of questions) {
        const text = publicLibraryText(q);
        const before = changes.find((c) => c.questionId === q?._id)?.before;
        if (
          !text ||
          !before ||
          before.text !== text ||
          before.prunedAt !== undefined ||
          (before.status !== undefined && before.status !== "public" && before.status !== "approved")
        )
          break;
        pair.push(text);
      }
      if (pair.length !== 2) return null;
      // Older reviews have just the preset text. Never send free text or notes,
      // and let the action win if an admin chose a contradictory preset.
      const category = review.duplicateCategory ?? categoryForReason(review.reason);
      const label =
        category && (category === "distinct") === !duplicate
          ? duplicateLabels[category]
          : duplicate
            ? "Duplicate"
            : "Different questions";
      return { pair, duplicate, label, questionIds: detection.questionIds };
    }),
  );
  return pairs.filter((pair) => pair !== null);
}

export function examplesForPrompt(pairs: ReviewedPair[]) {
  return [true, false].flatMap((duplicate) =>
    pairs
      .filter((p) => p.duplicate === duplicate)
      .slice(0, 2)
      .map(({ pair, label }) => ({ pair, label })),
  );
}

type CalibrationSample = { duplicate: boolean; score: number };

// The scan can predate an edit. In the same snapshot as the wording checks,
// rescore from current vectors. syncReviewedEmbedding deletes old vectors on
// edit and addEmbedding checks the wording before installing a replacement.
export async function calibrationSamples(ctx: QueryCtx) {
  const pairs = await reviewedPairs(ctx);
  const samples = await Promise.all(
    pairs.map(async ({ questionIds, duplicate }) => {
      const [a, b] = await Promise.all(
        questionIds.map(async (id) => {
          const row = await ctx.db
            .query("question_embeddings")
            .withIndex("by_questionId", (q) => q.eq("questionId", id))
            .first();
          return row?.embedding;
        }),
      );
      if (!a || !b || a.length !== b.length || !a.some(Boolean) || !b.some(Boolean)) return null;
      const score = cosineSimilarity(a, b);
      return Number.isFinite(score) ? { duplicate, score } : null;
    }),
  );
  return samples.filter((sample) => sample !== null);
}

// Backtest only on the pairs admins saw. Equal weight for each class keeps a
// long run of approvals from drowning out the few distinct pairs, or vice versa.
export function calibrate(pairs: CalibrationSample[]) {
  const positives = pairs.filter((p) => p.duplicate).length;
  const negatives = pairs.length - positives;
  if (Math.min(positives, negatives) < 5) return null;
  const trials = Array.from({ length: 31 }, (_, i) => {
    const cutoff = (70 + i) / 100;
    const hits = pairs.filter((p) => p.duplicate && p.score > cutoff).length;
    const falseAlarms = pairs.filter((p) => !p.duplicate && p.score > cutoff).length;
    return { cutoff, hits, falseAlarms, value: hits * negatives - falseAlarms * positives };
  });
  const best = trials.sort(
    (a, b) => b.value - a.value || Math.abs(a.cutoff - 0.95) - Math.abs(b.cutoff - 0.95),
  )[0];
  if (best.value <= 0) return null;
  return { cutoff: best.cutoff, hits: best.hits, falseAlarms: best.falseAlarms, positives, negatives };
}
