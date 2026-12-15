import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api, internal } from "../_generated/api.js";
import schema from "../schema.js";
import { convexFunctionModules } from "../../vitestConvexModules.js";

const newTest = () => convexTest(schema, convexFunctionModules);
const counters = { averageViewDuration: 0, totalLikes: 0, totalShows: 0 };

async function seedFixture(t: ReturnType<typeof newTest>) {
  return await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", {
      clerkId: "user_reader",
      tokenIdentifier: "https://issuer.test|reader",
      email: "reader@example.com",
    });
    const otherUserId = await ctx.db.insert("users", {
      clerkId: "user_other",
      tokenIdentifier: "https://issuer.test|other",
      email: "other@example.com",
    });
    const styleId = await ctx.db.insert("styles", {
      id: "would-you-rather",
      slug: "would-you-rather",
      name: "Would You Rather",
      structure: "",
      color: "#D97706",
      icon: "x",
      version: 1,
      status: "active",
    });
    const toneId = await ctx.db.insert("tones", {
      id: "playful",
      slug: "playful",
      name: "Playful",
      promptGuidanceForAI: "",
      color: "#EA580C",
      icon: "sun",
      version: 1,
      status: "active",
    });
    const topicId = await ctx.db.insert("topics", {
      id: "travel",
      slug: "travel",
      name: "Travel",
      version: 1,
      status: "active",
    });
    const questionId = await ctx.db.insert("questions", {
      ...counters,
      text: "Window seat or aisle seat?",
      status: "public",
      styleId,
      toneId,
      topicId,
    });
    const privateOtherId = await ctx.db.insert("questions", {
      ...counters,
      customText: "Secret personal note",
      status: "private",
      authorId: otherUserId,
      kind: "personal",
    });
    return { userId, otherUserId, styleId, toneId, topicId, questionId, privateOtherId };
  });
}

