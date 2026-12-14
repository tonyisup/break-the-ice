/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import Stripe from "stripe";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api.js";
import type { Id } from "./_generated/dataModel.js";
import schema from "./schema.js";
import { ERROR_CODES } from "./constants.js";
import { refundedCredits } from "./lib/credits.js";
import { convexErrorData } from "./lib/errorData.js";
import { PACK_OFFER } from "./lib/packOffer.js";

// Stripe is the only network edge. Webhook events are signed for real with a test secret; the
// API client the actions use is a fake.
const fakeStripe = {
  paymentIntents: { retrieve: vi.fn() },
  checkout: { sessions: { create: vi.fn(), retrieve: vi.fn() } },
};
vi.mock("./lib/stripe", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./lib/stripe.js")>()),
  stripeClient: () => fakeStripe,
}));

const ME = { subject: "me-clerk", tokenIdentifier: "test|me-clerk", email: "me@example.com" };
const SECRET = "whsec_test_secret";
const ENV_KEYS = ["STRIPE_WEBHOOK_SECRET", "PACKS_ENABLED", "STRIPE_PRICE_ID", "NEXT_PUBLIC_APP_URL"] as const;
const PRICE = 500;

beforeEach(() => {
  for (const key of ENV_KEYS) delete process.env[key];
  process.env.STRIPE_WEBHOOK_SECRET = SECRET;
  fakeStripe.paymentIntents.retrieve.mockReset().mockResolvedValue({ metadata: { packId: PACK_OFFER.id } });
  fakeStripe.checkout.sessions.create.mockReset();
  fakeStripe.checkout.sessions.retrieve.mockReset();
});
afterEach(() => {
  vi.restoreAllMocks();
  for (const key of ENV_KEYS) delete process.env[key];
});

async function setup({ credits = 0 }: { credits?: number } = {}) {
  const t = convexTest(schema, import.meta.glob("./**/*.ts"));
  const meId = await t.run(async (ctx) => {
    const id = await ctx.db.insert("users", { email: ME.email, clerkId: ME.subject });
    await ctx.db.insert("userAiUsage", { userId: id, count: 0, cycleStart: Date.now(), credits });
    return id;
  });
  return { t, meId };
}
type S = Awaited<ReturnType<typeof setup>>;

function session(meId: Id<"users"> | string, fields: Partial<Stripe.Checkout.Session> = {}) {
  return {
    id: "cs_test_1",
    object: "checkout.session",
    payment_status: "paid",
    payment_intent: "pi_1",
    client_reference_id: meId,
    metadata: { userId: meId, packId: PACK_OFFER.id },
    amount_subtotal: PRICE,
    amount_total: PRICE,
    currency: "usd",
    ...fields,
  };
}

let eventCount = 0;
/** Posts a Stripe event to the webhook as Stripe would, signed with `secret`. */
async function deliver(s: S, type: string, object: object, { id = `evt_${++eventCount}`, secret = SECRET } = {}) {
  const payload = JSON.stringify({ id, object: "event", type, data: { object } });
  const signature = Stripe.webhooks.generateTestHeaderString({ payload, secret });
  const response = await s.t.fetch("/stripe-webhook", {
    method: "POST",
    headers: { "stripe-signature": signature, "content-type": "application/json" },
    body: payload,
  });
  return { status: response.status, id };
}
const refund = (amountRefunded: number, amount = PRICE) => ({ object: "charge", payment_intent: "pi_1", amount, amount_refunded: amountRefunded });
const dispute = (status: string, id = "dp_1") => ({ id, object: "dispute", payment_intent: "pi_1", status });

