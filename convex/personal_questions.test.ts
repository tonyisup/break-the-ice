import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { convexFunctionModules } from "../vitestConvexModules.js";
import { api, internal } from "./_generated/api.js";
import { screenSubmission } from "./lib/personalQuestions";
import { ERROR_MESSAGES } from "./constants.js";
import schema from "./schema.js";

const owner = { subject: "writer", tokenIdentifier: "test|writer" };
const reader = { subject: "reader", tokenIdentifier: "test|reader" };
const editor = { subject: "editor", tokenIdentifier: "test|editor", metadata: { isAdmin: "true" } };
const questions = api.core.questions;

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

async function setup() {
  // Keep dynamically loaded endpoints explicit so the test selector can follow these
  // dependencies through Convex's generated API references.
  const t = convexTest(schema, {
    ...convexFunctionModules,
    "./convex/core/feedback.ts": () => import("./core/feedback"),
    "./convex/core/styles.ts": () => import("./core/styles"),
    "./convex/core/tones.ts": () => import("./core/tones"),
    "./convex/admin/newsletter.ts": () => import("./admin/newsletter"),
    "./convex/admin/occasions.ts": () => import("./admin/occasions"),
    "./convex/admin/pruning.ts": () => import("./admin/pruning"),
    "./convex/admin/review.ts": () => import("./admin/review"),
  });
  const author = t.withIdentity(owner);
  const authorId = await author.mutation(api.core.users.store, {});
  // The reader has an address on file but it need not be in every session.
  await t.withIdentity({ ...reader, email: "reader@example.test" }).mutation(api.core.users.store, {});
  const id = (await author.mutation(questions.addPersonalQuestion, {
    customText: "Original wording?", isPublic: false,
  }))!;
  return { t, author, authorId, id, other: t.withIdentity(reader), admin: t.withIdentity(editor) };
}

test("a missing email cannot select another account for reads, edits, submissions or deletion", async () => {
  const { t, author, other, id } = await setup();
  expect(await author.query(questions.getCustomQuestions, {})).toMatchObject([{ _id: id }]);
  expect(await other.query(questions.getCustomQuestions, {})).toEqual([]);
  expect(await other.query(questions.getQuestionById, { id })).toBeNull();
  expect(await other.query(questions.getQuestionsByIds, { ids: [id] })).toEqual([]);
  await expect(other.mutation(questions.updatePersonalQuestion, {
    questionId: id, customText: "Changed?", isPublic: true,
  })).rejects.toThrow("not authorized");
  await expect(other.mutation(questions.makeQuestionPublic, { questionId: id })).rejects.toThrow("not authorized");
  await expect(other.mutation(questions.deletePersonalQuestion, { questionId: id })).rejects.toThrow("not authorized");
  expect(await t.run(ctx => ctx.db.get(id))).toMatchObject({ status: "private", customText: "Original wording?" });
});

test("a reused address cannot take over a linked account, even after storing the new session", async () => {
  const { t, authorId, id } = await setup();
  const email = "reused@example.test";
  await t.run(ctx => ctx.db.patch(authorId, { email }));
  const stranger = t.withIdentity({ subject: "new", tokenIdentifier: "test|new", email });
  expect(await stranger.query(questions.getQuestionById, { id })).toBeNull();
  const strangerId = await stranger.mutation(api.core.users.store, {});
  expect(strangerId).not.toBe(authorId);
  await stranger.mutation(api.core.feedback.submitFeedback, { text: "Feedback", pageUrl: "/" });
  expect(await t.run(ctx => ctx.db.query("feedback").unique())).toMatchObject({ userId: strangerId });
  await expect(stranger.query(api.core.styles.getRandomStyleForUser, {})).rejects.toThrow("No styles available");
  await expect(stranger.query(api.core.tones.getRandomToneForUser, {})).rejects.toThrow("No tones available");
  await expect(stranger.mutation(api.admin.questions.generateUploadUrl, {})).rejects.toThrow("Not an admin");
  expect(await stranger.query(questions.getCustomQuestions, {})).toEqual([]);
  expect(await t.run(ctx => ctx.db.get(authorId))).toMatchObject({ clerkId: owner.subject });
});

