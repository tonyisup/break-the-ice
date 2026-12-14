// Daily AI spend cap. Every chat completion is checked against today's spend
// before it runs and recorded with its real cost after it returns. A call that may
// have been billed without reporting a cost is recorded at the amount reserved for it.
//
// "user" spend is anything a signed-in user can trigger (feed generation, remix).
// "system" spend is the daily email and admin tools, which don't count against the
// user budget, so abuse can't starve them. The quality check of each generated
// question is system spend too (internal/qualityCheck.ts). The checks that follow
// people's own generation (the feed) can't outgrow the user budget that caps that
// generation, but they do use room under the hard cap; the
// checks that follow the daily email and the nightly pool are bounded by the hard cap
// only. Both classes stop at the hard cap.
//
// "paid" spend is a request paid for with a credit someone bought (lib/aiUsage.ts), and the
// quality checks that follow it. It has its own daily cap, outside the hard cap, so free use
// can't stop people who paid and paid use can't stop the daily email. Change any cap with the
// Convex env vars below, no deploy needed.

import { v } from "convex/values";
import { getZonedCalendarDate } from "./timezone.js";

export const spendClassValidator = v.union(v.literal("user"), v.literal("system"), v.literal("paid"));
export type SpendClass = typeof spendClassValidator.type;
export type DailySpend = Record<SpendClass, number>;

export const DEFAULT_DAILY_BUDGET_USD = 1;
export const DEFAULT_DAILY_HARD_CAP_USD = 5;
export const DEFAULT_DAILY_PAID_CAP_USD = 20;
/** Paid spend past this in a day logs an error, so the owner hears of it before the cap stops paid requests. */
export const PAID_SPEND_ALERT_USD = 10;
// The least a call is set aside at. An unpriced call is charged everything set aside for it,
// so it still counts.
export const FALLBACK_COST_PER_CALL_USD = 0.02;

type TokenPrice = { input: number; output: number };
// Opus 5.5 takes a little under 3 bytes a token on this app's English prompts, and a script that
// takes a token a character takes about 3 bytes a character, so 2 leaves room for both.
const PROMPT_BYTES_PER_TOKEN = 2;

/**
 * An upper estimate of what a call costs at `price`: its prompt counted at
 * PROMPT_BYTES_PER_TOKEN UTF-8 bytes a token, plus its whole output cap. Prices are US dollars
 * per million tokens.
 */
export function worstCaseCallCostUsd(promptBytes: number, maxOutputTokens: number, price: TokenPrice): number {
  return (Math.ceil(promptBytes / PROMPT_BYTES_PER_TOKEN) * price.input + maxOutputTokens * price.output) / 1_000_000;
}

/**
 * What to set aside for one call before it runs, settled to the real cost after it returns:
 * that upper estimate, and never less than the fallback. It is also the charge for a call that
 * times out or whose response can't be parsed. A call without a whole, positive output cap
 * could cost anything, so it is refused.
 */
export function callReserveUsd(promptBytes: number, maxOutputTokens: unknown, price: TokenPrice): number {
  if (typeof maxOutputTokens !== "number" || !Number.isInteger(maxOutputTokens) || maxOutputTokens < 1) {
    throw new Error("An AI call needs a whole, positive output cap.");
  }
  return Math.max(FALLBACK_COST_PER_CALL_USD, worstCaseCallCostUsd(promptBytes, maxOutputTokens, price));
}

const SPEND_TIME_ZONE = "America/Los_Angeles";

/** The spend day (Los Angeles, like the daily email) as YYYY-MM-DD. */
export function spendDay(now: number): string {
  return getZonedCalendarDate(new Date(now), SPEND_TIME_ZONE).isoDate;
}

const HOUR = 60 * 60 * 1000;

/** When the spend day after `now`'s starts: the next midnight in Los Angeles. */
export function nextSpendDayStart(now: number): number {
  const today = spendDay(now);
  // Los Angeles is a whole number of hours from UTC, so its midnight falls on a UTC hour. A day
  // there is 23 or 25 hours long when the clocks change.
  let next = (Math.floor(now / HOUR) + 1) * HOUR;
  while (spendDay(next) === today) next += HOUR;
  return next;
}

// A call's prompt is capped so no caller can make one call cost far more than the
// cents the cap assumes: the budget is checked before a call and charged after it.
// Real prompts run 4-5k characters.
export const MAX_PROMPT_CHARS = 40_000;

function readUsd(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const value = Number(raw);
  if (Number.isFinite(value) && value >= 0) return value;
  console.warn(`${name}="${raw}" is not a dollar amount; using the default $${fallback}`);
  return fallback;
}

export type DailyCaps = { budgetUsd: number; hardCapUsd: number; paidCapUsd?: number };

export function dailyCaps(): Required<DailyCaps> {
  const caps = {
    budgetUsd: readUsd("AI_DAILY_BUDGET_USD", DEFAULT_DAILY_BUDGET_USD),
    hardCapUsd: readUsd("AI_DAILY_HARD_CAP_USD", DEFAULT_DAILY_HARD_CAP_USD),
    paidCapUsd: readUsd("AI_DAILY_PAID_CAP_USD", DEFAULT_DAILY_PAID_CAP_USD),
  };
  if (caps.budgetUsd >= caps.hardCapUsd) {
    // User spend can then reach the hard cap and stop the daily email and admin tools too.
    console.warn(`AI_DAILY_BUDGET_USD ($${caps.budgetUsd}) is not below AI_DAILY_HARD_CAP_USD ($${caps.hardCapUsd})`);
  }
  return caps;
}

/**
 * Whether a call of `spendClass` may run given the day's spend. Paid spend counts only against
 * the paid cap (DEFAULT_DAILY_PAID_CAP_USD when none is given); user and system spend count
 * only against the user budget and the hard cap.
 */
export function isWithinBudget(
  spendClass: SpendClass,
  spent: { user: number; system: number; paid?: number },
  caps: DailyCaps,
): boolean {
  if (spendClass === "paid") return (spent.paid ?? 0) < (caps.paidCapUsd ?? DEFAULT_DAILY_PAID_CAP_USD);
  if (spent.user + spent.system >= caps.hardCapUsd) return false;
  return spendClass === "system" || spent.user < caps.budgetUsd;
}

function finiteNonNegative(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
}

/**
 * Cost and token counts from an OpenRouter completion's `usage` (cost is in USD credits). A
 * call with no reported cost is charged `unpricedCostUsd`.
 */
export function completionUsage(usage: unknown, unpricedCostUsd: number): {
  costUsd: number;
  promptTokens?: number;
  completionTokens?: number;
} {
  const fields = (typeof usage === "object" && usage !== null ? usage : {}) as Record<string, unknown>;
  return {
    costUsd: finiteNonNegative(fields.cost) ?? unpricedCostUsd,
    promptTokens: finiteNonNegative(fields.prompt_tokens),
    completionTokens: finiteNonNegative(fields.completion_tokens),
  };
}
