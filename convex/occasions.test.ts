/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api.js";
import type { Doc, Id } from "./_generated/dataModel.js";
import schema from "./schema.js";
import { MAX_OCCASION_SAMPLES } from "./lib/occasions.js";
import { OCCASION_SEEDS } from "./data/occasionSeeds.js";

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

const modules = import.meta.glob("./**/*.ts");
const ADMIN = { subject: "editor", tokenIdentifier: "https://issuer.test|editor", metadata: { isAdmin: "true" } };
const READER = { subject: "reader", tokenIdentifier: "https://issuer.test|reader" };
const counters = { averageViewDuration: 0, totalLikes: 0, totalShows: 0 };

const fullCopy = {
  shortName: "First date",
  tagline: "Skip the interview.",
  seoTitle: "First Date Questions",
  seoDescription: "Questions for a first date.",
  heroHeading: "Not a job interview.",
  heroCopy: "Playful prompts.",
  accentColor: "#E11D48",
  icon: "sparkles",
  tips: ["Answer it yourself too."],
};

async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const playful = await ctx.db.insert("tones", {
      id: "playful", slug: "playful", name: "Playful", promptGuidanceForAI: "", color: "#EA580C", icon: "sun", version: 1, status: "active",
    });
    const wyr = await ctx.db.insert("styles", {
      id: "would-you-rather", slug: "would-you-rather", name: "Would You Rather", structure: "", color: "#D97706", icon: "x", version: 1, status: "active",
    });
    const q = (text: string, extra: Partial<Doc<"questions">> = {}) =>
      ctx.db.insert("questions", { ...counters, text, status: "public", ...extra });
    return {
      playful,
      wyr,
      a: await q("Would you rather sing or dance?", { styleId: wyr, toneId: playful, totalLikes: 5 }),
      b: await q("What's your harmless hill to die on?", { tone: "playful", totalLikes: 9 }),
      c: await q("Coffee or tea?", { styleId: wyr }),
      pending: await q("Held for review?", { status: "pending" }),
      pruned: await q("Retired?", { status: "pruned", tone: "playful" }),
      privateQ: await ctx.db.insert("questions", { ...counters, customText: "Mine", status: "private", authorId: "user|x", kind: "personal" }),
    };
  });
  const admin = t.withIdentity(ADMIN);
  const getOccasion = (id: Id<"occasions">) => t.run((ctx) => ctx.db.get(id)) as Promise<Doc<"occasions">>;

  /** A published occasion holding a, b and c, with a and b as samples. */
  const published = async (slug = "first-date", name = "First Date") => {
    const id = await admin.mutation(api.admin.occasions.createOccasion, { name, slug });
    await admin.mutation(api.admin.occasions.updateOccasion, { id, slug, name, ...fullCopy });
    await admin.mutation(api.admin.occasions.addOccasionQuestions, { id, questionIds: [ids.a, ids.b, ids.c] });
    await admin.mutation(api.admin.occasions.setOccasionSample, { id, questionId: ids.a, isSample: true });
    await admin.mutation(api.admin.occasions.setOccasionSample, { id, questionId: ids.b, isSample: true });
    await admin.mutation(api.admin.occasions.setOccasionStatus, { id, status: "published" });
    return id;
  };
  return { t, ids, admin, getOccasion, published };
}

