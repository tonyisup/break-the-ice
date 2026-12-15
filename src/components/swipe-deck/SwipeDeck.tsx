import type { QuestionLanguage } from "@/lib/questionLanguage";
import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import { AnimatePresence } from "framer-motion";
import { toast } from "sonner";
import type { Doc, Id } from "../../../convex/_generated/dataModel";
import type { OccasionSummary } from "@/config/occasions";
import type { ItemDetails } from "@/components/item-detail-drawer/item-detail-drawer";
import { ModernQuestionCard } from "@/components/modern-question-card";
import { Button } from "@/components/ui/button";
import { createClientId } from "@/lib/id";
import { createHiddenTaxonomyMatcher } from "@/lib/hiddenTaxonomy";
import type { StorageLimitBehavior } from "@/hooks/useStorage";
import {
  useQuestionQueue,
  type QueueAdvanceAction,
  type QueueInputMethod,
  type QuestionQueueSeed,
  type QuestionQueueSource,
  type QueueHistoryEntry,
} from "@/hooks/useQuestionQueue";
import { SwipeCardShell, type SwipeExitDirection } from "./SwipeCardShell";
import { DeckActionBar } from "./DeckActionBar";
import { DeckRecapCard } from "./DeckRecapCard";

export interface SwipeInteractionPayload {
  eventId: string;
  deckRunId: string;
  questionId: Id<"questions">;
  action: "impression" | "like" | "unlike" | "pass" | "next" | "hide" | "share" | "undo";
  inputMethod: QueueInputMethod;
  position: number;
  dwellMs?: number;
  reversesEventId?: string;
  deckSize?: number;
  isReplay?: boolean;
}

