import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Doc, Id } from "../../convex/_generated/dataModel";
import { createClientId } from "@/lib/id";

export type QueueAdvanceAction = "like" | "pass" | "next" | "hide";
export type QueueInputMethod = "gesture" | "button" | "keyboard" | "system";

export interface QuestionQueueBatch {
  questions: Doc<"questions">[];
  hasMore: boolean;
  /** Optional number of unseen cards left on the server AFTER this batch. */
  remaining?: number;
}

export interface QuestionQueueSource {
  /** Changing `sourceId` resets the queue and starts a fresh deck run. */
  sourceId: string;
  /** Whether the source is ready to load (e.g. preferences/auth loaded). */
  enabled?: boolean;
  loadMore: (params: {
    seen: Id<"questions">[];
    count: number;
    isInitial: boolean;
  }) => Promise<QuestionQueueBatch>;
  initialBatchSize?: number;
  batchSize?: number;
  prefetchThreshold?: number;
}

export interface QueueHistoryEntry {
  index: number;
  questionId: Id<"questions">;
  action: QueueAdvanceAction;
  eventId: string;
  inputMethod: QueueInputMethod;
  addedLike: boolean;
  addedHide: boolean;
  previousLikeIndex?: number;
  evictedId?: Id<"questions">;
}

export interface AdvanceOptions {
  eventId?: string;
  inputMethod: QueueInputMethod;
  addedLike?: boolean;
  addedHide?: boolean;
  previousLikeIndex?: number;
  evictedId?: Id<"questions">;
}

export interface QuestionQueueSeed {
  sourceId: string;
  items: Doc<"questions">[];
  cursor: number;
  hasMore: boolean;
  remaining?: number | null;
  /** Continue an earlier run (same view switch, no new decision) so Undo still works. */
  deckRunId?: string;
  history?: QueueHistoryEntry[];
}

export interface UseQuestionQueueOptions {
  source: QuestionQueueSource;
  /** Optional pre-loaded items when switching from Scroll -> Deck without refetching. */
  seed?: QuestionQueueSeed | null;
  /** How many cards after `current` to expose for pre-mounted stack depth. */
  stackLookahead?: number;
}

const DEFAULT_INITIAL_BATCH = 15;
const DEFAULT_BATCH_SIZE = 10;
const DEFAULT_PREFETCH_THRESHOLD = 5;