describe("admin occasion curation", () => {
  test("only admins can read or change occasions", async () => {
    const s = await setup();
    const reader = s.t.withIdentity(READER);
    await expect(reader.query(api.admin.occasions.listOccasionsAdmin, {})).rejects.toThrow("Not an admin");
    await expect(
      reader.mutation(api.admin.occasions.createOccasion, { name: "Road Trip", slug: "road-trip" }),
    ).rejects.toThrow("Not an admin");
  });

  test("creates a draft at the end of the order and refuses a bad or taken URL name", async () => {
    const s = await setup();
    const first = await s.admin.mutation(api.admin.occasions.createOccasion, { name: "First Date", slug: "first-date" });
    const second = await s.admin.mutation(api.admin.occasions.createOccasion, { name: "Road Trip", slug: " Road-Trip " });
    expect(await s.getOccasion(first)).toMatchObject({ status: "draft", order: 0, shortName: "First Date", questionIds: [] });
    expect(await s.getOccasion(second)).toMatchObject({ slug: "road-trip", order: 1 });

    await expect(
      s.admin.mutation(api.admin.occasions.createOccasion, { name: "Again", slug: "first-date" }),
    ).rejects.toThrow("already uses /occasions/first-date");
    await expect(
      s.admin.mutation(api.admin.occasions.createOccasion, { name: "Bad", slug: "first date!" }),
    ).rejects.toThrow("lowercase letters");
  });

  test("adds only public questions, once each", async () => {
    const s = await setup();
    const id = await s.admin.mutation(api.admin.occasions.createOccasion, { name: "First Date", slug: "first-date" });
    const result = await s.admin.mutation(api.admin.occasions.addOccasionQuestions, {
      id,
      questionIds: [s.ids.a, s.ids.pending, s.ids.pruned, s.ids.privateQ, s.ids.a, s.ids.b],
    });
    expect(result).toEqual({ added: 2, skipped: 4 });
    await s.admin.mutation(api.admin.occasions.addOccasionQuestions, { id, questionIds: [s.ids.b, s.ids.c] });
    expect((await s.getOccasion(id)).questionIds).toEqual([s.ids.a, s.ids.b, s.ids.c]);
  });

  test("publishing needs the page copy, a public question and a public sample card", async () => {
    const s = await setup();
    const id = await s.admin.mutation(api.admin.occasions.createOccasion, { name: "First Date", slug: "first-date" });
    await expect(
      s.admin.mutation(api.admin.occasions.setOccasionStatus, { id, status: "published" }),
    ).rejects.toThrow(/Add a tagline\..*Add at least one public question\./);

    await s.admin.mutation(api.admin.occasions.updateOccasion, { id, slug: "first-date", name: "First Date", ...fullCopy });
    await s.admin.mutation(api.admin.occasions.addOccasionQuestions, { id, questionIds: [s.ids.a] });
    await expect(
      s.admin.mutation(api.admin.occasions.setOccasionStatus, { id, status: "published" }),
    ).rejects.toThrow("Star at least one public question as a sample card.");
    await s.admin.mutation(api.admin.occasions.setOccasionSample, { id, questionId: s.ids.a, isSample: true });
    await s.admin.mutation(api.admin.occasions.setOccasionStatus, { id, status: "published" });
    expect((await s.getOccasion(id)).status).toBe("published");

    // A published page can't lose its copy or its URL.
    await expect(
      s.admin.mutation(api.admin.occasions.updateOccasion, { id, slug: "first-date", name: "First Date", ...fullCopy, tagline: " " }),
    ).rejects.toThrow("Add a tagline.");
    await expect(
      s.admin.mutation(api.admin.occasions.updateOccasion, { id, slug: "date-one", name: "First Date", ...fullCopy }),
    ).rejects.toThrow("Unpublish the occasion before changing its URL");
  });

  test("a published deck keeps a public sample card, and only drafts can be deleted", async () => {
    const s = await setup();
    const id = await s.published();
    await s.admin.mutation(api.admin.occasions.removeOccasionQuestions, { id, questionIds: [s.ids.b] });
    // Removing a question also takes it off the sample cards.
    expect(await s.getOccasion(id)).toMatchObject({ questionIds: [s.ids.a, s.ids.c], sampleQuestionIds: [s.ids.a] });
    // The last public sample card can't go, by removing it or by unstarring it.
    await expect(
      s.admin.mutation(api.admin.occasions.removeOccasionQuestions, { id, questionIds: [s.ids.a] }),
    ).rejects.toThrow("public sample card");
    await expect(
      s.admin.mutation(api.admin.occasions.setOccasionSample, { id, questionId: s.ids.a, isSample: false }),
    ).rejects.toThrow("public sample card");
    await expect(
      s.admin.mutation(api.admin.occasions.removeOccasionQuestions, { id, questionIds: [s.ids.a, s.ids.c] }),
    ).rejects.toThrow("at least one public question");

    await expect(s.admin.mutation(api.admin.occasions.deleteOccasion, { id })).rejects.toThrow("Unpublish");
    await s.admin.mutation(api.admin.occasions.setOccasionStatus, { id, status: "draft" });
    await s.admin.mutation(api.admin.occasions.deleteOccasion, { id });
    expect(await s.t.run((ctx) => ctx.db.get(id))).toBeNull();
  });

  test("a sample card must be a public question in the deck, up to the limit", async () => {
    const s = await setup();
    const id = await s.admin.mutation(api.admin.occasions.createOccasion, { name: "First Date", slug: "first-date" });
    await expect(
      s.admin.mutation(api.admin.occasions.setOccasionSample, { id, questionId: s.ids.a, isSample: true }),
    ).rejects.toThrow("Add the question to the deck first.");

    const extra = await s.t.run(async (ctx) =>
      Promise.all(
        Array.from({ length: MAX_OCCASION_SAMPLES + 1 }, (_, i) =>
          ctx.db.insert("questions", { ...counters, text: `Extra ${i}?`, status: "public" }),
        ),
      ),
    );
    await s.admin.mutation(api.admin.occasions.addOccasionQuestions, { id, questionIds: extra });
    for (const questionId of extra.slice(0, MAX_OCCASION_SAMPLES)) {
      await s.admin.mutation(api.admin.occasions.setOccasionSample, { id, questionId, isSample: true });
    }
    await expect(
      s.admin.mutation(api.admin.occasions.setOccasionSample, { id, questionId: extra[MAX_OCCASION_SAMPLES], isSample: true }),
    ).rejects.toThrow(`at most ${MAX_OCCASION_SAMPLES} sample cards`);

    const reversed = [...extra.slice(0, MAX_OCCASION_SAMPLES)].reverse();
    await s.admin.mutation(api.admin.occasions.reorderOccasionSamples, { id, sampleQuestionIds: reversed });
    expect((await s.getOccasion(id)).sampleQuestionIds).toEqual(reversed);
    await expect(
      s.admin.mutation(api.admin.occasions.reorderOccasionSamples, { id, sampleQuestionIds: reversed.slice(1) }),
    ).rejects.toThrow("changed meanwhile");
  });

  test("moves an occasion up or down the order", async () => {
    const s = await setup();
    const a = await s.admin.mutation(api.admin.occasions.createOccasion, { name: "A", slug: "a" });
    const b = await s.admin.mutation(api.admin.occasions.createOccasion, { name: "B", slug: "b" });
    const c = await s.admin.mutation(api.admin.occasions.createOccasion, { name: "C", slug: "c" });
    await s.admin.mutation(api.admin.occasions.moveOccasion, { id: c, direction: "up" });
    await s.admin.mutation(api.admin.occasions.moveOccasion, { id: a, direction: "up" });
    const listed = await s.admin.query(api.admin.occasions.listOccasionsAdmin, {});
    expect(listed.map((occasion: { _id: Id<"occasions"> }) => occasion._id)).toEqual([a, c, b]);
  });

  test("deleting a question takes it out of every deck", async () => {
    const s = await setup();
    const id = await s.published();
    await s.admin.mutation(api.admin.questions.deleteQuestion, { id: s.ids.a });
    expect(await s.getOccasion(id)).toMatchObject({ questionIds: [s.ids.b, s.ids.c], sampleQuestionIds: [s.ids.b] });
  });

  test("the picker lists public library questions with their labels", async () => {
    const s = await setup();
    const { questions, truncated } = await s.admin.query(api.admin.occasions.listPickableQuestions, {});
    expect(truncated).toBe(false);
    expect(questions.map((question: { _id: Id<"questions"> }) => question._id).sort()).toEqual(
      [s.ids.a, s.ids.b, s.ids.c].sort(),
    );
    const a = questions.find((question: { _id: Id<"questions"> }) => question._id === s.ids.a);
    expect(a).toMatchObject({ style: { name: "Would You Rather" }, tone: { name: "Playful" }, topic: null });
    // A question filed by slug only gets the slug's current version.
    const b = questions.find((question: { _id: Id<"questions"> }) => question._id === s.ids.b);
    expect(b?.tone).toEqual({ name: "Playful", color: "#EA580C" });
  });
});