test("admins cannot access or publish drafts through lists, detail, history or status changes", async () => {
  const { t, author, authorId, admin, id } = await setup();
  await author.mutation(api.core.userSettings.updateLikedQuestions, { likedQuestions: [id] });
  expect(await admin.query(api.admin.questions.getQuestions, {})).toEqual([]);
  expect(await admin.query(api.admin.questions.getPendingQuestions, {})).toEqual([]);
  expect(await admin.query(api.admin.questions.getQuestionById, { id })).toBeNull();
  expect(await admin.query(api.admin.users.getUserQuestions, { userId: authorId })).toMatchObject([{ question: null }]);
  for (const status of ["public", "approved", "pending", "pruned"] as const) {
    await expect(admin.mutation(api.admin.questions.updateQuestion, {
      id, status, expectedRevision: 0, reviewReason: "Change status",
    })).rejects.toThrow("Question not found");
  }
  await expect(admin.mutation(api.admin.pruning.flagQuestion, {
    questionId: id, reasons: ["awkward_wording"], notes: "Editorial review",
  })).rejects.toThrow("not available for review");
  await expect(admin.mutation(api.admin.questions.deleteQuestion, { id })).rejects.toThrow("Question not found");
  await expect(admin.action(api.admin.questions.remixQuestion, { id })).rejects.toThrow("Question not found");
  expect(await t.query(questions.getQuestionById, { id })).toBeNull();
  expect(await t.run(ctx => ctx.db.get(id))).toMatchObject({ status: "private" });
});

// Value: protects=private drafts in stale duplicate groups cannot be reviewed, disclosed or recategorized;
// fails_when=rejecting a stale detection copies private wording into review history;
// why_new=existing duplicate tests use public questions or different kinds;
// seam=none; no_claim=production scheduling of duplicate detection.
test("a stale duplicate group cannot expose or modify a newly private draft", async () => {
  const { t, admin, id } = await setup();
  const { keep, detectionId } = await t.run(async ctx => {
    const keep = await ctx.db.insert("questions", {
      text: "Public version?", status: "public", totalLikes: 0, totalShows: 0, averageViewDuration: 0,
    });
    const detectionId = await ctx.db.insert("duplicateDetections", {
      questionIds: [keep, id], reason: "Similar wording", confidence: 0.9, status: "pending",
    });
    return { keep, detectionId };
  });
  const endpoints = api.admin.questions;
  expect(await admin.query(endpoints.getPendingDuplicateDetections, {})).toEqual([]);
  await expect(admin.mutation(endpoints.updateDuplicateDetectionStatus, {
    detectionId, status: "rejected", rejectReason: "Different subjects",
  })).rejects.toThrow("Group membership is stale");
  expect(await admin.query(api.admin.pruning.getReviewHistory, { source: "duplicates" })).toEqual([]);
  await expect(admin.mutation(endpoints.deleteDuplicateQuestions, {
    detectionId, keepQuestionId: keep, questionIdsToDelete: [id], reason: "Same wording",
    expectedRevisions: [keep, id].map(questionId => ({ questionId, revision: 0 })),
  })).rejects.toThrow("Group membership is stale");
  expect(await admin.mutation(endpoints.updateCategories, {
    updates: [{ id, style: "story" }],
  })).toMatchObject([{ id, success: false }]);
  await t.run(ctx => ctx.db.patch(detectionId, { status: "rejected" }));
  const completed = await admin.query(endpoints.getCompletedDuplicateDetections, {});
  expect(completed).toMatchObject([{ questions: [{ _id: keep }] }]);
  expect(await t.run(ctx => ctx.db.get(id))).toMatchObject({ status: "private", customText: "Original wording?" });
});

