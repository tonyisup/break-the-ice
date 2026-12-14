import type { Doc, Id } from "../_generated/dataModel.js";
import type { QueryCtx } from "../_generated/server.js";
import { isQuestionPublic } from "./questionAccess.js";
import { resolveTaxonomySlug } from "./taxonomyLookup.js";

export type TaxonomyLabel = { name: string; color: string };
export type QuestionLabels = {
  style: TaxonomyLabel | null;
  tone: TaxonomyLabel | null;
  topic: TaxonomyLabel | null;
};

const FALLBACK_COLOR = "#6B7280";

/**
 * Looks up the style, tone and topic names and colours of questions, reading each taxonomy
 * row once per instance. A question filed by id uses that version; one filed by slug only
 * uses the slug's current version.
 */
export function createLabelResolver(ctx: QueryCtx) {
  const cache = new Map<string, Promise<TaxonomyLabel | null>>();

  const resolve = <T extends "styles" | "tones" | "topics">(
    table: T,
    id: Id<T> | undefined,
    slug: string | undefined,
  ): Promise<TaxonomyLabel | null> => {
    const key = id ? `${table}:id:${id}` : slug ? `${table}:slug:${slug}` : null;
    if (!key) return Promise.resolve(null);
    let label = cache.get(key);
    if (!label) {
      label = (async () => {
        const row = (id ? await ctx.db.get(id) : await resolveTaxonomySlug(ctx.db, table, slug!)) as
          | { name: string; color?: string }
          | null;
        return row ? { name: row.name, color: row.color ?? FALLBACK_COLOR } : null;
      })();
      cache.set(key, label);
    }
    return label;
  };

  return async (question: Doc<"questions">): Promise<QuestionLabels> => {
    const [style, tone, topic] = await Promise.all([
      resolve("styles", question.styleId, question.styleSlug ?? question.style),
      resolve("tones", question.toneId, question.toneSlug ?? question.tone),
      resolve("topics", question.topicId, question.topicSlug ?? question.topic),
    ]);
    return { style, tone, topic };
  };
}

/**
 * A question's wording as the library shows it. Approving a question in the admin editor can
 * leave its wording in `customText`, so the rest of the app reads `text ?? customText` too.
 */
export function questionWording(question: Doc<"questions">): string {
  return question.text || question.customText || "";
}

/** A question anyone may see listed: public, not retired, with wording to show. */
export function isListableQuestion(question: Doc<"questions"> | null): question is Doc<"questions"> {
  return question !== null && Boolean(questionWording(question)) && isQuestionPublic(question) && question.status !== "pruned";
}

/** Reads the questions in order, keeping only the ones anyone may see listed, with `text` set to their wording. */
export async function readListableQuestions(
  ctx: QueryCtx,
  ids: Id<"questions">[],
): Promise<(Doc<"questions"> & { text: string })[]> {
  const rows = await Promise.all(ids.map((id) => ctx.db.get(id)));
  return rows.filter(isListableQuestion).map((question) => ({ ...question, text: questionWording(question) }));
}