describe("public occasion reads", () => {
  test("lists only published occasions, in order, with their first sample as the preview", async () => {
    const s = await setup();
    await s.admin.mutation(api.admin.occasions.createOccasion, { name: "Draft", slug: "draft-one" });
    await s.published();
    const listed = await s.t.query(api.core.occasions.listOccasions, {});
    expect(listed).toEqual([
      expect.objectContaining({ slug: "first-date", preview: "Would you rather sing or dance?" }),
    ]);

    // When the first sample stops being public, the preview moves on to the next one.
    await s.t.run((ctx) => ctx.db.patch(s.ids.a, { status: "pruned" }));
    const after = await s.t.query(api.core.occasions.listOccasions, {});
    expect(after[0]?.preview).toBe("What's your harmless hill to die on?");
  });

  test("a published occasion whose sample cards all stop being public is hidden until another is starred", async () => {
    const s = await setup();
    const id = await s.published();
    await s.t.run(async (ctx) => {
      await ctx.db.patch(s.ids.a, { status: "pruned" });
      await ctx.db.patch(s.ids.b, { status: "private" });
    });
    expect(await s.t.query(api.core.occasions.listOccasions, {})).toEqual([]);
    expect(await s.t.query(api.core.occasions.getOccasion, { slug: "first-date" })).toBeNull();
    expect(await s.t.query(api.core.occasions.getOccasionDeck, { slug: "first-date", count: 5 })).toBeNull();
    // The admin sees why.
    const [row] = await s.admin.query(api.admin.occasions.listOccasionsAdmin, {});
    expect(row).toMatchObject({ status: "published", publishBlockers: ["Star at least one public question as a sample card."] });

    await s.admin.mutation(api.admin.occasions.setOccasionSample, { id, questionId: s.ids.c, isSample: true });
    expect(await s.t.query(api.core.occasions.listOccasions, {})).toEqual([
      expect.objectContaining({ slug: "first-date", preview: "Coffee or tea?" }),
    ]);
  });

  test("an occasion page shows its public sample cards with labels; drafts and unknown slugs are null", async () => {
    const s = await setup();
    const id = await s.published();
    const page = await s.t.query(api.core.occasions.getOccasion, { slug: "first-date" });
    expect(page?.sampleCards).toEqual([
      { _id: s.ids.a, text: "Would you rather sing or dance?", style: { name: "Would You Rather", color: "#D97706" }, tone: { name: "Playful", color: "#EA580C" }, topic: null },
      { _id: s.ids.b, text: "What's your harmless hill to die on?", style: null, tone: { name: "Playful", color: "#EA580C" }, topic: null },
    ]);

    // A sample that stops being public drops off the page.
    await s.t.run((ctx) => ctx.db.patch(s.ids.a, { status: "pruned" }));
    const after = await s.t.query(api.core.occasions.getOccasion, { slug: "first-date" });
    expect(after?.sampleCards.map((card) => card._id)).toEqual([s.ids.b]);

    expect(await s.t.query(api.core.occasions.getOccasion, { slug: "constructor" })).toBeNull();
    await s.admin.mutation(api.admin.occasions.setOccasionStatus, { id, status: "draft" });
    expect(await s.t.query(api.core.occasions.getOccasion, { slug: "first-date" })).toBeNull();
  });

  test("the deck skips seen, hidden and non-public questions and says how many are left", async () => {
    const s = await setup();
    const id = await s.published();
    await s.t.run((ctx) => ctx.db.patch(id, { questionIds: [s.ids.a, s.ids.b, s.ids.c, s.ids.pending, s.ids.pruned] }));

    const first = await s.t.query(api.core.occasions.getOccasionDeck, { slug: "first-date", count: 2, randomSeed: 0.5 });
    expect(first?.questions).toHaveLength(2);
    expect(first?.remaining).toBe(1);
    expect(first?.questions.every((question) => !("qualityCheck" in question))).toBe(true);

    const rest = await s.t.query(api.core.occasions.getOccasionDeck, {
      slug: "first-date",
      count: 5,
      seen: [s.ids.a],
      hidden: [s.ids.b],
    });
    expect(rest).toEqual({ questions: [expect.objectContaining({ _id: s.ids.c })], remaining: 0 });

    // A hidden style hides its questions in the deck too.
    const noWyr = await s.t.query(api.core.occasions.getOccasionDeck, { slug: "first-date", count: 5, hiddenStyles: [s.ids.wyr] });
    expect(noWyr?.questions.map((question) => question._id)).toEqual([s.ids.b]);

    expect(await s.t.query(api.core.occasions.getOccasionDeck, { slug: "nope", count: 5 })).toBeNull();
  });
});