export function useQuestionQueue({
  source,
  seed = null,
  stackLookahead = 2,
}: UseQuestionQueueOptions) {
  const seedMatches = seed !== null && seed.sourceId === source.sourceId && seed.items.length > 0;
  const enabled = source.enabled ?? true;
  const initialBatchSize = source.initialBatchSize ?? DEFAULT_INITIAL_BATCH;
  const batchSize = source.batchSize ?? DEFAULT_BATCH_SIZE;
  const prefetchThreshold = source.prefetchThreshold ?? DEFAULT_PREFETCH_THRESHOLD;

  const [deckRunId, setDeckRunId] = useState<string>(() =>
    (seedMatches && seed.deckRunId) || createClientId(),
  );
  const [items, setItems] = useState<Doc<"questions">[]>(() => (seedMatches ? seed.items : []));
  const [cursor, setCursor] = useState<number>(() =>
    seedMatches ? Math.min(Math.max(0, seed.cursor), seed.items.length) : 0,
  );
  const [hasMore, setHasMore] = useState<boolean>(() => (seedMatches ? seed.hasMore : true));
  const [serverRemaining, setServerRemaining] = useState<number | null>(() =>
    seedMatches ? (seed.remaining ?? null) : null,
  );
  const [history, setHistory] = useState<QueueHistoryEntry[]>(() => (seedMatches ? seed.history ?? [] : []));
  const savedIdsInRun = useMemo(() => {
    const saved = new Set<Id<"questions">>();
    for (const entry of history) {
      if (entry.addedLike) {
        if (entry.evictedId) saved.delete(entry.evictedId);
        saved.add(entry.questionId);
      }
      if (entry.addedHide) saved.delete(entry.questionId);
    }
    return [...saved];
  }, [history]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [replayCount, setReplayCount] = useState(0);

  const itemsRef = useRef(items);
  itemsRef.current = items;
  const cursorRef = useRef(cursor);
  cursorRef.current = cursor;
  const historyRef = useRef(history);
  historyRef.current = history;
  const seenIdsRef = useRef<Set<Id<"questions">>>(
    new Set(seedMatches ? seed.items.map((q) => q._id) : []),
  );
  const isLoadingRef = useRef(false);
  const requestIdRef = useRef(0);
  const sourceRef = useRef(source);
  sourceRef.current = source;
  const prevSourceKeyRef = useRef(source.sourceId);
  // Cards excluded after a batch was requested (a style or tone hidden mid-load). Later
  // batches are filtered too, so a response that was already in flight cannot bring them back.
  const exclusionsRef = useRef<((question: Doc<"questions">) => boolean)[]>([]);

  // Reset when the source key changes (e.g. switching occasion or filter).
  useEffect(() => {
    if (prevSourceKeyRef.current === source.sourceId) return;
    prevSourceKeyRef.current = source.sourceId;
    requestIdRef.current++;
    isLoadingRef.current = false;

    const canSeed = seed !== null && seed.sourceId === source.sourceId && seed.items.length > 0;
    const nextItems = canSeed ? seed.items : [];
    const nextHistory = canSeed ? seed.history ?? [] : [];
    setDeckRunId((canSeed && seed.deckRunId) || createClientId());
    setItems(nextItems);
    itemsRef.current = nextItems;
    seenIdsRef.current = new Set(nextItems.map((q) => q._id));
    const nextCursor = canSeed ? Math.min(Math.max(0, seed.cursor), nextItems.length) : 0;
    cursorRef.current = nextCursor;
    historyRef.current = nextHistory;
    setCursor(nextCursor);
    setHasMore(canSeed ? seed.hasMore : true);
    setServerRemaining(canSeed ? (seed.remaining ?? null) : null);
    setHistory(nextHistory);
    setIsLoading(false);
    setError(null);
  }, [source.sourceId, seed]);

  const loadMore = useCallback(async () => {
    if (!enabled || isLoadingRef.current || !hasMore) return;

    const currentRequestId = ++requestIdRef.current;
    isLoadingRef.current = true;
    setIsLoading(true);
    setError(null);

    const isInitial = itemsRef.current.length === 0;
    const count = isInitial ? initialBatchSize : batchSize;

    try {
      const batch = await sourceRef.current.loadMore({
        seen: Array.from(seenIdsRef.current),
        count,
        isInitial,
      });

      if (currentRequestId !== requestIdRef.current) return;

      const existingIds = new Set(itemsRef.current.map((q) => q._id));
      const uniqueNew = batch.questions.filter((q) => !existingIds.has(q._id));
      uniqueNew.forEach((q) => seenIdsRef.current.add(q._id));
      const playable = uniqueNew.filter((q) => !exclusionsRef.current.some((excluded) => excluded(q)));

      if (playable.length > 0) {
        const nextItems = [...itemsRef.current, ...playable];
        itemsRef.current = nextItems;
        setItems(nextItems);
      }

      setHasMore(batch.hasMore && (uniqueNew.length > 0 || batch.remaining === undefined || batch.remaining > 0));
      if (batch.remaining !== undefined) {
        setServerRemaining(batch.remaining);
      } else if (!batch.hasMore) {
        setServerRemaining(0);
      }
    } catch (err) {
      if (currentRequestId !== requestIdRef.current) return;
      console.error("Failed to load queue batch:", err);
      setError("Couldn't load questions. Check your connection and try again.");
    } finally {
      if (currentRequestId === requestIdRef.current) {
        isLoadingRef.current = false;
        setIsLoading(false);
      }
    }
  }, [enabled, hasMore, initialBatchSize, batchSize]);

  // Initial load and tail prefetch as cursor advances.
  useEffect(() => {
    if (!enabled || !hasMore || error || isLoadingRef.current) return;
    const remainingInBuffer = items.length - cursor;
    if (items.length === 0 || remainingInBuffer <= prefetchThreshold) {
      void loadMore();
    }
  }, [source.sourceId, enabled, hasMore, error, items.length, cursor, prefetchThreshold, loadMore, replayCount]);

  const advance = useCallback(
    (action: QueueAdvanceAction, options: AdvanceOptions): QueueHistoryEntry | null => {
      const activeIndex = cursorRef.current;
      const currentCard = itemsRef.current[activeIndex];
      if (!currentCard) return null;

      const entry: QueueHistoryEntry = {
        index: activeIndex,
        questionId: currentCard._id,
        action,
        eventId: options.eventId ?? createClientId(),
        inputMethod: options.inputMethod,
        addedLike: !!options.addedLike,
        addedHide: !!options.addedHide,
        previousLikeIndex: options.previousLikeIndex,
        evictedId: options.evictedId,
      };

      const nextHistory = [...historyRef.current, entry];
      historyRef.current = nextHistory;
      setHistory(nextHistory);
      const nextCursor = Math.min(activeIndex + 1, itemsRef.current.length);
      cursorRef.current = nextCursor;
      setCursor(nextCursor);
      return entry;
    },
    [],
  );

  const undo = useCallback((): QueueHistoryEntry | null => {
    const currentHistory = historyRef.current;
    if (currentHistory.length === 0) return null;

    const entry = currentHistory[currentHistory.length - 1];
    const nextHistory = currentHistory.slice(0, -1);
    historyRef.current = nextHistory;
    setHistory(nextHistory);

    cursorRef.current = entry.index;
    setCursor(entry.index);
    return entry;
  }, []);

  const replay = useCallback(() => {
    requestIdRef.current++;
    isLoadingRef.current = false;
    setDeckRunId(createClientId());
    itemsRef.current = [];
    cursorRef.current = 0;
    historyRef.current = [];
    seenIdsRef.current = new Set();
    setItems([]);
    setCursor(0);
    setHasMore(true);
    setServerRemaining(null);
    setHistory([]);
    setError(null);
    setIsLoading(false);
    setReplayCount((c) => c + 1);
  }, []);

  const retry = useCallback(() => {
    setError(null);
    void loadMore();
  }, [loadMore]);

  const replaceQuestion = useCallback(
    (originalId: Id<"questions">, replacement: Doc<"questions">) => {
      seenIdsRef.current.add(replacement._id);
      setItems((prev) => {
        const next = prev.map((q) => (q._id === originalId ? replacement : q));
        itemsRef.current = next;
        return next;
      });
    },
    [],
  );

  const removeUpcomingMatching = useCallback(
    (predicate: (question: Doc<"questions">) => boolean) => {
      exclusionsRef.current = [...exclusionsRef.current, predicate];
      const activeIndex = cursorRef.current;
      setItems((prev) => {
        const beforeCursor = prev.slice(0, activeIndex);
        const fromCursor = prev.slice(activeIndex).filter((q) => !predicate(q));
        const next = [...beforeCursor, ...fromCursor];
        itemsRef.current = next;
        return next;
      });
    },
    [],
  );

  const current = items[cursor] ?? null;
  const upcoming = useMemo(
    () => items.slice(cursor + 1, cursor + 1 + stackLookahead),
    [items, cursor, stackLookahead],
  );
  const totalCount = serverRemaining !== null ? items.length + serverRemaining : null;
  const isComplete = !isLoading && !error && !hasMore && cursor >= items.length;
  const isWaitingForMore = isLoading && cursor >= items.length;

  return {
    deckRunId,
    items,
    cursor,
    current,
    upcoming,
    history,
    canUndo: history.length > 0,
    savedIdsInRun,
    totalCount,
    hasMore,
    isLoading,
    isWaitingForMore,
    isComplete,
    error,
    advance,
    undo,
    replay,
    retry,
    replaceQuestion,
    removeUpcomingMatching,
  };
}
