import { getAiPlanLimit, AI_USAGE_CYCLE_MS } from "./aiPlanLimits.js";
import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel.js";
import { MutationCtx, QueryCtx } from "../_generated/server.js";
import { ERROR_CODES, ERROR_MESSAGES } from "../constants.js";
import type { CreditLedgerReason } from "./credits.js";

// A person's AI requests: a free allowance each 30-day cycle (MAX_FREE_AIGEN), then bought
// credits (lib/credits.ts), which never expire.
//
//   request ─► free left and the free budget open? ─ yes ─► free use  (user spend)
//                       │ no
//                       ▼
//              credits left? ─ yes ─► spend a credit           (paid spend)
//                       │ no
//                       ▼
//              AI_LIMIT_REACHED, or AI_BUDGET_PAUSED when free use is left but paused today
//
// A failed request gives its use back to where it came from.

const CYCLE_LENGTH_MS = AI_USAGE_CYCLE_MS;

/** Where one AI request was paid from. */
export type AiUseSource = "free" | "credit";

type AiUsageSnapshot = {
  count: number;
  cycleStart: number;
  credits: number;
};

async function getAiUsageRow(ctx: QueryCtx | MutationCtx, userId: Id<"users">) {
  return await ctx.db
    .query("userAiUsage")
    .withIndex("by_userId", (q) => q.eq("userId", userId))
    .unique();
}

/** Read a person's AI usage, migrating legacy users.aiUsage into their row when needed. */
export async function getAiUsage(
  ctx: QueryCtx | MutationCtx,
  userId: Id<"users">,
): Promise<AiUsageSnapshot> {
  const now = Date.now();
  const row = await getAiUsageRow(ctx, userId);
  if (row) {
    const credits = row.credits ?? 0;
    if (now - row.cycleStart > CYCLE_LENGTH_MS) {
      return { count: 0, cycleStart: now, credits };
    }
    return { count: row.count, cycleStart: row.cycleStart, credits };
  }

  const user = await ctx.db.get(userId);
  if (user?.aiUsage) {
    if (now - user.aiUsage.cycleStart > CYCLE_LENGTH_MS) {
      return { count: 0, cycleStart: now, credits: 0 };
    }
    return { ...user.aiUsage, credits: 0 };
  }

  return { count: 0, cycleStart: now, credits: 0 };
}

async function ensureAiUsageRow(ctx: MutationCtx, userId: Id<"users">): Promise<Doc<"userAiUsage">> {
  const existing = await getAiUsageRow(ctx, userId);
  if (existing) {
    return existing;
  }

  const snapshot = await getAiUsage(ctx, userId);
  const id = await ctx.db.insert("userAiUsage", {
    userId,
    count: snapshot.count,
    cycleStart: snapshot.cycleStart,
  });
  const row = await ctx.db.get(id);
  if (!row) {
    throw new Error("Failed to create AI usage row");
  }

  const user = await ctx.db.get(userId);
  if (user?.aiUsage) {
    await ctx.db.patch(userId, { aiUsage: undefined });
  }

  return row;
}

/**
 * Adds `delta` credits to a person's balance (negative takes them away) and writes the change
 * to creditLedger. A balance never goes below 0: returns the change actually made, which is
 * smaller than asked when the person has already spent the credits being taken back.
 */
export async function changeCredits(
  ctx: MutationCtx,
  userId: Id<"users">,
  delta: number,
  reason: CreditLedgerReason,
  purchaseId?: Id<"creditPurchases">,
): Promise<number> {
  if (!Number.isSafeInteger(delta)) throw new Error("A credit change must be a whole number.");
  if (delta === 0) return 0;
  const row = await ensureAiUsageRow(ctx, userId);
  const before = row.credits ?? 0;
  const after = Math.max(0, before + delta);
  const applied = after - before;
  if (applied === 0) return 0;
  await ctx.db.patch(row._id, { credits: after });
  await ctx.db.insert("creditLedger", { userId, delta: applied, reason, purchaseId, createdAt: Date.now() });
  return applied;
}

export async function checkAndIncrementAiUsage(
  ctx: MutationCtx,
  userId: Id<"users">,
  options: {
    /**
     * Refuse a request that would use the person's last one, free or bought. The feed sets it
     * when it asks ahead of the reader, so the last request is only spent when they ask for it.
     */
    keepLast?: boolean;
    /**
     * Today's shared free budget is spent (lib/aiSpend.ts): free use can't run, so a person
     * with credits spends one instead and keeps their free use for later.
     */
    freePaused?: boolean;
  } = {},
): Promise<AiUseSource> {
  const now = Date.now();
  const row = await ensureAiUsageRow(ctx, userId);

  let count = row.count;
  let cycleStart = row.cycleStart;
  if (now - cycleStart > CYCLE_LENGTH_MS) {
    count = 0;
    cycleStart = now;
  }

  const freeLeft = Math.max(0, getAiPlanLimit() - count);
  const credits = row.credits ?? 0;
  const usableFree = options.freePaused ? 0 : freeLeft;

  if (freeLeft + credits <= 0) {
    throw new ConvexError({
      code: ERROR_CODES.AI_LIMIT_REACHED,
      message: ERROR_MESSAGES.AI_LIMIT_REACHED,
    });
  }
  if (usableFree + credits <= 0) {
    throw new ConvexError({
      code: ERROR_CODES.AI_BUDGET_PAUSED,
      message: ERROR_MESSAGES.AI_BUDGET_PAUSED,
    });
  }
  if (options.keepLast && usableFree + credits <= 1) {
    throw new ConvexError({
      code: ERROR_CODES.AI_LAST_REQUEST_HELD,
      message: ERROR_MESSAGES.AI_LAST_REQUEST_HELD,
    });
  }

  if (usableFree <= 0) {
    // A cycle that rolled over is saved too, so the free count reads right afterwards.
    if (cycleStart !== row.cycleStart) await setFreeCount(ctx, row._id, userId, count, cycleStart);
    await changeCredits(ctx, userId, -1, "spend");
    return "credit";
  }

  await setFreeCount(ctx, row._id, userId, count + 1, cycleStart);
  return "free";
}

async function setFreeCount(
  ctx: MutationCtx,
  rowId: Id<"userAiUsage">,
  userId: Id<"users">,
  count: number,
  cycleStart: number,
): Promise<void> {
  await ctx.db.patch(rowId, { count, cycleStart });
  await ctx.db.patch(userId, { aiUsage: { count, cycleStart } });
}

/** Gives one request back to where it was paid from: the free count, or a credit. */
export async function decrementAiUsage(
  ctx: MutationCtx,
  userId: Id<"users">,
  source: AiUseSource = "free",
) {
  if (source === "credit") {
    await changeCredits(ctx, userId, 1, "give_back");
    return;
  }

  const row = await getAiUsageRow(ctx, userId);
  if (!row) {
    return;
  }

  await setFreeCount(ctx, row._id, userId, Math.max(0, row.count - 1), row.cycleStart);
}
