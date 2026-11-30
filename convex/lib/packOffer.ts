/**
 * The one pack of AI credits on sale, shown where a person's free AI requests run out. It is
 * the single definition of the pack: the credits a purchase grants and the amount Stripe must
 * have charged both come from here (lib/credits.ts), whatever the Stripe price says. Before
 * packs were on sale, asking for it was recorded to measure demand (core/packInterest.ts);
 * change the id with the terms, so answers to different offers stay apart.
 */
export const PACK_OFFER = {
  id: "pack-25-usd-5",
  generations: 25,
  priceUsd: 5,
} as const;