async function balance(s: S) {
  const row = await s.t.run((ctx) => ctx.db.query("userAiUsage").withIndex("by_userId", (q) => q.eq("userId", s.meId)).unique());
  return row?.credits ?? 0;
}
const purchases = (s: S) => s.t.run((ctx) => ctx.db.query("creditPurchases").collect());
const spendCredits = (s: S, n: number) =>
  s.t.run(async (ctx) => {
    const row = (await ctx.db.query("userAiUsage").withIndex("by_userId", (q) => q.eq("userId", s.meId)).unique())!;
    await ctx.db.patch(row._id, { credits: (row.credits ?? 0) - n });
  });

describe("the refunded share", () => {
  test("is rounded up, never more than the pack, and a full refund takes everything", () => {
    expect(refundedCredits(25, 100, 500)).toBe(5);
    expect(refundedCredits(25, 101, 500)).toBe(6);
    expect(refundedCredits(25, 400, 500)).toBe(20);
    expect(refundedCredits(25, 500, 500)).toBe(25);
    expect(refundedCredits(25, 0, 500)).toBe(0);
  });
});

// Value: protects=a payment grants its pack once, only for the right amount, and to the buyer;
// fails_when=dedupe, the amount check or the signature check is removed; why_new=no Stripe path existed;
// seam=none; no_claim=a live Stripe account or Managed Payments tax handling
describe("the webhook", () => {
  test("a paid checkout grants the pack once, however often it is delivered", async () => {
    const s = await setup();
    const first = await deliver(s, "checkout.session.completed", session(s.meId));
    expect(first.status).toBe(200);
    await deliver(s, "checkout.session.completed", session(s.meId), { id: first.id });
    await deliver(s, "checkout.session.completed", session(s.meId));
    expect(await balance(s)).toBe(PACK_OFFER.generations);
    expect((await purchases(s)).map((p) => [p.status, p.credits, p.creditsApplied])).toEqual([["paid", 25, 25]]);
    const ledger = await s.t.run((ctx) => ctx.db.query("creditLedger").collect());
    expect(ledger.map((row) => [row.reason, row.delta])).toEqual([["purchase", 25]]);
  });

  test("a bad signature is refused and changes nothing", async () => {
    const s = await setup();
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await deliver(s, "checkout.session.completed", session(s.meId), { secret: "whsec_wrong" })).status).toBe(400);
    const missing = await s.t.fetch("/stripe-webhook", { method: "POST", body: "{}" });
    expect(missing.status).toBe(400);
    expect(await balance(s)).toBe(0);
  });

  test("an unpaid checkout waits for its async payment", async () => {
    const s = await setup();
    await deliver(s, "checkout.session.completed", session(s.meId, { payment_status: "unpaid" }));
    expect(await balance(s)).toBe(0);
    await deliver(s, "checkout.session.async_payment_succeeded", session(s.meId));
    expect(await balance(s)).toBe(25);
  });

  test.each([
    ["a different amount", { amount_subtotal: 100 }],
    ["a different currency", { currency: "eur" }],
    ["another pack", { metadata: { packId: "pack-other" } }],
  ])("%s is saved for review and grants nothing", async (_what, fields) => {
    const s = await setup();
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    await deliver(s, "checkout.session.completed", session(s.meId, fields));
    expect(await balance(s)).toBe(0);
    expect((await purchases(s)).map((p) => [p.status, p.creditsApplied])).toEqual([["needs_review", 0]]);
    expect(error).toHaveBeenCalledWith(expect.stringContaining("granted no credits"));
  });

  test("tax on top doesn't count against the amount: only the subtotal is checked", async () => {
    const s = await setup();
    await deliver(s, "checkout.session.completed", session(s.meId, { amount_total: 545 }));
    expect(await balance(s)).toBe(25);
  });

  test("a payment for an account that is gone is kept with no credits and logged", async () => {
    const s = await setup();
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    await deliver(s, "checkout.session.completed", session("not-a-user"));
    expect((await purchases(s)).map((p) => [p.status, p.userId, p.creditsApplied])).toEqual([["needs_review", undefined, 0]]);
    expect(error).toHaveBeenCalledWith(expect.stringContaining("no longer exists"));
  });

  // Value: protects=an event the backend can't apply, or any event while STRIPE_WEBHOOK_SECRET is unset, answers 500 so Stripe redelivers it;
  // fails_when=the handler swallows an apply failure or a missing secret and answers 200 (Stripe stops retrying, the change is lost);
  // why_new=only 200 and 400 answers were tested; seam=none; no_claim=that the event's stripeEvents record rolls back for the redelivery
  test("an event it can't apply, or any event with no secret set, answers 500 so Stripe sends it again", async () => {
    const s = await setup();
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    await deliver(s, "checkout.session.completed", session(s.meId));

    const malformed = await deliver(s, "charge.refunded", { object: "charge", payment_intent: "pi_1", amount_refunded: PRICE });
    expect(malformed.status).toBe(500);
    expect(error).toHaveBeenCalledWith(expect.stringContaining("Failed to apply Stripe event"), expect.anything());
    expect(await balance(s)).toBe(25);

    delete process.env.STRIPE_WEBHOOK_SECRET;
    expect((await deliver(s, "charge.refunded", refund(PRICE))).status).toBe(500);
    expect(await balance(s)).toBe(25);
  });

  test("events it doesn't use are acknowledged", async () => {
    const s = await setup();
    expect((await deliver(s, "customer.created", { object: "customer" })).status).toBe(200);
  });
});