describe("convex/core/interactions.ts", () => {
  test("records a signed-in interaction with snapshotted taxonomy and never mutates analytics or question counters", async () => {
    const t = newTest();
    const s = await seedFixture(t);
    const reader = t.withIdentity({ subject: "user_reader", tokenIdentifier: "https://issuer.test|reader" });

    await reader.mutation(api.core.interactions.recordQuestionInteraction, {
      eventId: "evt-1",
      sessionId: "device-session-should-be-dropped",
      deckRunId: "run-1",
      questionId: s.questionId,
      surface: "occasion",
      occasionSlug: "first-date",
      uiMode: "deck",
      inputMethod: "gesture",
      action: "pass",
      position: 2,
      dwellMs: 1850,
    });

    const rows = await t.run((ctx) => ctx.db.query("questionInteractions").collect());
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      eventId: "evt-1",
      userId: s.userId,
      deckRunId: "run-1",
      questionId: s.questionId,
      styleId: s.styleId,
      toneId: s.toneId,
      topicId: s.topicId,
      surface: "occasion",
      occasionSlug: "first-date",
      uiMode: "deck",
      inputMethod: "gesture",
      action: "pass",
      position: 2,
      dwellMs: 1850,
    });
    expect(rows[0].sessionId).toBeUndefined();

    // Legacy pruning/analytics tables and question counters must stay untouched.
    const question = await t.run((ctx) => ctx.db.get(s.questionId));
    expect(question).toMatchObject({ totalShows: 0, totalLikes: 0, averageViewDuration: 0 });
    expect(await t.run((ctx) => ctx.db.query("analytics").collect())).toEqual([]);
    expect(await t.run((ctx) => ctx.db.query("userQuestions").collect())).toEqual([]);
  });

  test("deduplicates by eventId, clamps dwellMs, and keeps reversesEventId only on undo", async () => {
    const t = newTest();
    const s = await seedFixture(t);
    const reader = t.withIdentity({ subject: "user_reader", tokenIdentifier: "https://issuer.test|reader" });

    await reader.mutation(api.core.interactions.recordQuestionInteraction, {
      eventId: "evt-dup",
      deckRunId: "run-1",
      questionId: s.questionId,
      surface: "occasion",
      occasionSlug: "first-date",
      uiMode: "deck",
      inputMethod: "button",
      action: "like",
      position: 0,
      dwellMs: 99_999_999,
      reversesEventId: "should-be-ignored-on-like",
    });
    await reader.mutation(api.core.interactions.recordQuestionInteraction, {
      eventId: "evt-dup",
      deckRunId: "run-1",
      questionId: s.questionId,
      surface: "occasion",
      occasionSlug: "first-date",
      uiMode: "deck",
      inputMethod: "button",
      action: "like",
      position: 0,
      dwellMs: 500,
    });
    await reader.mutation(api.core.interactions.recordQuestionInteraction, {
      eventId: "evt-undo",
      deckRunId: "run-1",
      questionId: s.questionId,
      surface: "occasion",
      occasionSlug: "first-date",
      uiMode: "deck",
      inputMethod: "keyboard",
      action: "undo",
      position: 0,
      reversesEventId: "evt-dup",
    });

    const rows = await t.run((ctx) => ctx.db.query("questionInteractions").collect());
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      eventId: "evt-dup",
      dwellMs: 10 * 60 * 1000,
    });
    expect(rows[0].reversesEventId).toBeUndefined();
    expect(rows[1]).toMatchObject({
      eventId: "evt-undo",
      action: "undo",
      reversesEventId: "evt-dup",
    });
  });

  test("allows consented anonymous sessions, ignores unattributed anonymous calls, and enforces question visibility", async () => {
    const t = newTest();
    const s = await seedFixture(t);

    // No user and no sessionId -> dropped.
    await t.mutation(api.core.interactions.recordQuestionInteraction, {
      eventId: "evt-anon-unconsented",
      deckRunId: "run-anon",
      questionId: s.questionId,
      surface: "occasion",
      uiMode: "scroll",
      inputMethod: "system",
      action: "impression",
      position: 0,
    });

    // An unlinked account must not fall back to the device's anonymous profile.
    const unlinked = t.withIdentity({ subject: "unlinked", tokenIdentifier: "https://issuer.test|unlinked" });
    await unlinked.mutation(api.core.interactions.recordQuestionInteraction, {
      eventId: "evt-unlinked", sessionId: "sess-123", deckRunId: "run-anon",
      questionId: s.questionId, surface: "feed", uiMode: "scroll",
      inputMethod: "button", action: "like", position: 0,
    });

    // Signed-out with sessionId -> stored.
    await t.mutation(api.core.interactions.recordQuestionInteraction, {
      eventId: "evt-anon-ok",
      sessionId: "sess-123",
      deckRunId: "run-anon",
      questionId: s.questionId,
      surface: "occasion",
      occasionSlug: "road-trip",
      uiMode: "deck",
      inputMethod: "gesture",
      action: "next",
      position: 1,
    });

    // Private question owned by someone else -> dropped even for signed-in user.
    const reader = t.withIdentity({ subject: "user_reader", tokenIdentifier: "https://issuer.test|reader" });
    await reader.mutation(api.core.interactions.recordQuestionInteraction, {
      eventId: "evt-private",
      deckRunId: "run-priv",
      questionId: s.privateOtherId,
      surface: "feed",
      uiMode: "scroll",
      inputMethod: "button",
      action: "like",
      position: 0,
    });

    const rows = await t.run((ctx) => ctx.db.query("questionInteractions").collect());
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      eventId: "evt-anon-ok",
      sessionId: "sess-123",
      action: "next",
    });
    expect(rows[0].userId).toBeUndefined();
  });

  test("lets a reader undo their own like after the question turns private, but not someone else's", async () => {
    const t = newTest();
    const s = await seedFixture(t);
    const reader = t.withIdentity({ subject: "user_reader", tokenIdentifier: "https://issuer.test|reader" });
    const other = t.withIdentity({ subject: "user_other", tokenIdentifier: "https://issuer.test|other" });
    const base = {
      deckRunId: "run-1", questionId: s.questionId, surface: "occasion" as const,
      occasionSlug: "first-date", uiMode: "deck" as const, inputMethod: "button" as const, position: 0,
    };
    await reader.mutation(api.core.interactions.recordQuestionInteraction, { ...base, eventId: "evt-like", action: "like" });
    await t.run(async (ctx) => {
      const author = await ctx.db.insert("users", { clerkId: "user_author", tokenIdentifier: "https://issuer.test|author", email: "author@example.com" });
      await ctx.db.patch(s.questionId, { status: "private", authorId: author });
    });

    // A new decision on an unreadable question is still refused.
    await reader.mutation(api.core.interactions.recordQuestionInteraction, { ...base, eventId: "evt-pass", action: "pass" });
    // Another account cannot borrow the reader's event to write an undo.
    await other.mutation(api.core.interactions.recordQuestionInteraction, {
      ...base, eventId: "evt-foreign-undo", action: "undo", reversesEventId: "evt-like",
    });
    await reader.mutation(api.core.interactions.recordQuestionInteraction, {
      ...base, eventId: "evt-undo", action: "undo", reversesEventId: "evt-like",
    });

    const rows = await t.run((ctx) => ctx.db.query("questionInteractions").collect());
    expect(rows.map((row) => row.eventId)).toEqual(["evt-like", "evt-undo"]);
    expect(rows[1]).toMatchObject({ styleId: s.styleId, toneId: s.toneId, topicId: s.topicId, reversesEventId: "evt-like" });
  });
});

