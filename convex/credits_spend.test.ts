/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { APIConnectionTimeoutError, APIError } from "openai";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api.js";
import schema from "./schema.js";
import { ERROR_CODES } from "./constants.js";
import { dailyCaps, isWithinBudget, PAID_SPEND_ALERT_USD, spendDay } from "./lib/aiSpend.js";
import { changeCredits } from "./lib/aiUsage.js";
import { convexErrorData } from "./lib/errorData.js";
import { openRouterClient } from "./lib/generationRunner.js";

// Spending bought credits: free use first, then credits; a credit request runs on the paid
// budget; a failed or empty credit request gives the credit back. The model call is the only
// network edge, stubbed on the shared client.
const ME = { subject: "me-clerk", tokenIdentifier: "test|me-clerk", email: "me@example.com" };
const ENV_KEYS = ["AI_DAILY_BUDGET_USD", "AI_DAILY_HARD_CAP_USD", "AI_DAILY_PAID_CAP_USD", "MAX_FREE_AIGEN", "QUALITY_CHECK_MODE", "OPENROUTER_MAX_ATTEMPTS"] as const;
const PAUSED = /paused for today/;
const counters = { totalLikes: 0, totalShows: 0, averageViewDuration: 0 };

let create: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  // Midday Pacific, so a test can't straddle the spend-day boundary.
  vi.setSystemTime(Date.UTC(2026, 10, 30, 20, 0));
  for (const key of ENV_KEYS) delete process.env[key];
  // One free request a cycle, so the second is the first a credit pays for.
  process.env.MAX_FREE_AIGEN = "1";
  create = vi.spyOn(openRouterClient.chat.completions, "create").mockRejectedValue(new Error("unexpected provider call") as never);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  for (const key of ENV_KEYS) delete process.env[key];
});

function completion(texts: string[], cost = 0.02) {
  return {
    id: "cmpl-1",
    object: "chat.completion",
    created: 0,
    model: "anthropic/claude-opus-5-5",
    choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: JSON.stringify({ questions: texts.map((text) => ({ text })) }) } }],
    usage: { cost },
  };
}
const answers = (texts: string[], cost?: number) => create.mockResolvedValue(completion(texts, cost) as never);

async function setup({ credits = 0, used = 0 }: { credits?: number; used?: number } = {}) {
  const t = convexTest(schema, import.meta.glob("./**/*.ts"));
  const ids = await t.run(async (ctx) => {
    const meId = await ctx.db.insert("users", { email: ME.email, clerkId: ME.subject });
    await ctx.db.insert("userAiUsage", { userId: meId, count: used, cycleStart: Date.now(), credits });
    const styleId = await ctx.db.insert("styles", { id: "reflective", name: "Reflective", structure: "Ask for a reflection", color: "#111111", icon: "sparkles" });
    const toneId = await ctx.db.insert("tones", { id: "warm", name: "Warm", promptGuidanceForAI: "Be warm", color: "#222222", icon: "sun" });
    const questionId = await ctx.db.insert("questions", { text: "What is your favorite breakfast?", status: "public", ...counters });
    return { meId, styleId, toneId, questionId };
  });
  return { t, ...ids };
}
type S = Awaited<ReturnType<typeof setup>>;

const feed = (s: S, extra: { ahead?: boolean } = {}) =>
  s.t.withIdentity(ME).action(api.core.ai.generateAIQuestionForFeed, {
    count: 1,
    anchoredStyleId: s.styleId,
    anchoredToneId: s.toneId,
    ...extra,
  });
const remix = (s: S) => s.t.withIdentity(ME).action(api.core.questions.remixQuestionForUser, { questionId: s.questionId });

async function usage(s: S) {
  const row = await s.t.run(async (ctx) =>
    ctx.db.query("userAiUsage").withIndex("by_userId", (q) => q.eq("userId", s.meId)).unique(),
  );
  return { count: row?.count, credits: row?.credits ?? 0 };
}
async function spend(s: S) {
  const rows = await s.t.run((ctx) => ctx.db.query("aiSpendDays").collect());
  return Object.fromEntries(rows.map((row) => [row.spendClass, row.costUsd]));
}
async function seedSpend(s: S, spent: Partial<Record<"user" | "system" | "paid", number>>) {
  await s.t.run(async (ctx) => {
    for (const [spendClass, costUsd] of Object.entries(spent)) {
      await ctx.db.insert("aiSpendDays", { day: spendDay(Date.now()), spendClass: spendClass as "user" | "system" | "paid", costUsd, calls: 1 });
    }
  });
}
const ledger = (s: S) =>
  s.t.run(async (ctx) => (await ctx.db.query("creditLedger").collect()).map((row) => [row.reason, row.delta]));