export interface SwipeDeckProps {
  language?: QuestionLanguage;
  occasion: OccasionSummary;
  otherOccasions: readonly OccasionSummary[];
  source: QuestionQueueSource;
  seed?: QuestionQueueSeed | null;
  stylesMap: Map<string, Doc<"styles">>;
  tonesMap: Map<string, Doc<"tones">>;
  topicsMap: Map<string, any>;
  likedQuestions: Id<"questions">[];
  hiddenQuestions: Id<"questions">[];
  likedLimit: number;
  hiddenLimit: number;
  storageLimitBehavior: StorageLimitBehavior;
  onLikeQuestion: (questionId: Id<"questions">) => void;
  onUnlikeQuestion: (questionId: Id<"questions">, evictedId?: Id<"questions">) => void;
  onHideQuestion: (questionId: Id<"questions">) => void;
  onUnhideQuestion: (questionId: Id<"questions">, evictedId?: Id<"questions">, previousLikeIndex?: number) => void;
  onHideStyle: (styleId: Id<"styles">) => void;
  onHideTone: (toneId: Id<"tones">) => void;
  onAnchorItem: (item: ItemDetails) => void;
  onSelectOccasion: (occasion: OccasionSummary | null) => void;
  onRecordInteraction: (payload: SwipeInteractionPayload) => void;
  /** False while interactions cannot be logged (no account and no analytics consent yet). */
  canRecordInteractions?: boolean;
  onRecordSeen: (question: Doc<"questions">, dwellMs: number) => void;
  onActiveQuestionChange?: (question: Doc<"questions"> | null) => void;
  onQueueSnapshotChange?: (snapshot: {
    items: Doc<"questions">[];
    cursor: number;
    hasMore: boolean;
    remaining: number | null;
    deckRunId: string;
    history: QueueHistoryEntry[];
  }) => void;
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

function isInsideDialog(target: EventTarget | null): boolean {
  return target instanceof Element && Boolean(target.closest("[role='dialog']"));
}

export function SwipeDeck({
  language,
  occasion,
  otherOccasions,
  source,
  seed = null,
  stylesMap,
  tonesMap,
  topicsMap,
  likedQuestions,
  hiddenQuestions,
  likedLimit,
  hiddenLimit,
  storageLimitBehavior,
  onLikeQuestion,
  onUnlikeQuestion,
  onHideQuestion,
  onUnhideQuestion,
  onHideStyle,
  onHideTone,
  onAnchorItem,
  onSelectOccasion,
  onRecordInteraction,
  canRecordInteractions = true,
  onRecordSeen,
  onActiveQuestionChange,
  onQueueSnapshotChange,
}: SwipeDeckProps) {
  const {
    current: currentCard,
    upcoming,
    items,
    cursor,
    deckRunId,
    history,
    canUndo,
    savedIdsInRun,
    totalCount,
    hasMore,
    isWaitingForMore,
    isComplete,
    error,
    advance,
    undo,
    replay,
    retry,
    replaceQuestion,
    removeUpcomingMatching,
  } = useQuestionQueue({ source, seed });
  const [dragLocked, setDragLocked] = useState(false);

  const replayRef = useRef(false);
  const stackRef = useRef<HTMLDivElement>(null);
  const visibleSince = useRef<number | null>(null);
  const elapsed = useRef(0);
  const dwell = useCallback(() => elapsed.current +
    (visibleSince.current === null ? 0 : Math.max(0, Date.now() - visibleSince.current)), []);
  const loggedImpressionsRef = useRef<Set<string>>(new Set());
  const loggedSeenRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    replayRef.current = false;
  }, [source.sourceId]);

  const flushSeen = useCallback(
    (runId: string, question: Doc<"questions">, dwellMs: number) => {
      const key = `${runId}:${question._id}`;
      if (loggedSeenRef.current.has(key)) return;
      loggedSeenRef.current.add(key);
      onRecordSeen(question, dwellMs);
    },
    [onRecordSeen],
  );

  // Sync queue snapshot upward so toggling Deck -> Scroll keeps order and cursor.
  useEffect(() => {
    onQueueSnapshotChange?.({
      items,
      cursor,
      hasMore,
      remaining: totalCount !== null ? Math.max(0, totalCount - items.length) : null,
      deckRunId,
      history,
    });
  }, [items, cursor, hasMore, totalCount, deckRunId, history, onQueueSnapshotChange]);

  // Reset drag lock whenever the active card changes.
  useEffect(() => {
    setDragLocked(false);
  }, [currentCard?._id]);

  // Changes to callbacks, preferences or the remaining count during a prefetch
  // must not restart the dwell clock or flush a card the reader is still on.
  const recordImpression = useEffectEvent((question: Doc<"questions"> | null) => {
    // Mark a card only once it is actually logged, so it can still be logged when
    // logging becomes possible (consent given, account loaded) while it is on screen.
    if (!question || !canRecordInteractions) return;
    const key = `${deckRunId}:${cursor}:${question._id}`;
    if (loggedImpressionsRef.current.has(key)) return;
    loggedImpressionsRef.current.add(key);
    onRecordInteraction({
      eventId: createClientId(),
      deckRunId,
      questionId: question._id,
      action: "impression",
      deckSize: totalCount ?? undefined,
      isReplay: replayRef.current || undefined,
      inputMethod: "system",
      position: cursor,
    });
  });
  const leaveCard = useEffectEvent(flushSeen);
  const setActive = useEffectEvent((question: Doc<"questions"> | null) => onActiveQuestionChange?.(question));
  useEffect(() => {
    setActive(currentCard);
    const stack = stackRef.current;
    if (!currentCard || !stack) return;
    elapsed.current = 0;
    let shown = false;
    const rect = stack.getBoundingClientRect();
    let inView = rect.bottom >= 0 && rect.top < window.innerHeight;
    const updateVisibility = () => {
      if (inView && !document.hidden) {
        if (visibleSince.current !== null) return;
        visibleSince.current = Date.now();
        shown = true;
        recordImpression(currentCard);
      } else {
        elapsed.current = dwell();
        visibleSince.current = null;
      }
    };
    let disposed = false;
    const observer = typeof IntersectionObserver === "undefined" ? null :
      new IntersectionObserver(([entry]) => {
        if (disposed) return;
        inView = entry.isIntersecting;
        updateVisibility();
      });
    observer?.observe(stack);
    document.addEventListener("visibilitychange", updateVisibility);
    updateVisibility();
    return () => {
      disposed = true;
      observer?.disconnect();
      document.removeEventListener("visibilitychange", updateVisibility);
      if (shown) leaveCard(deckRunId, currentCard, dwell());
      visibleSince.current = null;
    };
    // Effect Events read the latest callbacks without restarting the visit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentCard, cursor, deckRunId, dwell]);

  // Logging just became possible: record the card on screen now, if it is still visible.
  const recordVisibleImpression = useEffectEvent(() => {
    if (currentCard && visibleSince.current !== null) recordImpression(currentCard);
  });
  useEffect(() => {
    if (canRecordInteractions) recordVisibleImpression();
    // Effect Events are never dependencies.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canRecordInteractions]);

  const commitAction = useCallback(
    (action: QueueAdvanceAction, inputMethod: QueueInputMethod): boolean => {
      if (!currentCard) return false;

      const dwellMs = dwell();
      const position = cursor;

      if (action === "like") {
        const alreadyLiked = likedQuestions.includes(currentCard._id);
        if (!alreadyLiked && likedQuestions.length >= likedLimit && storageLimitBehavior === "block") {
          toast.info(
            `You've reached the limit of ${likedLimit} liked questions. Sign in to like more, or remove some first.`,
          );
          return false;
        }
        if (!alreadyLiked) {
          onLikeQuestion(currentCard._id);
        }
        const eventId = createClientId();
        advance("like", {
          eventId,
          inputMethod,
          addedLike: !alreadyLiked,
          evictedId: !alreadyLiked && likedQuestions.length >= likedLimit ? likedQuestions[0] : undefined,
        });
        flushSeen(deckRunId, currentCard, dwellMs);
        onRecordInteraction({
          eventId,
          deckRunId,
          questionId: currentCard._id,
          action: "like",
          inputMethod,
          position,
          dwellMs,
        });
        return true;
      }

      if (action === "hide") {
        const alreadyHidden = hiddenQuestions.includes(currentCard._id);
        if (!alreadyHidden && hiddenQuestions.length >= hiddenLimit && storageLimitBehavior === "block") {
          toast.info(
            `You've reached the limit of ${hiddenLimit} hidden questions. Sign in to hide more, or unhide some in Settings.`,
          );
          return false;
        }
        const likeIndex = likedQuestions.indexOf(currentCard._id);
        if (!alreadyHidden) {
          onHideQuestion(currentCard._id);
        }
        const eventId = createClientId();
        advance("hide", {
          eventId,
          inputMethod,
          addedHide: !alreadyHidden,
          previousLikeIndex: likeIndex >= 0 ? likeIndex : undefined,
          evictedId: !alreadyHidden && hiddenQuestions.length >= hiddenLimit ? hiddenQuestions[0] : undefined,
        });
        flushSeen(deckRunId, currentCard, dwellMs);
        onRecordInteraction({
          eventId,
          deckRunId,
          questionId: currentCard._id,
          action: "hide",
          inputMethod,
          position,
          dwellMs,
        });
        return true;
      }

      const eventId = createClientId();
      advance(action, { eventId, inputMethod });
      flushSeen(deckRunId, currentCard, dwellMs);
      onRecordInteraction({
        eventId,
        deckRunId,
        questionId: currentCard._id,
        action,
        inputMethod,
        position,
        dwellMs,
      });
      return true;
    },
    [
      currentCard,
      cursor,
      deckRunId,
      advance,
      likedQuestions,
      hiddenQuestions,
      likedLimit,
      hiddenLimit,
      storageLimitBehavior,
      onLikeQuestion,
      onHideQuestion,
      onRecordInteraction,
      flushSeen,
      dwell,
    ],
  );

  const handleUndo = useCallback(
    (inputMethod: QueueInputMethod) => {
      const entry = undo();
      if (!entry) return;

      if (entry.addedLike) {
        onUnlikeQuestion(entry.questionId, entry.evictedId);
      }
      if (entry.addedHide) {
        onUnhideQuestion(entry.questionId, entry.evictedId, entry.previousLikeIndex);
      }

      onRecordInteraction({
        eventId: createClientId(),
        deckRunId,
        questionId: entry.questionId,
        action: "undo",
        inputMethod,
        position: entry.index,
        reversesEventId: entry.eventId,
      });
    },
    [undo, deckRunId, onUnlikeQuestion, onUnhideQuestion, onRecordInteraction],
  );

  const handleShareLogged = useCallback(() => {
    if (!currentCard) return;
    onRecordInteraction({
      eventId: createClientId(),
      deckRunId,
      questionId: currentCard._id,
      action: "share",
      inputMethod: "button",
      position: cursor,
      dwellMs: dwell(),
    });
  }, [currentCard, deckRunId, cursor, onRecordInteraction, dwell]);

  const handleHideStyleInDeck = useCallback(
    (styleId: Id<"styles">) => {
      onHideStyle(styleId);
      removeUpcomingMatching(createHiddenTaxonomyMatcher([styleId], [], stylesMap, tonesMap));
    },
    [onHideStyle, removeUpcomingMatching, stylesMap, tonesMap],
  );

  const handleHideToneInDeck = useCallback(
    (toneId: Id<"tones">) => {
      onHideTone(toneId);
      removeUpcomingMatching(createHiddenTaxonomyMatcher([], [toneId], stylesMap, tonesMap));
    },
    [onHideTone, removeUpcomingMatching, stylesMap, tonesMap],
  );

  const handleRemixInDeck = useCallback(
    (originalQuestion: Doc<"questions">, newQuestion: Doc<"questions">) => {
      replaceQuestion(originalQuestion._id, newQuestion);
    },
    [replaceQuestion],
  );

  // Keyboard shortcuts for desktop accessibility & fast navigation.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // A focused control (a menu, a slider, a dialog) already handled this key.
      if (event.defaultPrevented) return;
      if (dragLocked || document.hidden || (currentCard && visibleSince.current === null)) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (isEditableElement(event.target) || isInsideDialog(event.target)) return;

      if (event.key === "ArrowRight") {
        if (!currentCard) return;
        event.preventDefault();
        commitAction("like", "keyboard");
      } else if (event.key === "ArrowLeft") {
        if (!currentCard) return;
        event.preventDefault();
        commitAction("pass", "keyboard");
      } else if (event.key === "ArrowDown" || event.key === " ") {
        if (!currentCard) return;
        if (event.key === " " && event.target instanceof HTMLElement && event.target.closest("button, a")) {
          return;
        }
        event.preventDefault();
        commitAction("next", "keyboard");
      } else if (event.key === "z" || event.key === "Z" || event.key === "Backspace") {
        if (!canUndo) return;
        event.preventDefault();
        handleUndo("keyboard");
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [dragLocked, currentCard, canUndo, commitAction, handleUndo]);

  const cardDisplayProps = (question: Doc<"questions">) => {
    const cardStyle = stylesMap.get(question.styleId || (question.style as string) || "");
    const cardTone = tonesMap.get(question.toneId || (question.tone as string) || "");
    const cardGradient =
      cardStyle?.color && cardTone?.color ? [cardStyle.color, cardTone.color] : ["#0E7490", "#6366F1"];
    return {
      cardStyle,
      cardTone,
      cardGradient,
      cardTopic: question.topicId ? topicsMap.get(question.topicId) : undefined,
    };
  };

  if (error && !currentCard) {
    return (
      <div
        role="alert"
        className="deck-card mx-auto flex w-full max-w-md flex-col items-center gap-4 px-6 py-10 text-center"
      >
        <p className="text-sm font-medium text-foreground">{error}</p>
        <Button variant="outline" className="min-h-11 rounded-full px-6" onClick={retry}>
          Try again
        </Button>
      </div>
    );
  }

  if (isWaitingForMore) {
    return (
      <div className="flex flex-col items-center gap-3 py-16" role="status">
        <div
          className="h-7 w-7 animate-spin rounded-full border-2 border-border border-t-primary"
          aria-hidden="true"
        />
        <span className="text-sm font-medium text-muted-foreground">
          Shuffling the {occasion.name} deck…
        </span>
      </div>
    );
  }

  // Multiple cards may be exiting at once. Each keeps its own direction
  // even if another action arrives before the animation completes.
  const exits = new Map<string, SwipeExitDirection>();
  for (const { questionId, action } of history) {
    exits.set(questionId, action === "like" ? "right" : action === "next" ? "up" : "left");
  }
  const stack = currentCard ? [currentCard, ...upcoming] : [];
  const progressCurrent = Math.min(cursor + 1, totalCount ?? items.length);
  const progressTotal = totalCount;
  const progressPercent =
    progressTotal && progressTotal > 0 ? Math.min(100, Math.round((progressCurrent / progressTotal) * 100)) : null;

  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-3">
      {items.length > 0 && (
        <div className="flex items-center justify-between gap-3 px-1">
          <span className="text-xs font-semibold text-muted-foreground" data-testid="deck-progress">
            {progressTotal ? `Card ${progressCurrent} of ${progressTotal}` : `Card ${progressCurrent}`}
          </span>
          {currentCard && (
            <span className="hidden text-[11px] font-medium text-muted-foreground/80 sm:inline">
              ← Pass · Space Next · → Like
            </span>
          )}
        </div>
      )}

      {progressPercent !== null && (
        <div className="h-1 w-full overflow-hidden rounded-full bg-muted/80" aria-hidden="true">
          <div
            className="h-full rounded-full transition-all duration-300"
            style={{ width: `${progressPercent}%`, backgroundColor: occasion.accentColor }}
          />
        </div>
      )}

      {/* One grid cell keeps exiting cards from pushing down their successors.
          Stable question keys let the exposed face move forward without remounting. */}
      <div ref={stackRef} className="isolate grid min-h-[420px] grid-cols-1 pt-1 pb-4 sm:min-h-[460px]">
        <AnimatePresence initial={false} custom={exits}>
          {stack.map((question, depth) => {
            const meta = cardDisplayProps(question);
            return (
              <SwipeCardShell
                key={question._id}
                questionId={question._id}
                depth={depth}
                dragLocked={dragLocked}
                onSwipeCommit={(action) => commitAction(action, "gesture")}
              >
                <ModernQuestionCard
                  variant="deck"
                  language={language}
                  isGenerating={false}
                  question={question}
                  isFavorite={likedQuestions.includes(question._id)}
                  isHidden={hiddenQuestions.includes(question._id)}
                  gradient={meta.cardGradient}
                  style={meta.cardStyle}
                  tone={meta.cardTone}
                  topic={meta.cardTopic}
                  onToggleFavorite={() => commitAction("like", "button")}
                  onToggleHidden={() => commitAction("hide", "button")}
                  onShare={handleShareLogged}
                  onHideStyle={handleHideStyleInDeck}
                  onHideTone={handleHideToneInDeck}
                  onRemixed={handleRemixInDeck}
                  onAnchorItem={onAnchorItem}
                  onDragLockChange={depth === 0 ? setDragLocked : undefined}
                />
              </SwipeCardShell>
            );
          })}
        </AnimatePresence>
        {isComplete && (
          <div className="[grid-area:1/1]">
            <DeckRecapCard
              occasion={occasion}
              otherOccasions={otherOccasions}
              seenCount={items.length}
              savedCount={savedIdsInRun.length}
              canUndo={canUndo}
              onUndo={() => handleUndo("button")}
              onReplay={() => {
                replayRef.current = true;
                replay();
              }}
              onSelectOccasion={onSelectOccasion}
            />
          </div>
        )}
      </div>

      {currentCard && (
        <DeckActionBar
          canUndo={canUndo}
          isCurrentLiked={likedQuestions.includes(currentCard._id)}
          onUndo={() => handleUndo("button")}
          onPass={() => commitAction("pass", "button")}
          onNext={() => commitAction("next", "button")}
          onLike={() => commitAction("like", "button")}
        />
      )}
    </div>
  );
}