describe("refunds and disputes", () => {
  test.each([
    ["charge.refunded", refund(PRICE), {}],
    ["charge.dispute.created", dispute("needs_response"), { packId: "other" }],
    ["charge.dispute.closed", dispute("lost"), {}],
  ] as const)("ignores %s for an unrelated payment", async (type, object, metadata) => {
    const s = await setup();
    fakeStripe.paymentIntents.retrieve.mockResolvedValueOnce({ metadata });
    expect((await deliver(s, type, object)).status).toBe(200);
    expect(fakeStripe.paymentIntents.retrieve).toHaveBeenCalledWith("pi_1");
    expect(await purchases(s)).toEqual([]);
  });

  test("retries a failed intent lookup and uses the recorded purchase on subsequent events", async () => {
    const s = await setup();
    vi.spyOn(console, "error").mockImplementation(() => {});
    fakeStripe.paymentIntents.retrieve.mockRejectedValueOnce(new Error("Stripe unavailable"));
    const first = await deliver(s, "charge.refunded", refund(PRICE));
    expect(first.status).toBe(500);
    expect(await purchases(s)).toEqual([]);
    expect((await deliver(s, "charge.refunded", refund(PRICE), { id: first.id })).status).toBe(200);
    await deliver(s, "checkout.session.completed", session(s.meId));
    await deliver(s, "charge.refunded", refund(PRICE));
    expect(fakeStripe.paymentIntents.retrieve).toHaveBeenCalledTimes(2);
    expect(await balance(s)).toBe(0);
    expect((await purchases(s))[0].status).toBe("refunded");
  });

  test("partial refunds take back the refunded share as they add up, and never more than the pack", async () => {
    const s = await setup();
    await deliver(s, "checkout.session.completed", session(s.meId));
    await deliver(s, "charge.refunded", refund(100));
    expect(await balance(s)).toBe(20);
    await deliver(s, "charge.refunded", refund(300));
    expect(await balance(s)).toBe(10);
    // An older refund event arriving late (a lower running total) gives nothing back.
    await deliver(s, "charge.refunded", refund(100));
    expect(await balance(s)).toBe(10);
    await deliver(s, "charge.refunded", refund(PRICE));
    expect(await balance(s)).toBe(0);
    expect((await purchases(s))[0].status).toBe("refunded");
  });

  test("a refund of credits already spent stops at a zero balance and logs the rest", async () => {
    const s = await setup();
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    await deliver(s, "checkout.session.completed", session(s.meId));
    await spendCredits(s, 20);
    await deliver(s, "charge.refunded", refund(PRICE));
    expect(await balance(s)).toBe(0);
    expect(error).toHaveBeenCalledWith(expect.stringContaining("already spent"));
  });

  test("a refund that arrives before the payment leaves only the unrefunded share to grant", async () => {
    const s = await setup();
    await deliver(s, "charge.refunded", refund(100));
    expect(await balance(s)).toBe(0);
    await deliver(s, "checkout.session.completed", session(s.meId));
    expect(await balance(s)).toBe(20);
    expect(await purchases(s)).toHaveLength(1);
  });

  test("a full refund before the payment grants nothing", async () => {
    const s = await setup();
    await deliver(s, "charge.refunded", refund(PRICE));
    await deliver(s, "checkout.session.completed", session(s.meId));
    expect(await balance(s)).toBe(0);
    expect((await purchases(s))[0].status).toBe("refunded");
  });

  test("a dispute takes the credits back, a won dispute gives them back, a lost one keeps them", async () => {
    const s = await setup({ credits: 3 });
    await deliver(s, "checkout.session.completed", session(s.meId));
    expect(await balance(s)).toBe(28);
    await deliver(s, "charge.dispute.created", dispute("needs_response"));
    expect(await balance(s)).toBe(3);
    expect((await purchases(s))[0].status).toBe("disputed");
    await deliver(s, "charge.dispute.closed", dispute("won"));
    expect(await balance(s)).toBe(28);
    expect((await purchases(s))[0].status).toBe("paid");

    const lost = await setup();
    await deliver(lost, "checkout.session.completed", session(lost.meId));
    await deliver(lost, "charge.dispute.created", dispute("needs_response"));
    await deliver(lost, "charge.dispute.closed", dispute("lost"));
    expect(await balance(lost)).toBe(0);
    expect(await lost.t.withIdentity(ME).query(api.core.creditPurchases.getMine, { sessionId: "cs_test_1" }))
      .toMatchObject({ status: "disputed", disputeStatus: "lost" });
  });

  test("a won dispute gives back only what the dispute took", async () => {
    const s = await setup();
    vi.spyOn(console, "error").mockImplementation(() => {});
    await deliver(s, "checkout.session.completed", session(s.meId));
    await spendCredits(s, 20);
    await deliver(s, "charge.dispute.created", dispute("needs_response"));
    expect(await balance(s)).toBe(0);
    await deliver(s, "charge.dispute.closed", dispute("won"));
    expect(await balance(s)).toBe(5);
  });

  test("a dispute before the payment holds the grant until it is won; a late created event can't reopen it", async () => {
    const s = await setup();
    await deliver(s, "charge.dispute.created", dispute("needs_response"));
    await deliver(s, "checkout.session.completed", session(s.meId));
    expect(await balance(s)).toBe(0);
    await deliver(s, "charge.dispute.closed", dispute("won"));
    expect(await balance(s)).toBe(25);
    await deliver(s, "charge.dispute.created", dispute("needs_response"));
    expect(await balance(s)).toBe(25);
  });
});