describe("the paid budget", () => {
  test("paid spend counts only against its own cap, which defaults to $20", () => {
    const caps = { budgetUsd: 1, hardCapUsd: 5 };
    expect(isWithinBudget("paid", { user: 1, system: 5, paid: 0 }, caps)).toBe(true);
    expect(isWithinBudget("paid", { user: 0, system: 0, paid: 19.99 }, caps)).toBe(true);
    expect(isWithinBudget("paid", { user: 0, system: 0, paid: 20 }, caps)).toBe(false);
    expect(isWithinBudget("paid", { user: 0, system: 0, paid: 3 }, { ...caps, paidCapUsd: 3 })).toBe(false);
    // Paid spend leaves the free budget and the hard cap alone.
    expect(isWithinBudget("user", { user: 0.5, system: 0, paid: 100 }, caps)).toBe(true);
    expect(isWithinBudget("system", { user: 0, system: 4, paid: 100 }, caps)).toBe(true);
  });

  test("the paid cap comes from AI_DAILY_PAID_CAP_USD", () => {
    process.env.AI_DAILY_PAID_CAP_USD = "7.5";
    expect(dailyCaps().paidCapUsd).toBe(7.5);
  });

  test("paid spend passing $10 in a day logs an error once", async () => {
    const s = await setup();
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const day = spendDay(Date.now());
    const settle = (costUsd: number) =>
      s.t.mutation(internal.internal.aiSpend.settleAiSpend, { spendClass: "paid", day, reservedUsd: 0, costUsd });
    await settle(PAID_SPEND_ALERT_USD - 0.01);
    expect(error).not.toHaveBeenCalled();
    await settle(0.02);
    await settle(0.02);
    expect(error.mock.calls.map(([message]) => message)).toEqual([expect.stringContaining(`Paid AI spend reached $${PAID_SPEND_ALERT_USD}`)]);
  });

  test("the admin generator's budget leaves paid spend out", async () => {
    const s = await setup();
    await seedSpend(s, { user: 1, system: 1, paid: 15 });
    const ADMIN = { subject: "admin-clerk", tokenIdentifier: "test|admin-clerk", email: "admin@example.com", metadata: { isAdmin: "true" } };
    const setupInfo = await s.t.withIdentity(ADMIN).query(api.admin.generator.getSetup, {});
    expect(setupInfo.budget).toMatchObject({ spentUsd: 2, hardCapUsd: 5, leftUsd: 3 });
  });
});

