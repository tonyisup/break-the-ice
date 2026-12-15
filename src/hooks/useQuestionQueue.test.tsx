import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Doc, Id } from "../../convex/_generated/dataModel";
import { useQuestionQueue, type QuestionQueueSource } from "./useQuestionQueue";

function makeQuestion(id: string, text: string): Doc<"questions"> {
  return {
    _id: id as Id<"questions">,
    _creationTime: 1,
    text,
    totalLikes: 0,
    totalShows: 0,
    averageViewDuration: 0,
    status: "public",
  };
}

describe("useQuestionQueue", () => {
  it("counts only retained new saves when a replacement is undone", async () => {
    const loadMore = vi.fn<QuestionQueueSource["loadMore"]>().mockResolvedValue({
      questions: [makeQuestion("q1", "One?"), makeQuestion("q2", "Two?")], hasMore: false,
    });
    const { result } = renderHook(() => useQuestionQueue({ source: { sourceId: "test", loadMore } }));
    await waitFor(() => expect(result.current.items).toHaveLength(2));
    act(() => {
      result.current.advance("like", { inputMethod: "gesture", addedLike: true });
      result.current.advance("like", { inputMethod: "gesture", addedLike: true, evictedId: "q1" as Id<"questions"> });
    });
    expect(result.current.savedIdsInRun).toEqual(["q2"]);
    act(() => { result.current.undo(); });
    expect(result.current.savedIdsInRun).toEqual(["q1"]);
  });

  it("keeps a style hidden mid-load out of the batch that was already in flight", async () => {
    let finish!: (batch: Awaited<ReturnType<QuestionQueueSource["loadMore"]>>) => void;
    const story = (id: string) => ({ ...makeQuestion(id, `${id}?`), styleSlug: "story" });
    const loadMore = vi.fn<QuestionQueueSource["loadMore"]>()
      .mockResolvedValueOnce({ questions: [makeQuestion("q1", "One?")], hasMore: true })
      .mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    const { result } = renderHook(() => useQuestionQueue({
      source: { sourceId: "test", loadMore, prefetchThreshold: 5 },
    }));
    await waitFor(() => expect(loadMore).toHaveBeenCalledTimes(2));
    act(() => { result.current.removeUpcomingMatching((q) => q.styleSlug === "story"); });
    await act(async () => { finish({ questions: [story("q2"), makeQuestion("q3", "Three?")], hasMore: false }); });
    expect(result.current.items.map(q => q._id)).toEqual(["q1", "q3"]);
  });

  it("continues a seeded run, keeping its id and undo history", async () => {
    const items = [makeQuestion("q1", "One?"), makeQuestion("q2", "Two?")];
    const history = [{
      index: 0, questionId: "q1" as Id<"questions">, action: "like" as const, eventId: "evt-like",
      inputMethod: "button" as const, addedLike: true, addedHide: false, evictedId: "q0" as Id<"questions">,
    }];
    const { result } = renderHook(() => useQuestionQueue({
      source: { sourceId: "test", loadMore: vi.fn() },
      seed: { sourceId: "test", items, cursor: 1, hasMore: false, deckRunId: "run-1", history },
    }));
    expect(result.current.deckRunId).toBe("run-1");
    expect(result.current.canUndo).toBe(true);
    let undone: ReturnType<typeof result.current.undo> = null;
    act(() => { undone = result.current.undo(); });
    expect(undone).toMatchObject({ eventId: "evt-like", evictedId: "q0" });
    expect(result.current.current?._id).toBe("q1");
  });

  it("fetches a new occasion immediately and ignores a late result from the old one", async () => {
    let finish!: (batch: Awaited<ReturnType<QuestionQueueSource["loadMore"]>>) => void;
    const pending = new Promise<Awaited<ReturnType<QuestionQueueSource["loadMore"]>>>(resolve => { finish = resolve; });
    const loadMore = vi.fn<QuestionQueueSource["loadMore"]>()
      .mockReturnValueOnce(pending)
      .mockResolvedValueOnce({ questions: [makeQuestion("new", "New?")], hasMore: false });
    const { result, rerender } = renderHook((sourceId) =>
      useQuestionQueue({ source: { sourceId, loadMore } }), { initialProps: "first" });
    rerender("second");
    expect(loadMore).toHaveBeenCalledTimes(2);
    await act(async () => { finish({ questions: [makeQuestion("old", "Old?")], hasMore: false }); });
    expect(result.current.items.map(q => q._id)).toEqual(["new"]);
  });

  it("loads an initial batch, exposes lookahead cards, prefetches near the tail, and completes", async () => {
    const batch1 = [makeQuestion("q1", "One?"), makeQuestion("q2", "Two?"), makeQuestion("q3", "Three?")];
    const batch2 = [makeQuestion("q4", "Four?")];
    const loadMore = vi
      .fn<QuestionQueueSource["loadMore"]>()
      .mockResolvedValueOnce({ questions: batch1, hasMore: true, remaining: 1 })
      .mockResolvedValueOnce({ questions: batch2, hasMore: false, remaining: 0 });

    const { result } = renderHook(() =>
      useQuestionQueue({
        source: {
          sourceId: "occasion:first-date",
          loadMore,
          initialBatchSize: 3,
          batchSize: 3,
          prefetchThreshold: 1,
        },
      }),
    );

    await waitFor(() => expect(result.current.items).toHaveLength(3));
    expect(result.current.current?._id).toBe("q1");
    expect(result.current.upcoming.map((q) => q._id)).toEqual(["q2", "q3"]);
    expect(result.current.totalCount).toBe(4);
    expect(loadMore).toHaveBeenCalledTimes(1);

    // Advance past q1 -> cursor 1, remainingInBuffer = 2 (> threshold 1)
    act(() => {
      result.current.advance("pass", { inputMethod: "gesture" });
    });
    expect(result.current.current?._id).toBe("q2");
    expect(loadMore).toHaveBeenCalledTimes(1);

    // Advance past q2 -> cursor 2, remainingInBuffer = 1 (<= threshold 1) -> prefetches batch2
    act(() => {
      result.current.advance("like", { inputMethod: "gesture", addedLike: true });
    });
    await waitFor(() => expect(result.current.items).toHaveLength(4));
    expect(loadMore).toHaveBeenCalledTimes(2);
    expect(loadMore).toHaveBeenLastCalledWith({
      seen: ["q1", "q2", "q3"],
      count: 3,
      isInitial: false,
    });
    expect(result.current.savedIdsInRun).toEqual(["q2"]);

    // Advance to the end
    act(() => {
      result.current.advance("next", { inputMethod: "button" });
      result.current.advance("pass", { inputMethod: "keyboard" });
    });
    expect(result.current.current).toBeNull();
    expect(result.current.isComplete).toBe(true);
  });

  it("supports undo with exact history reversal and replay with a new deckRunId", async () => {
    const batch = [makeQuestion("q1", "One?"), makeQuestion("q2", "Two?")];
    const loadMore = vi.fn<QuestionQueueSource["loadMore"]>().mockResolvedValue({
      questions: batch,
      hasMore: false,
      remaining: 0,
    });

    const { result } = renderHook(() =>
      useQuestionQueue({
        source: { sourceId: "occasion:dinner-party", loadMore },
      }),
    );

    await waitFor(() => expect(result.current.items).toHaveLength(2));
    const initialRunId = result.current.deckRunId;

    let likedEntry: ReturnType<typeof result.current.advance> = null;
    act(() => {
      likedEntry = result.current.advance("like", {
        eventId: "evt-like-1",
        inputMethod: "gesture",
        addedLike: true,
      });
    });
    expect(likedEntry).toMatchObject({ eventId: "evt-like-1" });
    expect(result.current.current?._id).toBe("q2");
    expect(result.current.savedIdsInRun).toEqual(["q1"]);

    let undone: ReturnType<typeof result.current.undo> = null;
    act(() => {
      undone = result.current.undo();
    });
    expect(undone).toMatchObject({
      index: 0,
      questionId: "q1",
      eventId: "evt-like-1",
      addedLike: true,
    });
    expect(result.current.current?._id).toBe("q1");
    expect(result.current.savedIdsInRun).toEqual([]);
    expect(result.current.canUndo).toBe(false);

    // Replay resets seen ids and generates a new deckRunId
    act(() => {
      result.current.replay();
    });
    await waitFor(() => expect(loadMore).toHaveBeenCalledTimes(2));
    expect(result.current.deckRunId).not.toBe(initialRunId);
    expect(loadMore).toHaveBeenLastCalledWith({
      seen: [],
      count: 15,
      isInitial: true,
    });
  });

  it("preserves seeded items and active cursor when switching from scroll into deck mode", async () => {
    const seeded = [makeQuestion("q1", "One?"), makeQuestion("q2", "Two?"), makeQuestion("q3", "Three?")];
    const loadMore = vi.fn<QuestionQueueSource["loadMore"]>().mockResolvedValue({
      questions: [],
      hasMore: false,
      remaining: 0,
    });

    const { result } = renderHook(() =>
      useQuestionQueue({
        source: { sourceId: "occasion:road-trip", loadMore },
        seed: {
          sourceId: "occasion:road-trip",
          items: seeded,
          cursor: 1,
          hasMore: false,
          remaining: 0,
        },
      }),
    );

    expect(result.current.current?._id).toBe("q2");
    expect(result.current.totalCount).toBe(3);
    expect(loadMore).not.toHaveBeenCalled();
  });
});