describe("live feed curation", () => {
  test("ranks across the library for the reader only, respects exclusions and retracts a swipe", async () => {
    const t = newTest();
    const s = await seedFixture(t);
    const reader = t.withIdentity({ subject: "user_reader" });
    const other = t.withIdentity({ subject: "user_other" });
    const matching = await t.run(async ctx => {
      for (let i = 0; i < 65; i++) {
        await ctx.db.insert("questions", { ...counters, text: "Other " + i, status: "public" });
      }
      const fields = { ...counters, status: "public" as const, toneId: s.toneId, styleId: s.styleId };
      const hidden = await ctx.db.insert("questions", { ...fields, text: "Hidden", topicId: s.topicId });
      await ctx.db.insert("userQuestions", { userId: s.userId, questionId: hidden, status: "hidden", updatedAt: 1 });
      await ctx.db.insert("questions", { ...fields, text: "Retired", topicId: s.topicId, prunedAt: 1 });
      return await ctx.db.insert("questions", { ...fields, text: "A new match" });
    });
    const vote = {
      questionId: s.questionId, eventId: "like", deckRunId: "run", action: "like",
      surface: "occasion", occasionSlug: "kickback", position: 0, uiMode: "deck", inputMethod: "button",
    } as const;
    const request = { count: 5, seen: [s.questionId], randomSeed: 0.77 };
    const feed = api.core.questions.getNextRandomQuestions;
    const record = api.core.interactions.recordQuestionInteraction;
    await reader.mutation(record, vote);
    const result = await reader.action(feed, request);
    expect(result.personalized).toBe(true);
    expect(result.questions[0]._id).toBe(matching);
    expect(result.questions).toHaveLength(5);
    expect((await reader.action(feed, { ...request, hiddenStyles: [s.styleId] })).questions
      .some(q => q._id === matching)).toBe(false);
    expect((await other.action(feed, request)).personalized).toBe(false);
    expect((await t.action(feed, request)).personalized).toBe(false);
    await reader.mutation(record, { ...vote, action: "undo", reversesEventId: vote.eventId, eventId: "undo" });
    expect((await reader.action(feed, request)).personalized).toBe(false);

    await t.mutation(record, { ...vote, sessionId: "local", eventId: "anonymous" });
    expect((await t.action(feed, { ...request, sessionId: "local" })).personalized).toBe(true);
    expect((await t.action(feed, { ...request, sessionId: "different" })).personalized).toBe(false);
    expect((await reader.action(feed, { ...request, sessionId: "local" })).personalized).toBe(false);
  });

  test("steers both AI attributes while preserving filters and uniform newsletter choices", async () => {
    const t = newTest();
    const s = await seedFixture(t);
    const reader = t.withIdentity({ subject: "user_reader" });
    const others = await t.run(async ctx => {
      const common = { id: "other", slug: "other", name: "Other", color: "#111", icon: "x", status: "active" as const };
      return {
        styleId: await ctx.db.insert("styles", { ...common, structure: "" }),
        toneId: await ctx.db.insert("tones", { ...common, promptGuidanceForAI: "" }),
      };
    });
    const args = { userId: s.userId, seed: 0.55 };
    const style = internal.internal.styles.getRandomStyleForUserId;
    const tone = internal.internal.tones.getRandomToneForUserId;
    expect((await t.query(style, args))?._id).toBe(others.styleId);
    expect((await t.query(tone, args))?._id).toBe(others.toneId);
    await reader.mutation(api.core.interactions.recordQuestionInteraction, {
      questionId: s.questionId, eventId: "like", deckRunId: "a", action: "like",
      surface: "feed", position: 0, uiMode: "scroll", inputMethod: "button",
    });
    expect((await t.query(style, args))?._id).toBe(s.styleId);
    expect((await t.query(tone, args))?._id).toBe(s.toneId);
    expect((await t.query(style, { ...args, personalize: false }))?._id).toBe(others.styleId);
    expect((await t.query(tone, { ...args, personalize: false }))?._id).toBe(others.toneId);
    await t.run(async ctx => {
      const common = { userId: s.userId, status: "hidden" as const, updatedAt: 1 };
      await ctx.db.insert("userStyles", { ...common, styleId: s.styleId });
      await ctx.db.insert("userTones", { ...common, toneId: s.toneId });
    });
    expect((await t.query(style, args))?._id).toBe(others.styleId);
    expect((await t.query(tone, args))?._id).toBe(others.toneId);
  });
});