describe("seedOccasions", () => {
  test("a dry run writes nothing; a real run fills decks from the old filters and can run again", async () => {
    const s = await setup();
    const dry = await s.t.mutation(internal.internal.occasions.seedOccasions, { dryRun: true });
    expect(dry.created).toHaveLength(OCCASION_SEEDS.length);
    expect(await s.t.run((ctx) => ctx.db.query("occasions").collect())).toHaveLength(0);

    await s.t.mutation(internal.internal.occasions.seedOccasions, { dryRun: false, prefill: 10 });
    const firstDate = await s.t.run((ctx) =>
      ctx.db.query("occasions").withIndex("by_slug", (q) => q.eq("slug", "first-date")).unique(),
    );
    // First Date used the Playful tone: by id or by slug, best liked first, never a retired one.
    expect(firstDate).toMatchObject({
      status: "published",
      questionIds: [s.ids.b, s.ids.a],
      sampleQuestionIds: [s.ids.b, s.ids.a],
      seoTitle: "First Date Conversation Starters | Break the Ice(berg)",
      order: 0,
    });
    const roadTrip = await s.t.run((ctx) =>
      ctx.db.query("occasions").withIndex("by_slug", (q) => q.eq("slug", "road-trip")).unique(),
    );
    expect(roadTrip).toMatchObject({ status: "draft", questionIds: [] });

    const again = await s.t.mutation(internal.internal.occasions.seedOccasions, { dryRun: false });
    expect(again.created).toEqual([]);
    expect(again.skipped).toHaveLength(OCCASION_SEEDS.length);
  });
});