// Value: protects=pruning workers and reviewers cannot target a draft;
// fails_when=a stale worker queues it or a reviewer can view or decide a stale target;
// why_new=the manual flag test does not cover a queued target;
// seam=none; no_claim=cron scheduling.
test("a stale pruning target cannot be queued, viewed or decided for a private draft", async () => {
  const { t, admin, id } = await setup();
  await t.mutation(internal.admin.pruning.savePruningTargets, {
    targets: [{
      questionId: id, reason: "Low engagement",
      metrics: { totalShows: 12, totalLikes: 0, averageViewDuration: 1, hiddenCount: 2 },
    }],
  });
  expect(await t.run(ctx => ctx.db.query("pruning").collect())).toEqual([]);
  const pruningId = await t.run(ctx => ctx.db.insert("pruning", {
    questionId: id, reason: "Older target", status: "pending",
  }));
  expect(await admin.query(api.admin.pruning.getPendingTargets, {})).toEqual([]);
  for (const decide of [api.admin.pruning.approvePruning, api.admin.pruning.rejectPruning]) {
    await expect(admin.mutation(decide, {
      pruningId, expectedRevision: 0, reason: "Recheck",
    })).rejects.toThrow("no longer available for review");
  }
  expect(await t.run(ctx => ctx.db.get(pruningId))).toMatchObject({ status: "pending" });
  expect(await admin.query(api.admin.pruning.getReviewHistory, { source: "pruning" })).toEqual([]);
});

// Value: protects=old newsletter and occasion references hide newly private wording;
// fails_when=admin views still resolve a private question through a saved ID;
// why_new=normal history and deck tests do not withdraw a previously public question;
// seam=none; no_claim=emails already sent.
test("an occasion and delivery history stop showing wording once the author makes it private", async () => {
  const { t, author, authorId, admin, id } = await setup();
  await t.run(async ctx => {
    await ctx.db.patch(id, { status: "approved" });
    await ctx.db.insert("newsletterDeliveries", {
      userId: authorId, questionId: id, email: "reader@example.test", deliveryDate: "2026-01-01",
      status: "sent", attemptCount: 1, createdAt: 1, updatedAt: 1,
    });
  });
  const occasion = await admin.mutation(api.admin.occasions.createOccasion, { name: "Road Trip", slug: "road-trip" });
  await admin.mutation(api.admin.occasions.addOccasionQuestions, { id: occasion, questionIds: [id] });
  const deck = () => admin.query(api.admin.occasions.getOccasionAdmin, { id: occasion });
  const history = () => admin.query(api.admin.newsletter.getDeliveryHistory, { userId: authorId });
  expect(await deck()).toMatchObject({ questions: [{ text: "Original wording?" }] });
  expect(await history()).toMatchObject([{ questionText: "Original wording?" }]);
  await author.mutation(questions.updatePersonalQuestion, { questionId: id, customText: "Secret draft?", isPublic: false });
  expect(await deck()).toMatchObject({ questions: [{ status: "deleted", text: "(deleted question)", isPublic: false }] });
  const deliveries = await history();
  expect(deliveries).toHaveLength(1);
  expect(deliveries[0].questionText).toBeUndefined();
});

// Value: protects=resubmission checks the retained reviewed text as well as the new wording;
// fails_when=clean customText allows unsafe displayed text back into review;
// why_new=existing screening tests only reject unsafe customText and tags;
// seam=none; no_claim=exhaustive content detection.
test("clean author wording cannot resubmit a legacy question with contact details in reviewed text", async () => {
  const { t, author, id } = await setup();
  await t.run(ctx => ctx.db.patch(id, { text: "Reach me at alex@example.test" }));
  await expect(author.mutation(questions.makeQuestionPublic, { questionId: id }))
    .rejects.toThrow(ERROR_MESSAGES.QUESTION_CONTACT);
  await expect(author.mutation(questions.updatePersonalQuestion, {
    questionId: id, customText: "Who would you call?", isPublic: true,
  })).rejects.toThrow(ERROR_MESSAGES.QUESTION_CONTACT);
  expect(await t.run(ctx => ctx.db.get(id))).toMatchObject({ status: "private", customText: "Original wording?" });
});