describe("the return check", () => {
  test("grants the pack when the webhook hasn't, and the webhook then changes nothing", async () => {
    const s = await setup();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    fakeStripe.checkout.sessions.retrieve.mockResolvedValue(session(s.meId));
    expect(await s.t.withIdentity(ME).action(api.core.credits.confirmCheckout, { sessionId: "cs_test_1" })).toBe("granted");
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("granted by the return check"));
    await deliver(s, "checkout.session.completed", session(s.meId));
    expect(await balance(s)).toBe(25);
    expect(await s.t.withIdentity(ME).action(api.core.credits.confirmCheckout, { sessionId: "cs_test_1" })).toBe("already_applied");
  });

  test("someone else's session is not found, and nothing is granted", async () => {
    const s = await setup();
    const otherId = await s.t.run((ctx) => ctx.db.insert("users", { email: "other@example.com", clerkId: "other" }));
    fakeStripe.checkout.sessions.retrieve.mockResolvedValue(session(otherId));
    expect(await s.t.withIdentity(ME).action(api.core.credits.confirmCheckout, { sessionId: "cs_test_1" })).toBe("not_found");
    expect(await purchases(s)).toEqual([]);
  });

  test("a session still unpaid a minute on is logged", async () => {
    const s = await setup();
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    fakeStripe.checkout.sessions.retrieve.mockResolvedValue(session(s.meId, { payment_status: "unpaid" }));
    expect(await s.t.withIdentity(ME).action(api.core.credits.confirmCheckout, { sessionId: "cs_test_1", late: true })).toBe("unpaid");
    expect(error).toHaveBeenCalledWith(expect.stringContaining("still unpaid"));
  });

  test("the page sees its own purchase, and nobody else's", async () => {
    const s = await setup();
    await deliver(s, "checkout.session.completed", session(s.meId));
    expect(await s.t.withIdentity(ME).query(api.core.creditPurchases.getMine, { sessionId: "cs_test_1" })).toEqual({ status: "paid", credits: 25 });
    await s.t.run((ctx) => ctx.db.insert("users", { email: "other@example.com", clerkId: "other" }));
    const other = { subject: "other", tokenIdentifier: "test|other", email: "other@example.com" };
    expect(await s.t.withIdentity(other).query(api.core.creditPurchases.getMine, { sessionId: "cs_test_1" })).toBeNull();
  });
});