describe("getOccasionAdmin", () => {
  test("reads a malformed id as no occasion", async () => {
    const s = await setup();
    expect(await s.admin.query(api.admin.occasions.getOccasionAdmin, { id: "not-an-id" })).toBeNull();
  });
});

describe("occasion audit gaps", () => {
  // Generated by /ship test coverage audit.
  // Value: protects=an admin can start a draft with any name up to the 60-character name limit; fails_when=create copies a long name into the 30-character short name and refuses it; why_new=create tests only use short names; seam=none; no_claim=the exact 30-character boundary
  test("creates a draft whose name is longer than the short-name limit", async () => {
    const s = await setup();
    const name = "Company Holiday Party Conversations"; // 35 characters: under 60, over 30
    const id = await s.admin.mutation(api.admin.occasions.createOccasion, { name, slug: "holiday-party" });
    expect(await s.getOccasion(id)).toMatchObject({ name, shortName: "", status: "draft" });
  });

  // Generated by /ship test coverage audit.
  // Value: protects=a draft cannot take another occasion's URL name but can move to a free one; fails_when=updateOccasion skips the slugTaken check on rename; why_new=only createOccasion's taken-slug refusal was tested; seam=none; no_claim=published renames (tested elsewhere)
  test("renaming a draft refuses a URL name another occasion uses", async () => {
    const s = await setup();
    await s.published();
    const id = await s.admin.mutation(api.admin.occasions.createOccasion, { name: "Road Trip", slug: "road-trip" });
    await expect(
      s.admin.mutation(api.admin.occasions.updateOccasion, { id, slug: "first-date", name: "Road Trip", ...fullCopy }),
    ).rejects.toThrow("Another occasion already uses /occasions/first-date.");
    expect((await s.getOccasion(id)).slug).toBe("road-trip");

    await s.admin.mutation(api.admin.occasions.updateOccasion, { id, slug: "long-drive", name: "Road Trip", ...fullCopy });
    expect((await s.getOccasion(id)).slug).toBe("long-drive");
  });

  // Generated by /ship test coverage audit.
  // Value: protects=a deck batch is capped at 20 and a given seed always deals the same order; fails_when=the count clamp or the seeded shuffle is dropped; why_new=deck tests ask for at most 5 and never compare seeds; seam=none; no_claim=shuffle fairness
  test("caps a deck batch at 20 and deals the same order for the same seed", async () => {
    const s = await setup();
    const id = await s.published();
    const extra = await s.t.run(async (ctx) =>
      Promise.all(Array.from({ length: 25 }, (_, i) => ctx.db.insert("questions", { ...counters, text: `Deck ${i}?`, status: "public" }))),
    );
    await s.admin.mutation(api.admin.occasions.addOccasionQuestions, { id, questionIds: extra });

    const big = await s.t.query(api.core.occasions.getOccasionDeck, { slug: "first-date", count: 1000, randomSeed: 0.25 });
    expect(big?.questions).toHaveLength(20);
    expect(big?.remaining).toBe(8);
    const none = await s.t.query(api.core.occasions.getOccasionDeck, { slug: "first-date", count: -3, randomSeed: 0.25 });
    expect(none).toEqual({ questions: [], remaining: 28 });

    const again = await s.t.query(api.core.occasions.getOccasionDeck, { slug: "first-date", count: 1000, randomSeed: 0.25 });
    const order = (deck: typeof big) => deck?.questions.map((question) => question._id);
    expect(order(again)).toEqual(order(big));
    const other = await s.t.query(api.core.occasions.getOccasionDeck, { slug: "first-date", count: 1000, randomSeed: 0.75 });
    expect(order(other)).not.toEqual(order(big));
  });
});