test("only the reviewed wording leaves the server after approval, including likes and history", async () => {
  const { t, author, admin, other, id } = await setup();
  await author.mutation(questions.makeQuestionPublic, { questionId: id });
  expect(await t.query(questions.getQuestionById, { id })).toBeNull();
  expect(await admin.query(api.admin.questions.getPendingQuestions, {})).toMatchObject([{ _id: id }]);
  await admin.mutation(api.admin.questions.updateQuestion, {
    id, status: "public", expectedRevision: 1, text: "Reviewed wording?", reviewReason: "Redact",
  });
  await other.mutation(api.core.userSettings.updateLikedQuestions, { likedQuestions: [id] });
  const responses = [
    await t.query(questions.getQuestionById, { id }),
    ...(await t.query(questions.getQuestionsByIds, { ids: [id] })),
    ...(await other.query(questions.getLikedQuestions, {})),
    ...(await other.query(api.core.userSettings.getQuestionHistory, {})).map(entry => entry.question),
  ];
  expect(responses).toHaveLength(4);
  for (const response of responses) {
    expect(response).toMatchObject({ text: "Reviewed wording?" });
    expect(response).not.toHaveProperty("customText");
    expect(response).not.toHaveProperty("authorId");
    expect(JSON.stringify(response)).not.toContain("Original wording?");
  }
});

test("a legacy approval with only customText exposes it as the single published text", async () => {
  const { t, id } = await setup();
  await t.run(ctx => ctx.db.patch(id, { status: "approved" }));
  const published = await t.query(questions.getQuestionById, { id });
  expect(published).toMatchObject({ text: "Original wording?" });
  expect(published).not.toHaveProperty("customText");
});

test.each([
  ["Email me at alex@example.test", ERROR_MESSAGES.QUESTION_CONTACT],
  ["Call (555) 123-4567", ERROR_MESSAGES.QUESTION_CONTACT],
  ["Visit https://example.test", ERROR_MESSAGES.QUESTION_CONTACT],
  ["Go d\u200bie", ERROR_MESSAGES.QUESTION_CONTENT],
  ["What the fuck?", ERROR_MESSAGES.QUESTION_CONTENT],
])("moderation leaves private drafts intact and screens every submission path for %s", async (customText, message) => {
  const { t, author } = await setup();
  for (const create of [questions.addCustomQuestion, questions.addPersonalQuestion]) {
    await expect(author.mutation(create, { customText, isPublic: true })).rejects.toThrow(message);
  }
  const questionId = (await author.mutation(questions.addPersonalQuestion, { customText, isPublic: false }))!;
  await expect(author.mutation(questions.makeQuestionPublic, { questionId })).rejects.toThrow(message);
  await expect(author.mutation(questions.updatePersonalQuestion, { questionId, customText, isPublic: true })).rejects.toThrow(message);
  expect(await t.run(ctx => ctx.db.get(questionId))).toMatchObject({ customText, status: "private" });
});

test("public tags are screened and duplicate checks are normalized and scoped to the author", async () => {
  const { author, other, id } = await setup();
  await expect(author.mutation(questions.addPersonalQuestion, {
    customText: "A new question?", tags: ["alex@example.test"], isPublic: true,
  })).rejects.toThrow(ERROR_MESSAGES.QUESTION_CONTACT);
  const customText = "ORIGINAL   wording?";
  await expect(author.mutation(questions.addCustomQuestion, { customText, isPublic: true }))
    .rejects.toThrow(ERROR_MESSAGES.QUESTION_DUPLICATE);
  await other.mutation(questions.addCustomQuestion, { customText, isPublic: false });
  const questionId = (await author.mutation(questions.addPersonalQuestion, { customText: "New?", isPublic: false }))!;
  await expect(author.mutation(questions.updatePersonalQuestion, { questionId, customText, isPublic: false }))
    .rejects.toThrow(ERROR_MESSAGES.QUESTION_DUPLICATE);
  await author.mutation(questions.updatePersonalQuestion, { questionId: id, customText, isPublic: true });
});

test("withdrawing a question with unchanged wording is allowed despite an existing duplicate", async () => {
  const { t, author, authorId, id } = await setup();
  // An older duplicate can exist from before the check, or from a merge left unresolved.
  await t.run(async ctx => {
    const { _id, _creationTime, ...row } = (await ctx.db.get(id))!;
    await ctx.db.insert("questions", { ...row, authorId, customText: "original wording?" });
  });
  await t.run(ctx => ctx.db.patch(id, { status: "pending" }));
  await author.mutation(questions.updatePersonalQuestion, { questionId: id, customText: "Original wording?", isPublic: false });
  expect(await t.run(ctx => ctx.db.get(id))).toMatchObject({ status: "private" });
  await expect(author.mutation(questions.updatePersonalQuestion, { questionId: id, customText: "Original wording?", isPublic: true }))
    .rejects.toThrow(ERROR_MESSAGES.QUESTION_DUPLICATE);
});