// Value: protects=buyers' credits are spent only after free use, on the paid budget, and given back when nothing usable came;
// fails_when=the source or spend class is lost between the allowance and the generation; why_new=no credits existed;
// seam=none; no_claim=a live OpenRouter call
describe("spending credits", () => {
  test("free use goes first; then a credit pays, on the paid budget", async () => {
    const s = await setup({ credits: 2 });
    answers(["What small win are you proud of this week?"]);
    await feed(s);
    expect(await usage(s)).toEqual({ count: 1, credits: 2 });
    expect(await spend(s)).toEqual({ user: 0.02 });

    answers(["Which smell takes you straight back to childhood?"]);
    await feed(s);
    expect(await usage(s)).toEqual({ count: 1, credits: 1 });
    expect(await spend(s)).toEqual({ user: 0.02, paid: 0.02 });
    expect(await ledger(s)).toEqual([["spend", -1]]);
  });

  test("with the free budget paused, a person with credits spends one and keeps their free use", async () => {
    const s = await setup({ credits: 1 });
    await seedSpend(s, { user: 1 });
    answers(["What small win are you proud of this week?"]);
    await feed(s);
    expect(await usage(s)).toEqual({ count: 0, credits: 0 });
    expect(await spend(s)).toMatchObject({ user: 1, paid: 0.02 });
  });

  test("with the hard cap spent by free use and the email, a paid request still runs", async () => {
    const s = await setup({ credits: 1, used: 1 });
    await seedSpend(s, { user: 0.5, system: 4.5 });
    answers(["What small win are you proud of this week?"]);
    expect(await feed(s)).toHaveLength(1);
    expect(await usage(s)).toEqual({ count: 1, credits: 0 });
  });

  test("with the paid cap spent, a paid request is refused before anything is taken", async () => {
    const s = await setup({ credits: 3, used: 1 });
    await seedSpend(s, { paid: 20 });
    await expect(feed(s)).rejects.toThrow(PAUSED);
    expect(create).not.toHaveBeenCalled();
    expect(await usage(s)).toEqual({ count: 1, credits: 3 });
  });

  test("a credit request whose call fails unbilled gives the credit back, not a free use", async () => {
    const s = await setup({ credits: 1, used: 1 });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    create.mockRejectedValue(APIError.generate(400, undefined, "invalid request", {}) as never);
    await expect(feed(s)).rejects.toThrow();
    expect(await usage(s)).toEqual({ count: 1, credits: 1 });
    expect(await ledger(s)).toEqual([["spend", -1], ["give_back", 1]]);
  });

  test("a credit request that brings back no usable question gives the credit back", async () => {
    const s = await setup({ credits: 1, used: 1 });
    // Only a duplicate of a library question: nothing is saved.
    answers(["What is your favorite breakfast?"]);
    expect(await feed(s)).toEqual([]);
    expect(await usage(s)).toEqual({ count: 1, credits: 1 });
  });

  // Value: protects=a credit request whose answer was paid for but unusable gives the credit back (D10, billed or not);
  // fails_when=the give-back goes back to skipping billed failures for credits; why_new=only unbilled and empty results were tested;
  // seam=none; no_claim=that the AI cost lands on the paid cap beyond the ledger row read here
  test("a credit request whose answer was billed but unusable still gives the credit back; a free one keeps its use", async () => {
    const unreadable = { ...completion([]), choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: "" } }] };
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const paid = await setup({ credits: 1, used: 1 });
    create.mockResolvedValue(unreadable as never);
    await expect(feed(paid)).rejects.toThrow();
    expect(await usage(paid)).toEqual({ count: 1, credits: 1 });
    expect((await spend(paid)).paid).toBeGreaterThan(0);

    const free = await setup({ credits: 1 });
    await expect(feed(free)).rejects.toThrow();
    expect(await usage(free)).toEqual({ count: 1, credits: 1 });
  });

  // Value: protects=a signed-in paid call holds one of the person's unanswered-call slots, like a free one (S2);
  // fails_when=holdAiUnanswered goes back to holding slots for "user" only; why_new=only background paid checks were exercised;
  // seam=none; no_claim=slot release timing beyond a call that gets no answer
  test("a paid call that gets no answer keeps one of the person's unanswered-call slots", async () => {
    const s = await setup({ credits: 1, used: 1 });
    process.env.OPENROUTER_MAX_ATTEMPTS = "1";
    vi.spyOn(console, "warn").mockImplementation(() => {});
    create.mockRejectedValue(new APIConnectionTimeoutError() as never);
    await expect(feed(s)).rejects.toThrow();
    const slots = await s.t.run((ctx) =>
      ctx.db.query("rateLimits").withIndex("name", (q) => q.eq("name", "aiUnanswered").eq("key", ME.subject)).unique(),
    );
    expect(slots?.value).toBe(4);
    expect((await spend(s)).paid).toBeGreaterThan(0);
  });

  test("an empty free request keeps its use, as before credits", async () => {
    const s = await setup({ credits: 1 });
    answers(["What is your favorite breakfast?"]);
    expect(await feed(s)).toEqual([]);
    expect(await usage(s)).toEqual({ count: 1, credits: 1 });
  });

  test("a read-ahead holds the last request, counting credits", async () => {
    // With no credits, the last free request is held as before credits.
    const none = await setup({ credits: 0, used: 0 });
    const heldFree = await feed(none, { ahead: true }).catch((error: unknown) => error);
    expect(convexErrorData(heldFree)?.code).toBe(ERROR_CODES.AI_LAST_REQUEST_HELD);
    expect(await usage(none)).toEqual({ count: 0, credits: 0 });

    const s = await setup({ credits: 1, used: 1 });
    const held = await feed(s, { ahead: true }).catch((error: unknown) => error);
    expect(convexErrorData(held)?.code).toBe(ERROR_CODES.AI_LAST_REQUEST_HELD);
    expect(await usage(s)).toEqual({ count: 1, credits: 1 });

    await s.t.run((ctx) => changeCredits(ctx, s.meId, 1, "admin_grant"));
    answers(["What small win are you proud of this week?"]);
    await feed(s, { ahead: true });
    expect(await usage(s)).toEqual({ count: 1, credits: 1 });
  });

  test("with no free use and no credits the limit is reached, as before credits", async () => {
    const s = await setup({ used: 1 });
    const refused = await feed(s).catch((error: unknown) => error);
    expect(convexErrorData(refused)?.code).toBe(ERROR_CODES.AI_LIMIT_REACHED);
  });

  test("a remix paid with a credit is charged to paid spend", async () => {
    const s = await setup({ credits: 1, used: 1 });
    create.mockResolvedValue({
      ...completion([]),
      choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: "What is the best breakfast you've ever had?" } }],
    } as never);
    await remix(s);
    expect(await usage(s)).toEqual({ count: 1, credits: 0 });
    expect(await spend(s)).toEqual({ paid: 0.02 });
  });

  // Value: protects=a remix paid with a credit that fails unbilled gives the credit back, not a free use;
  // fails_when=remix's refund drops the source (decrementAIUsage defaults to "free"), so the buyer loses a credit and gains a phantom free use;
  // why_new=only the feed's refund path and a successful paid remix were tested; seam=none; no_claim=billed remix failures keep the credit
  test("a remix paid with a credit whose call fails unbilled gives the credit back, not a free use", async () => {
    const s = await setup({ credits: 1, used: 1 });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    create.mockRejectedValue(APIError.generate(400, undefined, "invalid request", {}) as never);
    await expect(remix(s)).rejects.toThrow();
    expect(await usage(s)).toEqual({ count: 1, credits: 1 });
    expect(await ledger(s)).toEqual([["spend", -1], ["give_back", 1]]);
  });

  // Value: protects=a person with credits can still remix while today's free budget is paused, spending a credit and keeping their free use;
  // fails_when=remix stops passing freePaused to checkAndIncrementAIUsage (free use is taken, the call runs as user spend and is refused as paused);
  // why_new=the paused-free-budget path was tested only through the feed; seam=none; no_claim=the remix's text quality
  test("with the free budget paused, a remix spends a credit and keeps the free use", async () => {
    const s = await setup({ credits: 1 });
    await seedSpend(s, { user: 1 });
    create.mockResolvedValue({
      ...completion([]),
      choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: "What is the best breakfast you've ever had?" } }],
    } as never);
    await remix(s);
    expect(await usage(s)).toEqual({ count: 0, credits: 0 });
    expect(await spend(s)).toEqual({ user: 1, paid: 0.02 });
  });

  // Value: protects=a takeover remix, which spends nothing and runs on the free budget, isn't refused because the paid budget is spent,
  // and a paused free budget still refuses it; fails_when=remix checks the paid budget before knowing it is a takeover;
  // why_new=PR review found the order; seam=none; no_claim=the remix's text quality
  test("a takeover remix is checked against the free budget only, also for a person spending credits", async () => {
    const s = await setup({ credits: 2, used: 1 });
    const now = Date.now();
    await s.t.run(async (ctx) => {
      const topicId = await ctx.db.insert("topics", {
        id: "takeover",
        slug: "takeover",
        name: "Takeover",
        status: "active",
        version: 1,
        takeoverStartDate: now - 1000,
        takeoverEndDate: now + 60 * 60 * 1000,
      });
      await ctx.db.patch(s.questionId, { topicId });
    });
    await seedSpend(s, { paid: 20 });
    create.mockResolvedValue({
      ...completion([]),
      choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: "What is the best breakfast you've ever had?" } }],
    } as never);
    await remix(s);
    expect(await usage(s)).toEqual({ count: 1, credits: 2 });
    expect(await spend(s)).toEqual({ paid: 20, user: 0.02 });

    await seedSpend(s, { user: 1 });
    await expect(remix(s)).rejects.toThrow(PAUSED);
    expect(await usage(s)).toEqual({ count: 1, credits: 2 });
  });

  test("the paid request's quality checks are queued as paid", async () => {
    process.env.QUALITY_CHECK_MODE = "record";
    const s = await setup({ credits: 1, used: 1 });
    answers(["What small win are you proud of this week?"]);
    await feed(s);
    const scheduled = await s.t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
    expect(
      scheduled.filter((job) => job.name.includes("qualityCheck")).map((job) => (job.args[0] as { spendClass?: string }).spendClass),
    ).toEqual(["paid"]);
  });
});

describe("what the person is shown", () => {
  test("the limit is reached only when free use and credits are both gone", async () => {
    const s = await setup({ credits: 2, used: 1 });
    const me = s.t.withIdentity(ME);
    expect(await me.query(api.core.users.getCurrentUser, {})).toMatchObject({ aiCredits: 2, isAiLimitReached: false });
    await s.t.run((ctx) => changeCredits(ctx, s.meId, -5, "refund"));
    expect(await me.query(api.core.users.getCurrentUser, {})).toMatchObject({ aiCredits: 0, isAiLimitReached: true });
    // Taking more than there is stops at 0, and the ledger says what was taken.
    expect(await ledger(s)).toEqual([["refund", -2]]);
  });
});