describe("opening checkout", () => {
  test("limits Stripe calls independently per buyer and operation, leaving webhooks available", async () => {
    const s = await setup();
    process.env.PACKS_ENABLED = "true";
    process.env.STRIPE_PRICE_ID = "price_test";
    fakeStripe.checkout.sessions.create.mockResolvedValue({ url: "https://checkout.stripe.com/test" });
    fakeStripe.checkout.sessions.retrieve.mockResolvedValue(session(s.meId, { payment_status: "unpaid" }));
    const buyer = s.t.withIdentity(ME);
    const start = () => buyer.action(api.core.credits.startCheckout, {});
    const confirm = () => buyer.action(api.core.credits.confirmCheckout, { sessionId: "cs_test_1" });
    for (let i = 0; i < 5; i++) await start();
    expect(convexErrorData(await start().catch((error: unknown) => error))?.code).toBe(ERROR_CODES.CHECKOUT_RATE_LIMITED);
    expect(fakeStripe.checkout.sessions.create).toHaveBeenCalledTimes(5);
    for (let i = 0; i < 10; i++) expect(await confirm()).toBe("unpaid");
    expect(convexErrorData(await confirm().catch((error: unknown) => error))?.code).toBe(ERROR_CODES.CHECKOUT_RATE_LIMITED);
    expect(fakeStripe.checkout.sessions.retrieve).toHaveBeenCalledTimes(10);

    const other = { subject: "other", tokenIdentifier: "test|other", email: "other@example.com" };
    await s.t.run((ctx) => ctx.db.insert("users", { email: other.email, clerkId: other.subject }));
    await s.t.withIdentity(other).action(api.core.credits.startCheckout, {});
    expect(fakeStripe.checkout.sessions.create).toHaveBeenCalledTimes(6);
    await deliver(s, "checkout.session.completed", session(s.meId));
    expect(await balance(s)).toBe(25);
  });

  test("needs packs switched on and a price; otherwise says checkout couldn't open", async () => {
    const s = await setup();
    const off = await s.t.withIdentity(ME).action(api.core.credits.startCheckout, {}).catch((error: unknown) => error);
    expect(convexErrorData(off)?.code).toBe(ERROR_CODES.CHECKOUT_UNAVAILABLE);

    process.env.PACKS_ENABLED = "true";
    vi.spyOn(console, "error").mockImplementation(() => {});
    const noPrice = await s.t.withIdentity(ME).action(api.core.credits.startCheckout, {}).catch((error: unknown) => error);
    expect(convexErrorData(noPrice)?.code).toBe(ERROR_CODES.CHECKOUT_UNAVAILABLE);
    expect(fakeStripe.checkout.sessions.create).not.toHaveBeenCalled();
  });

  test("a signed-out visitor can't open one", async () => {
    const s = await setup();
    process.env.PACKS_ENABLED = "true";
    process.env.STRIPE_PRICE_ID = "price_test";
    await expect(s.t.action(api.core.credits.startCheckout, {})).rejects.toThrow(/Sign in/);
    expect(fakeStripe.checkout.sessions.create).not.toHaveBeenCalled();
  });

  test("opens a Managed Payments checkout for one pack, tied to the buyer, back to the page", async () => {
    const s = await setup();
    process.env.PACKS_ENABLED = "true";
    process.env.STRIPE_PRICE_ID = "price_test";
    process.env.NEXT_PUBLIC_APP_URL = "https://breaktheiceberg.com";
    fakeStripe.checkout.sessions.create.mockResolvedValue({ id: "cs_test_1", url: "https://checkout.stripe.com/c/pay/cs_test_1" });

    const result = await s.t.withIdentity(ME).action(api.core.credits.startCheckout, { origin: "http://localhost:5173", returnPath: "/app?x=1" });
    expect(result).toEqual({ url: "https://checkout.stripe.com/c/pay/cs_test_1" });
    expect(fakeStripe.checkout.sessions.create).toHaveBeenCalledWith(expect.objectContaining({
      mode: "payment",
      line_items: [{ price: "price_test", quantity: 1 }],
      client_reference_id: s.meId,
      metadata: { userId: s.meId, packId: PACK_OFFER.id },
      success_url: "http://localhost:5173/credits?session_id={CHECKOUT_SESSION_ID}",
      cancel_url: "http://localhost:5173/app?x=1",
      managed_payments: { enabled: true },
    }));

    await s.t.withIdentity(ME).action(api.core.credits.startCheckout, {
      surface: "settings", returnPath: "/settings?expand=subscription",
    });
    const metadata = { userId: s.meId, packId: PACK_OFFER.id, surface: "settings" };
    expect(fakeStripe.checkout.sessions.create).toHaveBeenLastCalledWith(expect.objectContaining({
      metadata,
      payment_intent_data: { metadata },
      cancel_url: "https://breaktheiceberg.com/settings?expand=subscription",
    }));

    // Another site's origin and an off-site path fall back to the app's own.
    await s.t.withIdentity(ME).action(api.core.credits.startCheckout, { origin: "https://evil.example", returnPath: "//evil.example" });
    expect(fakeStripe.checkout.sessions.create).toHaveBeenLastCalledWith(expect.objectContaining({
      success_url: "https://breaktheiceberg.com/credits?session_id={CHECKOUT_SESSION_ID}",
      cancel_url: "https://breaktheiceberg.com/",
    }));
  });

  test("a Stripe failure reads as checkout couldn't open", async () => {
    const s = await setup();
    process.env.PACKS_ENABLED = "true";
    process.env.STRIPE_PRICE_ID = "price_test";
    vi.spyOn(console, "error").mockImplementation(() => {});
    fakeStripe.checkout.sessions.create.mockRejectedValue(new Error("Managed Payments isn't enabled for this account"));
    const failed = await s.t.withIdentity(ME).action(api.core.credits.startCheckout, {}).catch((error: unknown) => error);
    expect(convexErrorData(failed)?.code).toBe(ERROR_CODES.CHECKOUT_UNAVAILABLE);
  });

  // Value: protects=a malformed app URL reads as checkout couldn't open, like any other setup failure; fails_when=returnOrigin runs outside the try,
  // so the person gets a bare server error; why_new=PR review; seam=none; no_claim=which origins are allowed (the test above)
  test("a malformed app URL reads as checkout couldn't open", async () => {
    const s = await setup();
    process.env.PACKS_ENABLED = "true";
    process.env.STRIPE_PRICE_ID = "price_test";
    process.env.NEXT_PUBLIC_APP_URL = "not a url";
    vi.spyOn(console, "error").mockImplementation(() => {});
    const failed = await s.t.withIdentity(ME).action(api.core.credits.startCheckout, {}).catch((error: unknown) => error);
    expect(convexErrorData(failed)?.code).toBe(ERROR_CODES.CHECKOUT_UNAVAILABLE);
    expect(fakeStripe.checkout.sessions.create).not.toHaveBeenCalled();
  });
});