test("creation limits span both entry points and survive deletion, then reset", async () => {
  const { author, other, id } = await setup();
  await author.mutation(questions.deletePersonalQuestion, { questionId: id });
  for (let n = 1; n < 30; n++) {
    await author.mutation(questions.addPersonalQuestion, { customText: `Question ${n}?`, isPublic: false });
  }
  const next = { customText: "Next question?", isPublic: false };
  await expect(author.mutation(questions.addCustomQuestion, next)).rejects.toThrow(ERROR_MESSAGES.QUESTION_CREATE_LIMIT);
  await other.mutation(questions.addPersonalQuestion, next);
  vi.setSystemTime(Date.now() + 3_600_000);
  await author.mutation(questions.addCustomQuestion, next);
});

test("creating, editing and submitting share a review limit, with private saves still available", async () => {
  const { author, id } = await setup();
  for (let n = 0; n < 10; n++) {
    await author.mutation(questions.addCustomQuestion, { customText: `Review ${n}?`, isPublic: true });
  }
  await expect(author.mutation(questions.makeQuestionPublic, { questionId: id }))
    .rejects.toThrow(ERROR_MESSAGES.QUESTION_SUBMIT_LIMIT);
  await expect(author.mutation(questions.updatePersonalQuestion, { questionId: id, customText: "Edited?", isPublic: true }))
    .rejects.toThrow(ERROR_MESSAGES.QUESTION_SUBMIT_LIMIT);
  await author.mutation(questions.updatePersonalQuestion, { questionId: id, customText: "Edited?", isPublic: false });
});

test("pending submissions from before screening must pass it before either approval path publishes them", async () => {
  const { t, admin, id } = await setup();
  await t.run(ctx => ctx.db.patch(id, { status: "pending", customText: "Contact me at alex@example.test" }));
  await expect(admin.mutation(api.admin.review.reviewPendingQuestions, {
    questions: [{ id, expectedRevision: 0 }], decision: "approve",
  })).rejects.toThrow(ERROR_MESSAGES.QUESTION_CONTACT);
  const approval = { id, status: "public" as const, expectedRevision: 0, reviewReason: "Approve" };
  await expect(admin.mutation(api.admin.questions.updateQuestion, approval)).rejects.toThrow(ERROR_MESSAGES.QUESTION_CONTACT);
  await admin.mutation(api.admin.questions.updateQuestion, { ...approval, text: "Who would you call?" });
  const result = await t.query(questions.getQuestionById, { id });
  expect(result?.text).toBe("Who would you call?");
  expect(JSON.stringify(result)).not.toContain("alex@example.test");
});

test("duplicate emails never prevent the linked author from managing a question", async () => {
  const { t, id, authorId } = await setup();
  const email = "shared@example.test";
  await t.run(async ctx => {
    await ctx.db.patch(authorId, { email });
    await ctx.db.insert("users", { email, clerkId: "other-clerk" });
  });
  const linked = t.withIdentity({ ...owner, email });
  await linked.mutation(questions.updatePersonalQuestion, { questionId: id, customText: "Changed?", isPublic: false });
  expect(await linked.query(questions.getCustomQuestions, {})).toMatchObject([{ _id: id, customText: "Changed?" }]);
  await linked.mutation(questions.makeQuestionPublic, { questionId: id });
  await linked.mutation(questions.deletePersonalQuestion, { questionId: id });
  expect(await linked.query(questions.getCustomQuestions, {})).toEqual([]);
});

test("public screening allows ordinary words containing a flagged substring", () => {
  expect(() => screenSubmission("Dinner @ home or out?")).not.toThrow();
  expect(() => screenSubmission("What did you learn in your class?", ["classic"])).not.toThrow();
});
