import type { Doc } from "../_generated/dataModel.js";
import type { QueryCtx } from "../_generated/server.js";
import { occasionSpanish } from "../data/occasionSpanish.js";
import { questionWording } from "./occasionQuestions.js";
import { isQuestionPublic, withoutVerdict } from "./questionAccess.js";

export async function spanishForReview(ctx: QueryCtx, question: Doc<"questions">) {
  if (!isQuestionPublic(question)) return null;
  const source = questionWording(question);
  if (!source) return null;
  const row = await ctx.db.query("questionTranslations")
    .withIndex("by_questionId_and_language", (q) => q.eq("questionId", question._id).eq("language", "es"))
    .unique();
  if (!row) {
    const text = occasionSpanish.get(source);
    return text ? { text, status: "starter" as const } : null;
  }
  const status = row.sourceText !== source ? "outdated" : row.published ? "published" : "hidden";
  return { text: row.text, status };
}

export async function publicSpanish(ctx: QueryCtx, question: Doc<"questions">) {
  const translation = await spanishForReview(ctx, question);
  return translation?.status === "starter" || translation?.status === "published"
    ? translation.text
    : undefined;
}

export async function translatedQuestion<T extends Doc<"questions">>(ctx: QueryCtx, question: T) {
  const spanish = await publicSpanish(ctx, question);
  return { ...withoutVerdict(question), ...(spanish && { spanish }) };
}