describe("final review fixes", () => {
  // Value: protects=an approved question whose wording sits in customText can be picked, added and dealt; fails_when=decks read only text; why_new=every fixture question had text; seam=none; no_claim=how the editor stores wording
  test("a public question worded only in customText can join a deck and shows its wording", async () => {
    const s = await setup();
    const custom = await s.t.run((ctx) =>
      ctx.db.insert("questions", { ...counters, customText: "Beach or mountains?", status: "public" }),
    );
    const picker = await s.admin.query(api.admin.occasions.listPickableQuestions, {});
    expect(picker.questions).toContainEqual(expect.objectContaining({ _id: custom, text: "Beach or mountains?" }));

    const id = await s.published();
    expect(await s.admin.mutation(api.admin.occasions.addOccasionQuestions, { id, questionIds: [custom] })).toEqual({ added: 1, skipped: 0 });
    await s.admin.mutation(api.admin.occasions.setOccasionSample, { id, questionId: custom, isSample: true });
    const page = await s.t.query(api.core.occasions.getOccasion, { slug: "first-date" });
    expect(page?.sampleCards.map((card) => card.text)).toContain("Beach or mountains?");
    const deck = await s.t.query(api.core.occasions.getOccasionDeck, { slug: "first-date", count: 20 });
    expect(deck?.questions.map((question: { text: string }) => question.text)).toContain("Beach or mountains?");
  });

  // Value: protects=the occasion page never shows more than six sample cards; fails_when=a sample that becomes public again pushes the list past the cap; why_new=the cap was only enforced when starring; seam=none; no_claim=the admin list's count
  test("the page shows at most six sample cards even when more are stored", async () => {
    const s = await setup();
    const id = await s.published();
    const extra = await s.t.run(async (ctx) => {
      const ids = [];
      for (let i = 0; i < 6; i++) ids.push(await ctx.db.insert("questions", { ...counters, text: `Extra ${i}?`, status: "public" }));
      return ids;
    });
    await s.t.run((ctx) => ctx.db.patch(id, { questionIds: [s.ids.a, s.ids.b, s.ids.c, ...extra], sampleQuestionIds: [s.ids.a, s.ids.b, ...extra] }));
    const page = await s.t.query(api.core.occasions.getOccasion, { slug: "first-date" });
    expect(page?.sampleCards).toHaveLength(6);
  });
});

