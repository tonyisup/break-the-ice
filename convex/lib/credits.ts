import { v } from "convex/values";
import { PACK_OFFER } from "./packOffer.js";

// AI credits: one credit pays for one AI request (a feed batch or a remix) once a person's free
// allowance is used up. They are bought in packs through Stripe Checkout (core/credits.ts),
// never expire, and sit as one balance on the person's userAiUsage row (lib/aiUsage.ts). Every
// change to a balance is written to creditLedger.

export const packSurface = v.union(v.literal("feed"), v.literal("remix"), v.literal("settings"));
export type PackSurface = typeof packSurface.type;

/** Why a balance changed. */
export const creditLedgerReason = v.union(
  v.literal("purchase"),
  v.literal("spend"),
  v.literal("give_back"),
  v.literal("refund"),
  v.literal("dispute"),
  v.literal("dispute_won"),
  v.literal("admin_grant"),
  v.literal("admin_adjust"),
);
export type CreditLedgerReason = typeof creditLedgerReason.type;

/**
 * Where a Stripe purchase stands.
 * - `pending`: a refund or dispute arrived before the payment did; nothing has been granted.
 * - `paid`: credits granted (some may since have been taken back for a partial refund).
 * - `refunded`: refunded in full; its credits were taken back.
 * - `disputed`: the charge is disputed, or the dispute was lost; its credits were taken back.
 *   A won dispute gives them back.
 * - `needs_review`: paid, but no credits were granted: the amount, currency or pack didn't
 *   match PACK_OFFER, or the person's account was gone. The owner refunds or grants by hand.
 */
export const creditPurchaseStatus = v.union(
  v.literal("pending"),
  v.literal("paid"),
  v.literal("refunded"),
  v.literal("disputed"),
  v.literal("needs_review"),
);
export type CreditPurchaseStatus = typeof creditPurchaseStatus.type;

/** Where one dispute on a purchase stands, and what all of them come to together. */
export const disputeOutcomeValidator = v.union(v.literal("open"), v.literal("won"), v.literal("lost"));
export type DisputeOutcome = typeof disputeOutcomeValidator.type;

/** What Stripe should have charged before tax for PACK_OFFER, in cents. */
export const PACK_PRICE_CENTS = Math.round(PACK_OFFER.priceUsd * 100);
export const PACK_CURRENCY = "usd";

/**
 * How many of a purchase's credits a refund of `refundedCents` out of `chargedCents` takes back:
 * the refunded share, rounded up, never more than the purchase granted. Stripe's refunded
 * amount is a running total, so this is the total to have taken back, not the change.
 */
export function refundedCredits(credits: number, refundedCents: number, chargedCents: number): number {
  if (chargedCents <= 0 || refundedCents <= 0) return 0;
  if (refundedCents >= chargedCents) return credits;
  // The small allowance keeps float noise from rounding an exact share up.
  return Math.min(credits, Math.ceil((credits * refundedCents) / chargedCents - 1e-9));
}