describe("deleting an account", () => {
  test("removes its credits and ledger, and keeps its payments without the person", async () => {
    const s = await setup();
    await deliver(s, "checkout.session.completed", session(s.meId));
    await s.t.mutation(internal.internal.userDeletion.deleteUserDataPage, { userId: s.meId });
    const left = await s.t.run(async (ctx) => ({
      usage: await ctx.db.query("userAiUsage").collect(),
      ledger: await ctx.db.query("creditLedger").collect(),
      purchases: await ctx.db.query("creditPurchases").collect(),
    }));
    expect(left.usage).toEqual([]);
    expect(left.ledger).toEqual([]);
    expect(left.purchases.map((p) => [p.status, p.userId, p.stripeSessionId])).toEqual([["paid", undefined, "cs_test_1"]]);
  });
});

// Value: protects=buyers get credits back when the merchant keeps the money, pay in any currency, and never lose a newer pack to an old shortfall;
// fails_when=dispute statuses fall back to "open", the pack check reads the shown currency, or settle re-takes a waived shortfall;
// why_new=pass 1 review findings (specialist-batched#1, #2, red-team#1, #2); seam=none; no_claim=live Stripe events (signed locally, Stripe API mocked)
describe("review fixes", () => {
  test.each(["warning_closed", "prevented"])("an inquiry or dispute closed as %s gives the credits back", async (status) => {
    const s = await setup();
    await deliver(s, "checkout.session.completed", session(s.meId));
    await deliver(s, "charge.dispute.created", dispute("warning_needs_response"));
    expect(await balance(s)).toBe(0);
    await deliver(s, "charge.dispute.closed", dispute(status));
    expect(await balance(s)).toBe(25);
    expect((await purchases(s))[0].status).toBe("paid");
  });

  test("a checkout shown in the buyer's own currency is checked in the price's currency", async () => {
    const s = await setup();
    await deliver(
      s,
      "checkout.session.completed",
      session(s.meId, {
        currency: "eur",
        amount_subtotal: 465,
        amount_total: 553,
        currency_conversion: { source_currency: "usd", amount_subtotal: PRICE, amount_total: 595, fx_rate: "0.93" },
      } as unknown as Partial<Stripe.Checkout.Session>),
    );
    expect(await balance(s)).toBe(25);
    // Refunds come in the currency the buyer paid in, and take back their share of it.
    await deliver(s, "charge.refunded", refund(553, 553));
    expect(await balance(s)).toBe(0);
  });

  test("a shortfall from credits already spent is waived, never taken from a pack bought later", async () => {
    const s = await setup();
    vi.spyOn(console, "error").mockImplementation(() => {});
    await deliver(s, "checkout.session.completed", session(s.meId));
    await spendCredits(s, 25);
    await deliver(s, "charge.dispute.created", dispute("needs_response"));
    // A second pack, bought while the first is disputed.
    await deliver(s, "checkout.session.completed", session(s.meId, { id: "cs_test_2", payment_intent: "pi_2" }));
    expect(await balance(s)).toBe(25);
    await deliver(s, "charge.dispute.closed", dispute("lost"));
    expect(await balance(s)).toBe(25);
  });

  test("a won dispute after a waived shortfall gives back only what was taken", async () => {
    const s = await setup();
    vi.spyOn(console, "error").mockImplementation(() => {});
    await deliver(s, "checkout.session.completed", session(s.meId));
    await spendCredits(s, 20);
    await deliver(s, "charge.dispute.created", dispute("needs_response"));
    expect(await balance(s)).toBe(0);
    await deliver(s, "charge.dispute.closed", dispute("won"));
    expect(await balance(s)).toBe(5);
  });

  test("the owner can grant a purchase saved for review, through the ledger, and a full refund reads as refunded", async () => {
    const s = await setup();
    vi.spyOn(console, "error").mockImplementation(() => {});
    await deliver(s, "checkout.session.completed", session(s.meId, { amount_subtotal: 400 }));
    const [review] = await purchases(s);
    expect(review.status).toBe("needs_review");

    expect(await s.t.mutation(internal.internal.credits.grantPurchase, { purchaseId: review._id })).toEqual({ credits: 25, status: "paid" });
    expect(await balance(s)).toBe(25);
    const ledger = await s.t.run((ctx) => ctx.db.query("creditLedger").collect());
    expect(ledger.map((row) => [row.reason, row.delta])).toEqual([["admin_grant", 25]]);
    await expect(s.t.mutation(internal.internal.credits.grantPurchase, { purchaseId: review._id })).rejects.toThrow(/not needs_review/);

    await deliver(s, "charge.refunded", refund(PRICE));
    expect(await balance(s)).toBe(0);
    expect((await purchases(s))[0].status).toBe("refunded");
  });

  test("a review purchase refunded in full reads as refunded", async () => {
    const s = await setup();
    vi.spyOn(console, "error").mockImplementation(() => {});
    await deliver(s, "checkout.session.completed", session(s.meId, { currency: "eur" }));
    await deliver(s, "charge.refunded", refund(PRICE));
    expect((await purchases(s)).map((p) => [p.status, p.creditsApplied])).toEqual([["refunded", 0]]);
  });
});