describe("occasion Spanish", () => {
  test("retired public duplicates keep Spanish on shared cards and previews but leave the deck", async () => {
    const { t, ids, admin, published } = await setup();
    const id = await published();
    const spanish = "¿Café o té?";
    await admin.mutation(api.admin.occasions.saveSpanish, {
      id, questionId: ids.c, sourceText: "Coffee or tea?", text: spanish, published: true,
    });
    await t.run((ctx) => ctx.db.patch(ids.c, { status: "pruned", duplicateOf: ids.a, duplicateWasPublic: true }));
    expect(await t.query(api.core.questions.getQuestionById, { id: ids.c })).toMatchObject({ spanish });
    expect(await t.query(api.core.questions.getQuestionForOgImage, { id: ids.c })).toMatchObject({ spanish });
    const deck = await t.query(api.core.occasions.getOccasionDeck, { slug: "first-date", count: 3 });
    expect(deck?.questions.map((q) => q._id)).not.toContain(ids.c);
  });

  test("starter wording, reviewed edits and hidden drafts follow the same question across decks and links", async () => {
    const { t, ids, admin, published } = await setup();
    const id = await published();
    await published("road-trip", "Road Trip");
    const sourceText = "What smell instantly makes you happy?";
    await t.run((ctx) => ctx.db.patch(ids.a, { text: undefined, customText: sourceText }));
    const spanish = "¿Qué olor te alegra el día al instante?";
    const list = () => t.query(api.core.occasions.listOccasions, {});
    const first = () => t.query(api.core.occasions.getOccasion, { slug: "first-date" });
    const deck = () => t.query(api.core.occasions.getOccasionDeck, { slug: "road-trip", count: 3 });
    const shared = () => t.query(api.core.questions.getQuestionById, { id: ids.a });
    const forReview = async () => (await admin.query(api.admin.occasions.getOccasionAdmin, { id }))?.questions[0].spanish;
    expect((await list())[0].previewSpanish).toBe(spanish);
    expect((await first())?.sampleCards[0].spanish).toBe(spanish);
    expect(await forReview()).toEqual({ text: spanish, status: "starter" });

    const edit = { id, questionId: ids.a, sourceText, text: " ¿Qué aroma te pone de buenas? ", published: true };
    await admin.mutation(api.admin.occasions.saveSpanish, edit);
    const expected = { _id: ids.a, text: sourceText, spanish: edit.text.trim() };
    expect((await deck())?.questions.find((q) => q._id === ids.a)).toMatchObject(expected);
    expect(await shared()).toMatchObject(expected);
    expect(await t.query(api.core.questions.getQuestionForOgImage, { id: ids.a })).toMatchObject({ spanish: edit.text.trim() });
    expect(await t.query(api.core.questions.getQuestionsByIds, { ids: [ids.a] })).toMatchObject([expected]);
    expect(await forReview()).toMatchObject({ status: "published" });

    await admin.mutation(api.admin.occasions.saveSpanish, { ...edit, published: false });
    expect((await list())[0].previewSpanish).toBeUndefined();
    expect((await first())?.sampleCards[0].spanish).toBeUndefined();
    expect((await deck())?.questions.some((q) => q.spanish)).toBe(false);
    expect(await shared()).not.toHaveProperty("spanish");
    expect(await forReview()).toEqual({ text: edit.text.trim(), status: "hidden" });
    expect(await t.run((ctx) => ctx.db.query("questionTranslations").collect())).toHaveLength(1);
    await admin.mutation(api.admin.questions.deleteQuestion, { id: ids.a });
    expect(await t.run((ctx) => ctx.db.query("questionTranslations").collect())).toHaveLength(0);
  });

  test("only admins can translate public deck questions, and changed sources require review", async () => {
    const { t, ids, admin, published } = await setup();
    const id = await published();
    const edit = { id, questionId: ids.c, sourceText: "Coffee or tea?", text: "¿Café o té?", published: true };
    const save = api.admin.occasions.saveSpanish;
    await expect(t.withIdentity(READER).mutation(save, edit)).rejects.toThrow("Not an admin");
    await expect(admin.mutation(save, { ...edit, text: "  " })).rejects.toThrow("1 to 500");
    await expect(admin.mutation(save, { ...edit, questionId: ids.privateQ })).rejects.toThrow("no longer public");
    await admin.mutation(save, edit);
    await t.run((ctx) => ctx.db.patch(ids.c, { text: "Tea or hot chocolate?" }));
    await expect(admin.mutation(save, edit)).rejects.toThrow("English changed");
    expect(await t.query(api.core.questions.getQuestionById, { id: ids.c })).not.toHaveProperty("spanish");
    const review = await admin.query(api.admin.occasions.getOccasionAdmin, { id });
    expect(review?.questions[2].spanish).toEqual({ text: edit.text, status: "outdated" });
    await t.run((ctx) => ctx.db.patch(ids.c, { status: "pending" }));
    await expect(admin.mutation(save, edit)).rejects.toThrow("no longer public");
    expect(await t.query(api.core.questions.getQuestionById, { id: ids.c })).toBeNull();
  });
});
