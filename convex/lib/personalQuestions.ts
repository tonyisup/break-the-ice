import { ConvexError } from "convex/values";
import { defineRateLimits } from "convex-helpers/server/rateLimit";
import type { Doc, Id } from "../_generated/dataModel.js";
import type { MutationCtx } from "../_generated/server.js";
import { ERROR_CODES, ERROR_MESSAGES } from "../constants.js";

const HOUR = 60 * 60 * 1000;
const { rateLimit } = defineRateLimits({
  personalCreate: { kind: "fixed window", rate: 30, period: HOUR },
  personalSubmit: { kind: "fixed window", rate: 10, period: HOUR },
});

function normalized(value: string) {
  return value.normalize("NFKC").replace(/\p{Cf}/gu, "").trim().replace(/\s+/g, " ").toLowerCase();
}

// A local first pass before human review. Never send private drafts to a moderation service.
const contactOrLink = /@[\p{L}\p{N}_]|https?:\/\/|\bwww\.|\b[\w-]+\.(?:com|net|org|io|co|me|app)\b|(?:\d[ .()+-]*){10}|\b\d{3}-\d{2}-\d{4}\b/iu;
const abuse = /\b(?:fuck(?:ing|er|ed|s)?|shit(?:ty|head)?|assholes?|bitch(?:es)?|cunts?|kys|kill yourself|go die|i(?:'|’)ll kill you|porn(?:ography)?)\b/i;

export function screenSubmission(text: string, tags: readonly string[] = []) {
  for (const value of [text, ...tags]) {
    const content = normalized(value);
    if (contactOrLink.test(content)) {
      throw new ConvexError({ code: ERROR_CODES.QUESTION_CONTACT, message: ERROR_MESSAGES.QUESTION_CONTACT });
    }
    if (!content || abuse.test(content)) {
      throw new ConvexError({ code: ERROR_CODES.QUESTION_CONTENT, message: ERROR_MESSAGES.QUESTION_CONTENT });
    }
  }
}

/** Runs in the write transaction, so simultaneous submissions cannot race the checks. */
export async function checkPersonalWrite(
  ctx: MutationCtx,
  authorId: Id<"users">,
  { customText, tags, isPublic, question }: {
    customText: string;
    tags?: string[];
    isPublic: boolean;
    question?: Doc<"questions">;
  },
) {
  if (isPublic) {
    screenSubmission(customText, tags);
    // A previously reviewed question may display different wording on re-submission.
    if (question?.text && question.text !== customText) screenSubmission(question.text);
    const result = await rateLimit(ctx, { name: "personalSubmit", key: authorId });
    if (!result.ok) {
      throw new ConvexError({ code: ERROR_CODES.QUESTION_RATE_LIMITED, message: ERROR_MESSAGES.QUESTION_SUBMIT_LIMIT });
    }
  }
  if (!question) {
    const result = await rateLimit(ctx, { name: "personalCreate", key: authorId });
    if (!result.ok) {
      throw new ConvexError({ code: ERROR_CODES.QUESTION_RATE_LIMITED, message: ERROR_MESSAGES.QUESTION_CREATE_LIMIT });
    }
  }

  // Bound the read even for a large collection. Never compare against other people's drafts
  // or add private wording to the library fingerprint index.
  const recent = await ctx.db.query("questions")
    .withIndex("by_author_created", q => q.eq("authorId", authorId))
    .order("desc").take(100);
  const key = normalized(customText);
  // Withdrawing a question without changing its wording adds no new duplicate, so it is
  // always allowed, even when an older question already shares the wording.
  const unchangedWithdrawal = !isPublic && !!question?.customText && normalized(question.customText) === key;
  if (!unchangedWithdrawal && recent.some(row => row._id !== question?._id && row.customText && normalized(row.customText) === key)) {
    throw new ConvexError({ code: ERROR_CODES.QUESTION_DUPLICATE, message: ERROR_MESSAGES.QUESTION_DUPLICATE });
  }
}
