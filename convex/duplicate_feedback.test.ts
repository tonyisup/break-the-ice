/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api.js";
import schema from "./schema.js";
import { saveBorderlineMatches } from "./internal/ai.js";
import { calibrate, calibrationSamples, reviewedPairs } from "./lib/duplicateFeedback.js";
import { openRouterClient } from "./lib/generationRunner.js";

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllTimers();
  vi.useRealTimers();
});

async function setup() {
  vi.useFakeTimers();
  const t = convexTest(schema, import.meta.glob("./**/*.ts"));
  const admin = t.withIdentity({
    subject: "editor",
    tokenIdentifier: "issuer|editor",
    metadata: { isAdmin: "true" },
  });
  const ids = await t.run(async (ctx) => {
    const styleId = await ctx.db.insert("styles", {
      id: "short",
      slug: "short",
      name: "Short",
      color: "#fff",
      icon: "sun",
      structure: "Short",
      status: "active",
    });
    const toneId = await ctx.db.insert("tones", {
      id: "warm",
      slug: "warm",
      name: "Warm",
      color: "#fff",
      icon: "sun",
      promptGuidanceForAI: "Warm",
      status: "active",
    });
    const add = (text: string) =>
      ctx.db.insert("questions", {
        styleId,
        toneId,
        text,
        status: "public",
        averageViewDuration: 0,
        totalShows: 0,
        totalLikes: 0,
      });
    const a = await add("Favorite dinner?");
    const b = await add("What do you like for dinner?");
    const detectionId = await ctx.db.insert("duplicateDetections", {
      questionIds: [a, b],
      status: "pending",
      reason: "High embedding similarity (0.9800)",
      confidence: 0.98,
    });
    const first = await add("Favorite breakfast?");
    const second = await add("What do you eat in the morning?");
    await ctx.db.insert("question_embeddings", { questionId: first, embedding: [1, 0] });
    await ctx.db.insert("question_embeddings", {
      questionId: second,
      embedding: [0.94, Math.sqrt(1 - 0.94 ** 2)],
    });
    return { a, b, first, second, detectionId, styleId, toneId };
  });
  const resolve = () =>
    admin.mutation(api.admin.questions.deleteDuplicateQuestions, {
      detectionId: ids.detectionId,
      keepQuestionId: ids.a,
      questionIdsToDelete: [ids.b],
      reason: "Likely to get the same answers",
      note: "  INTERNAL NOTE  ",
      expectedRevisions: [ids.a, ids.b].map((questionId) => ({ questionId, revision: 0 })),
    });
  return { t, admin, ids, resolve };
}

test("a preset guides the style brief, while admin notes stay in history and undo removes the example", async () => {
  const { t, admin, ids, resolve } = await setup();
  await resolve();
  const [review] = await admin.query(api.admin.pruning.getReviewHistory, { source: "duplicates" });
  expect(review).toMatchObject({ duplicateCategory: "same_answers", duplicateNote: "INTERNAL NOTE" });
  const prompt = () =>
    t.query(internal.internal.generation.buildGenerationPrompt, { styleId: ids.styleId, toneId: ids.toneId });
  const { userPrompt } = await prompt();
  expect(userPrompt).toContain("Likely to get the same answers");
  expect(userPrompt).toContain("What do you like for dinner?");
  expect(userPrompt).not.toContain("INTERNAL NOTE");
  await admin.mutation(api.admin.pruning.undoReview, { reviewId: review._id });
  expect((await prompt()).userPrompt).not.toContain("Reviewed pairs");
  expect(await t.run((ctx) => reviewedPairs(ctx))).toEqual([]);
});

test("distinct examples support legacy labels, ignore custom notes and expire with the wording or visibility", async () => {
  const { t, admin, ids } = await setup();
  await admin.mutation(api.admin.questions.updateDuplicateDetectionStatus, {
    detectionId: ids.detectionId,
    status: "rejected",
    rejectReason: "Same topic, different questions",
  });
  const [review] = await admin.query(api.admin.pruning.getReviewHistory, { source: "duplicates" });
  expect(review.duplicateCategory).toBe("distinct");
  await t.run((ctx) => ctx.db.patch(review._id, { duplicateCategory: undefined }));
  const pairs = () => t.run((ctx) => reviewedPairs(ctx));
  expect(await pairs()).toMatchObject([{ duplicate: false, label: "Same topic, different questions" }]);
  await t.run((ctx) => ctx.db.patch(review._id, { reason: "Never include me" }));
  expect(await pairs()).toMatchObject([{ label: "Different questions" }]);
  await t.run((ctx) => ctx.db.patch(ids.a, { status: "private" }));
  expect(await pairs()).toEqual([]);
  await t.run((ctx) => ctx.db.patch(ids.a, { status: "public", text: "Changed?" }));
  expect(await pairs()).toEqual([]);
  await t.run((ctx) => ctx.db.delete(ids.a));
  expect(await pairs()).toEqual([]);
});