// Value: protects=one dispute closing in the merchant's favour never restores credits another dispute on the same payment took;
// fails_when=dispute outcomes are kept per payment instead of per dispute; why_new=Codex outside voice blocker (v1/outside-voice#1);
// seam=none; no_claim=Stripe's own sequencing of inquiries and chargebacks (events signed locally)
describe("several disputes on one payment", () => {
  test("an inquiry closing in the merchant's favour doesn't undo a lost chargeback", async () => {
    const s = await setup();
    await deliver(s, "checkout.session.completed", session(s.meId));
    await deliver(s, "charge.dispute.created", dispute("needs_response", "dp_chargeback"));
    await deliver(s, "charge.dispute.closed", dispute("lost", "dp_chargeback"));
    await deliver(s, "charge.dispute.created", dispute("warning_needs_response", "dp_inquiry"));
    await deliver(s, "charge.dispute.closed", dispute("warning_closed", "dp_inquiry"));
    expect(await balance(s)).toBe(0);
    expect((await purchases(s))[0].status).toBe("disputed");
  });

  test("a chargeback opened after an inquiry closed takes the credits back, and winning both restores them", async () => {
    const s = await setup();
    await deliver(s, "checkout.session.completed", session(s.meId));
    await deliver(s, "charge.dispute.created", dispute("warning_needs_response", "dp_inquiry"));
    await deliver(s, "charge.dispute.closed", dispute("warning_closed", "dp_inquiry"));
    expect(await balance(s)).toBe(25);
    await deliver(s, "charge.dispute.created", dispute("needs_response", "dp_chargeback"));
    expect(await balance(s)).toBe(0);
    await deliver(s, "charge.dispute.closed", dispute("won", "dp_chargeback"));
    expect(await balance(s)).toBe(25);
  });
});
