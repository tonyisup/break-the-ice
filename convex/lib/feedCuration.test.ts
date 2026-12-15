import { describe, expect, test } from "vitest";
import type { Doc, Id } from "../_generated/dataModel.js";
import { deriveProfiles, rankFeed, sampleAttribute } from "./feedCuration.js";
import { summarizeOccasions } from "./curationMetrics.js";
import { shuffleWithSeed } from "./random.js";

type Event = Doc<"questionInteractions">;
function event(action: Event["action"], overrides: Partial<Event> = {}): Event {
  return {
    _id: action as Id<"questionInteractions">, _creationTime: 1,
    eventId: action, sessionId: "visitor", deckRunId: "run", position: 0,
    questionId: "q" as Id<"questions">, styleId: "story" as Id<"styles">,
    toneId: "warm" as Id<"tones">, topicId: "family" as Id<"topics">,
    surface: "occasion", occasionSlug: "kickback", uiMode: "deck",
    action, inputMethod: "button", createdAt: 1, ...overrides,
  };
}

describe("convex/lib/feedCuration.ts", () => {
  test("keeps passes local, gives dwell little weight, and discounts occasion likes", () => {
    const pass = deriveProfiles([event("pass")]);
    expect(pass.global.styleId.size).toBe(0);
    expect(pass.occasions.get("kickback")?.toneId.get("warm")).toBeLessThan(0);
    expect(deriveProfiles([event("next")]).global.styleId.size).toBe(0);
    const dwell = deriveProfiles([event("next", { dwellMs: 600000 })]);
    const like = deriveProfiles([event("like")]);
    expect(dwell.global.topicId.get("family")).toBeLessThan(0.05);
    expect(like.global.styleId.get("story")).toBeCloseTo(0.35);
    expect(like.occasions.get("kickback")?.styleId.get("story")).toBe(1);
    expect(deriveProfiles([event("share", { surface: "feed" })]).global.toneId.get("warm")).toBeGreaterThan(1);
  });

  test("replays cannot farm likes, and only an undo for the same decision cancels it", () => {
    const like = event("like");
    const undo = event("undo", { reversesEventId: like.eventId });
    expect(deriveProfiles([undo, like]).global.styleId.size).toBe(0);
    expect(deriveProfiles([event("unlike"), like]).global.styleId.size).toBe(0);
    expect(deriveProfiles([event("hide"), like]).global.styleId.size).toBe(0);
    expect(deriveProfiles([{ ...undo, reversesEventId: "hide" }, event("hide"), like]).global.styleId.size).toBe(1);
    for (const mismatch of [{ sessionId: "other" }, { deckRunId: "other" }, { position: 2 }, { occasionSlug: "other" }]) {
      const profile = deriveProfiles([{ ...undo, ...mismatch }, like, { ...like, eventId: "repeat", deckRunId: "replay" }]);
      expect(profile.global.styleId.get("story")).toBeCloseTo(0.35);
    }
  });

  test("keeps seeded random draws, avoids recent repeats, and exhausts fresh cards first", () => {
    const { global } = deriveProfiles([event("like")]);
    const candidates = Array.from({ length: 40 }, (_, i) => ({
      _id: String(i) as Id<"questions">, _creationTime: 1, averageViewDuration: 0, totalLikes: 0, totalShows: 0,
      styleId: (i < 12 ? "story" : "other-" + i) as Id<"styles">,
    }));
    const recent = { ...candidates[0], lastShownAt: Date.now() };
    const pool = [recent, ...candidates.slice(1)];
    const first = rankFeed(pool, global, 10, 0.2, Date.now());
    expect(first[0].styleId).toBe("story");
    expect(first[1]).toEqual(shuffleWithSeed([...pool], 0.2).find(q => q !== recent && q !== first[0]));
    expect(first[2].styleId).not.toBe("story");
    expect(new Set(first).size).toBe(10);
    expect(rankFeed(pool, global, 10, 0.2, Date.now())).toEqual(first);
    expect(rankFeed(pool, global, 40, 0.2, Date.now())[39]).toEqual(recent);
    global.recent = [event("impression")];
    expect(rankFeed(pool, global, 1, 0.2, Date.now())[0].styleId).not.toBe("story");
  });

  test("mixes seven scored picks and three random picks per ten and retains an AI exploration floor", () => {
    const { global } = deriveProfiles([event("like")]);
    global.styleId.set("story", 100);
    const candidates = Array.from({ length: 500 }, (_, i) => ({
      _id: String(i) as Id<"questions">, _creationTime: 1, averageViewDuration: 0, totalLikes: 0, totalShows: 0,
      styleId: (i < 10 ? "story" : "other") as Id<"styles">,
    }));
    expect(rankFeed(candidates, global, 10, 0.1, Date.now()).filter(q => q.styleId === "story")).toHaveLength(7);
    const visible = [{ slug: "a" }, { slug: "b" }];
    const versions = new Map([["a", [{ _id: "story" }]], ["b", [{ _id: "other" }]]]);
    const picks = Array.from({ length: 1000 }, (_, i) => sampleAttribute(visible, versions, global.styleId, i / 1000));
    const rare = picks.filter(p => p.slug === "b").length;
    expect(rare).toBeGreaterThanOrEqual(150);
    expect(rare).toBeLessThan(500);
  });
});

describe("convex/lib/curationMetrics.ts", () => {
  test("includes time spent before sharing or hiding a card", () => {
    const report = summarizeOccasions([event("hide", { dwellMs: 720 }), event("share", { dwellMs: 900 })]);
    expect(report.deck.medianDwellMs).toMatchObject({ hide: 720, share: 900 });
  });

  test("reports measurable runs only, excluding reversed likes and dwell", () => {
    const impression = event("impression", { deckSize: 1, isReplay: true });
    const events = [event("undo", { reversesEventId: "like" }), event("like", { dwellMs: 5000 }), impression];
    const { deck, scroll } = summarizeOccasions(events);
    expect(deck).toMatchObject({ runs: 1, measurableRuns: 1, completionRate: 0, replays: 1,
      likesPer100: 0, undoRate: 1, medianDwellMs: { like: null } });
    expect(scroll.completionRate).toBeNull();
    expect(summarizeOccasions([event("pass", { dwellMs: 720 }), ...events]).deck)
      .toMatchObject({ completionRate: 1, medianDwellMs: { pass: 720 } });
  });
});