test("suggestions require both classes and use the scan's strict cutoff", () => {
  const positives = Array(5).fill({ duplicate: true, score: 0.98 });
  const negatives = Array(5).fill({ duplicate: false, score: 0.96 });
  expect(calibrate(positives)).toBeNull();
  expect(calibrate([...positives, ...negatives])).toEqual({
    cutoff: 0.96,
    hits: 5,
    positives: 5,
    falseAlarms: 0,
    negatives: 5,
  });
});

test.each(["true", "false", "invalid"])(
  "optional scan with %s verdict preserves human control and accounts for the call",
  async (verdict) => {
    const { t, admin, resolve, ids } = await setup();
    await resolve();
    const create = vi.spyOn(openRouterClient.chat.completions, "create").mockResolvedValue({
      choices: [
        {
          finish_reason: "stop",
          message: { content: verdict === "invalid" ? '{"duplicates":[]}' : `{"duplicates":[${verdict}]}` },
        },
      ],
      usage: { cost: 0.003 },
    } as never);
    const scan = (checkBorderline: boolean) =>
      admin.action(api.admin.ai.startDuplicateDetection, { threshold: 0.95, checkBorderline });
    await scan(false);
    expect(create).not.toHaveBeenCalled();
    const id = await scan(true);
    const progress = await t.run((ctx) => ctx.db.get(id));
    expect(create).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(create.mock.calls)).toContain("Likely to get the same answers");
    expect(JSON.stringify(create.mock.calls)).not.toContain("INTERNAL NOTE");
    expect(progress?.status).toBe("completed");
    expect(progress?.errors.length).toBe(verdict === "invalid" ? 1 : 0);
    expect(progress?.duplicatesFound).toBe(verdict === "true" ? 1 : 0);
    const run = await t.run((ctx) => ctx.db.query("generationRuns").unique());
    expect(await t.query(internal.internal.generation.getGenerationRun, { runId: run!._id })).toMatchObject({
      purpose: "duplicate_check",
      status: verdict === "invalid" ? "failed" : "succeeded",
    });
    expect((await t.run((ctx) => ctx.db.get(ids.second)))?.status).toBe("public");
    if (verdict === "true") {
      await scan(true);
      expect(create).toHaveBeenCalledTimes(1);
    }
  },
);

test("AI skips private candidates and cannot queue a pair withdrawn during a check", async () => {
  const { t, ids, resolve } = await setup();
  const { first, second } = ids;
  const context = () =>
    t.query(internal.internal.questions.borderlineContext, {
      candidates: [{ first, second, score: 0.94 }],
    });
  expect((await context()).candidates).toEqual([]);
  await resolve();
  const [candidate] = (await context()).candidates;
  expect(candidate.pair).toEqual(["Favorite breakfast?", "What do you eat in the morning?"]);
  await t.run((ctx) => ctx.db.patch(second, { status: "private" }));
  expect((await context()).candidates).toEqual([]);
  expect(
    await t.mutation(internal.internal.questions.saveDuplicateDetection, {
      questionIds: [first, second],
      expectedText: candidate.pair,
      confidence: 0.94,
      reason: "AI match",
    }),
  ).toBeNull();
});

test("a failed queue write preserves prior saves and allows later matches", async () => {
  const { ids } = await setup();
  const runMutation = vi
    .fn()
    .mockResolvedValueOnce("saved")
    .mockRejectedValueOnce(new Error("write failed"))
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce("saved");
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const errors: string[] = [];
  const candidates = [ids.a, ids.b, ids.first, ids.second].map((first, i, list) => ({
    first,
    second: list[(i + 1) % list.length],
    score: 0.94,
    pair: ["First?", "Second?"],
  }));
  expect(await saveBorderlineMatches({ runMutation }, candidates, [true, true, true, true], errors)).toBe(2);
  expect(runMutation).toHaveBeenCalledTimes(4);
  expect(log).toHaveBeenCalledOnce();
  expect(errors).toEqual(["Could not save AI match 2 for review."]);
});

test("calibration waits for the reviewed wording's vector and ignores the pre-edit scan score", async () => {
  const { admin, ids, t } = await setup();
  const detectionId = await t.mutation(internal.internal.questions.saveDuplicateDetection, {
    questionIds: [ids.first, ids.second],
    confidence: 0.94,
    reason: "High embedding similarity (0.9400)",
  });
  const text = "What time do you eat breakfast?";
  await admin.mutation(api.admin.questions.updateQuestion, {
    id: ids.second,
    text,
    expectedRevision: 0,
    reviewReason: "Change the invitation",
    reviewSource: "duplicates",
  });
  await admin.mutation(api.admin.questions.updateDuplicateDetectionStatus, {
    detectionId: detectionId!,
    status: "rejected",
    rejectReason: "Same topic, different questions",
  });
  expect(await t.run((ctx) => reviewedPairs(ctx))).toHaveLength(1);
  expect(await t.run((ctx) => calibrationSamples(ctx))).toEqual([]);
  await t.mutation(internal.internal.questions.addEmbedding, {
    questionId: ids.second,
    expectedText: text,
    embedding: [0.8, 0.6],
  });
  expect(await t.run((ctx) => calibrationSamples(ctx))).toEqual([{ duplicate: false, score: 0.8 }]);
});
