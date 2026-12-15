import { LanguagePicker } from "@/components/QuestionLanguage";
import { useQuestionLanguage } from "@/hooks/useQuestionLanguage";
import { useQuery, useConvex, useMutation, useAction } from "convex/react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../../convex/_generated/api";
import { useEffect, useState, useRef, useCallback, useMemo } from "react";
import { toast } from "sonner";
import { useReducedMotion } from "framer-motion";
import { Doc, Id } from "../../convex/_generated/dataModel";
import { useTheme } from "@/hooks/useTheme";
import { useStorageContext } from "@/hooks/useStorageContext";
import { Header } from "@/components/header";
import { Button } from "@/components/ui/button";
import { ArrowUp, SearchX, Sparkles, X } from "lucide-react";
import { ModernQuestionCard } from "@/components/modern-question-card";
import { HiddenCardNotice } from "@/components/hidden-card-notice/HiddenCardNotice";
import { collapseFeedCard } from "@/components/hidden-card-notice/collapseFeedCard";
import { ctaHolderId, keepCtasInPlace, type CtaAnchors } from "./feedCtaAnchors";
import { ActiveFilterChips, FeedFilterBar, type FeedFilterKey, type FeedFilterOption } from "@/components/filter-controls/FeedFilterBar";
import { OccasionPickerBar } from "@/components/filter-controls/OccasionPickerBar";
import { DeckViewToggle, SwipeDeck, type SwipeInteractionPayload } from "@/components/swipe-deck";
import { useDeckViewMode, type OccasionViewMode } from "@/hooks/useDeckViewMode";
import type { QuestionQueueSeed, QuestionQueueSource, QueueHistoryEntry } from "@/hooks/useQuestionQueue";
import { createClientId } from "@/lib/id";
import { createHiddenTaxonomyMatcher } from "@/lib/hiddenTaxonomy";
import { OccasionIcon } from "@/components/OccasionIcon";
import type { OccasionSummary } from "@/config/occasions";
import type { ItemDetails } from "@/components/item-detail-drawer/item-detail-drawer";
import { Icon, IconComponent } from "@/components/ui/icons/icon";
import { useAuth } from "@clerk/clerk-react";
import { SignInCTA } from "@/components/SignInCTA";
import { AiLimitNotice } from "@/components/AiLimitNotice";
import { PackOffer } from "@/components/PackOffer";
import { NewsletterCard } from "@/components/newsletter-card/NewsletterCard";
import { GenerationTrace } from "@/components/generation-trace";
import { RefineResultsCTA } from "@/components/RefineResultsCTA";
import { ERROR_MESSAGES, ERROR_CODES, MAX_FEED_GENERATION_COUNT } from "../../convex/constants";
import { AI_USAGE_CYCLE_MS } from "../../convex/lib/aiPlanLimits";
import { convexErrorData } from "../../convex/lib/errorData";
import { cn } from "@/lib/utils";
import { captureAnalytics } from "@/lib/analytics";

const compareByTextLength = (a: Doc<"questions">, b: Doc<"questions">) =>
  (a.text || a.customText || "").length - (b.text || b.customText || "").length;

const sortAnchoredBatch = (questions: Doc<"questions">[], anchoredCount: number) => [
  ...questions.slice(0, anchoredCount).sort(compareByTextLength),
  ...questions.slice(anchoredCount).sort(compareByTextLength),
];


/** What the limit notice says: the server's allowance, and the day the cycle resets when it is known. */
function aiLimitDescription(user: { aiLimit?: number; aiUsage?: { cycleStart?: number } } | null | undefined) {
  const used = user?.aiLimit !== undefined
    ? `You've used all ${user.aiLimit} AI generations for this cycle.`
    : "You've used all your AI generations for this cycle.";
  const cycleStart = user?.aiUsage?.cycleStart;
  if (cycleStart === undefined) return used;
  const resetsOn = new Date(cycleStart + AI_USAGE_CYCLE_MS).toLocaleDateString(undefined, { month: "long", day: "numeric" });
  return `${used} More become available on ${resetsOn}.`;
}

// What started a load: the page opening, the scroll reaching the end, the Load More button,
// or the reader getting within PREFETCH_WHEN_REMAINING cards of the end.
type FeedLoadTrigger = "initial" | "scroll" | "button" | "prefetch";

// A load starts when this many cards or fewer are left below the one being read, so a
// generated batch (about 12 s) is usually there before the reader reaches the end.
const PREFETCH_WHEN_REMAINING = 5;
/** How long a hidden card's Undo notice stays in Scroll. */
const HIDE_UNDO_SECONDS = 6;

/** The page's id for one generation request, so it can follow that request's progress. */
/** Free use left plus bought credits, or null before the person's usage has loaded. */
function requestsLeftOf(user: { aiLimit?: number; aiUsage?: { count?: number }; aiCredits?: number } | null | undefined) {
  if (typeof user?.aiLimit !== "number" || typeof user?.aiUsage?.count !== "number") return null;
  return Math.max(0, user.aiLimit - user.aiUsage.count) + Math.max(0, user.aiCredits ?? 0);
}

function newProgressKey(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  // randomUUID needs a secure context, which a phone testing over the local network isn't.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

// The spinner and the Load More button sit in about the last 300 px of the page.
const isAtFeedEnd = () =>
  window.innerHeight + document.documentElement.scrollTop >= document.documentElement.offsetHeight - 300;

export default function InfiniteScrollPage() {
  const { effectiveTheme } = useTheme();
  const reduceMotion = useReducedMotion();
  const convex = useConvex();
  const user = useAuth();
  const generateAIQuestions = useAction(api.core.ai.generateAIQuestionForFeed);
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const anchoredStyleParam = searchParams.get("style");
  const anchoredToneParam = searchParams.get("tone");
  const anchoredTopicParam = searchParams.get("topic");
  const occasionParam = searchParams.get("occasion");
  // Occasion decks are hand-picked lists of questions, curated in the admin portal.
  const publishedOccasions = useQuery(api.core.occasions.listOccasions, {});
  const occasionReady = !occasionParam || publishedOccasions !== undefined;
  const hasExplicitFilter = !!(anchoredStyleParam || anchoredToneParam || anchoredTopicParam);
  const matchedOccasion = occasionParam ? publishedOccasions?.find((occasion) => occasion.slug === occasionParam) : undefined;
  // A style, tone or topic filter is a different feed: the URL clean-up below drops the occasion.
  const activeOccasion = hasExplicitFilter ? undefined : matchedOccasion;
  const activeOccasionSlug = activeOccasion?.slug ?? null;
  const picker = useQuestionLanguage("deck", activeOccasionSlug ?? undefined);
  const effectiveStyleParam = anchoredStyleParam || null;
  const effectiveToneParam = anchoredToneParam || null;
  const effectiveTopicParam = anchoredTopicParam || null;


  const {
    likedQuestions,
    savedListsLoading,
    setLikedQuestions,
    setHiddenQuestions,
    addLikedQuestion,
    removeLikedQuestion,
    removeHiddenQuestion,
    hiddenQuestions,
    addHiddenQuestion,
    hiddenStyles,
    hiddenTones,
    addHiddenStyle,
    addHiddenTone,
    removeHiddenStyle,
    removeHiddenTone,
    addQuestionToHistory,
    sessionId: localSessionId,
    hasConsented,
    likedLimit,
    hiddenLimit,
    storageLimitBehavior,
  } = useStorageContext();

  const { mode: occasionViewMode, setMode: setOccasionViewMode } = useDeckViewMode();

  const [questions, setQuestions] = useState<Doc<"questions">[]>([]);
  const [seenIds, setSeenIds] = useState<Set<Id<"questions">>>(new Set());
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(true);
  const [showTopButton, setShowTopButton] = useState(false);
  const [showAuthCTA, setShowAuthCTA] = useState(false);
  const [showAiLimitNotice, setShowAiLimitNotice] = useState(false);
  // Why new questions stopped coming (daily budget spent, too many requests), kept on the
  // page after the toast is gone so the end of the feed explains itself.
  const [pausedNotice, setPausedNotice] = useState<string | null>(null);
  // Whether that pause is the daily budget's (not a rate limit): when the free budget is paused,
  // a person with credits goes on spending them, so a pack helps someone who has none.
  const [pausedByBudget, setPausedByBudget] = useState(false);
  // The generation request the page is waiting on, whose live steps replace the spinner.
  const [progressKey, setProgressKey] = useState<string | null>(null);
  const generationProgress = useQuery(
    api.core.generationProgress.getGenerationProgress,
    progressKey ? { requestKey: progressKey } : "skip",
  );
  const [takeoverDismissed, setTakeoverDismissed] = useState(false);
  const [activeQuestion, setActiveQuestion] = useState<Doc<"questions"> | null>(null);
  // Questions hidden a moment ago: each shows an Undo notice in place of its card until its
  // countdown ends, then leaves the feed. The value records whether the hide also unliked it.
  const [pendingHides, setPendingHides] = useState<Record<string, {
    wasLiked: boolean;
    eventId: string;
    position: number;
    // Kept so the card and its Undo can come back after a Deck round trip.
    question?: Doc<"questions">;
    afterId: Id<"questions"> | null;
  }>>({});
  // When each pending hide's Undo window ends. Kept at page scope, so switching to Deck and
  // back does not restart or cancel it; the notice reports the time left when it unmounts.
  const pendingHideExpiryRef = useRef(new Map<string, number>());
  const [ctaAnchors, setCtaAnchors] = useState<CtaAnchors>({});
  const collapsingCards = useRef(new Set<() => void>());
  const currentUser = useQuery(api.core.users.getCurrentUser, {});
  // Fetch all styles and tones for card rendering
  const allStyles = useQuery(api.core.styles.getStyles, {});
  const allTones = useQuery(api.core.tones.getTones, {});
  const allTopics = useQuery(api.core.topics.getTopics, {});
  const activeTakeoverTopics = useQuery(api.core.topics.getActiveTakeoverTopics);
  const interactionStats = useQuery(api.core.users.getUserInteractionStats, {});
  const dismissRefineCTA = useMutation(api.core.users.dismissRefineCTA);
  const recordAnalytics = useMutation(api.core.questions.recordAnalytics);
  const recordQuestionInteraction = useMutation(api.core.interactions.recordQuestionInteraction);

  const stylesMap = useMemo(() => {
    const map = new Map<string, Doc<"styles">>();
    if (!allStyles) return map;
    allStyles.forEach(s => {
      map.set(s.id, s);
      map.set(s.slug, s);
      map.set(s._id, s);
    });
    return map;
  }, [allStyles]);

  const tonesMap = useMemo(() => {
    const map = new Map<string, Doc<"tones">>();
    if (!allTones) return map;
    allTones.forEach(t => {
      map.set(t.id, t);
      map.set(t.slug, t);
      map.set(t._id, t);
    });
    return map;
  }, [allTones]);

  const topicsMap = useMemo(() => {
    const map = new Map<string, any>();
    if (!allTopics) return map;
    allTopics.forEach(t => {
      map.set(t.id, t);
      map.set(t.slug, t);
      map.set(t._id, t);
    });
    return map;
  }, [allTopics]);

  const anchoredStyle = anchoredStyleParam ? stylesMap.get(anchoredStyleParam) : undefined;
  const anchoredTone = anchoredToneParam ? tonesMap.get(anchoredToneParam) : undefined;
  const anchoredTopic = anchoredTopicParam ? topicsMap.get(anchoredTopicParam) : undefined;
  const anchoredStyleId = anchoredStyle?._id ?? null;
  const anchoredToneId = anchoredTone?._id ?? null;
  const anchoredTopicId = anchoredTopic?._id ?? null;
  const anchorParamsReady =
    (!effectiveStyleParam || allStyles !== undefined) &&
    (!effectiveToneParam || allTones !== undefined) &&
    (!effectiveTopicParam || allTopics !== undefined);

  // Keep old ID-based links working, then replace them with canonical slugs.
  useEffect(() => {
    if (!anchorParamsReady) return;

    const newParams = new URLSearchParams(searchParams);
    let changed = false;
    const normalizeParam = (key: "style" | "tone" | "topic", value: string | null, item: { slug?: string; id?: string } | undefined) => {
      if (!value) return;
      const slug = item?.slug ?? item?.id;
      if (!slug) {
        newParams.delete(key);
        changed = true;
      } else if (value !== slug) {
        newParams.set(key, slug);
        changed = true;
      }
    };

    normalizeParam("style", anchoredStyleParam, anchoredStyleParam ? stylesMap.get(anchoredStyleParam) : undefined);
    normalizeParam("tone", anchoredToneParam, anchoredToneParam ? tonesMap.get(anchoredToneParam) : undefined);
    normalizeParam("topic", anchoredTopicParam, anchoredTopicParam ? topicsMap.get(anchoredTopicParam) : undefined);
    // An occasion that isn't published (any more), or one a filter overrides, is dropped.
    if (occasionParam && occasionReady && !activeOccasion) {
      newParams.delete("occasion");
      changed = true;
    }
    if (changed) setSearchParams(newParams, { replace: true });
  }, [anchorParamsReady, anchoredStyleParam, anchoredToneParam, anchoredTopicParam, occasionParam, occasionReady, activeOccasion, stylesMap, tonesMap, topicsMap, searchParams, setSearchParams]);

  // Request ID to handle race conditions
  const requestIdRef = useRef(0);

  const questionsRef = useRef(questions);
  questionsRef.current = questions;

  const colorObserverRef = useRef<IntersectionObserver | null>(null);
  const visibleColorCards = useRef(new Set<string>());
  const questionsById = useMemo(() => new Map(questions.map(question => [String(question._id), question])), [questions]);
  const questionsByIdRef = useRef(questionsById);
  questionsByIdRef.current = questionsById;
  const observerRef = useRef<IntersectionObserver | null>(null);
  const cardRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const isLoadingRef = useRef(false);
  // When the reader last reached the end of the feed during the load in flight, or null while
  // they have cards left to read. Each stretch at the end is added to the load's stall time.
  const atFeedEndSinceRef = useRef<number | null>(null);
  // Set when a load asked ahead of the reader was refused the person's last AI request, so the
  // feed stops asking ahead until they reach its end or press Load More.
  const heldLastRequestRef = useRef(false);
  // The feed's length when the last prefetch started, so a prefetch that adds nothing isn't
  // sent again until the feed grows.
  const prefetchedAtLengthRef = useRef(0);
  const hasMoreRef = useRef(true);
  hasMoreRef.current = hasMore;

  const setQuestionRef = useCallback((element: HTMLDivElement | null, questionId: string) => {
    if (element) {
      cardRefs.current.set(questionId, element);
      observerRef.current?.observe(element);
      colorObserverRef.current?.observe(element);
    } else {
      const el = cardRefs.current.get(questionId);
      if (el) {
        observerRef.current?.unobserve(el);
        colorObserverRef.current?.unobserve(el);
        visibleColorCards.current.delete(questionId);
        cardRefs.current.delete(questionId);
      }
    }
  }, []);

  useEffect(() => {
    const collapsing = collapsingCards.current;
    return () => {
      collapsing.forEach((stop) => stop());
      collapsing.clear();
    };
  }, []);

  // Track the card at the center of the viewport for view analytics.
  useEffect(() => {
    const options = {
      root: null,
      rootMargin: '-50% 0px -50% 0px',
      threshold: 0
    };

    const handleIntersect: IntersectionObserverCallback = (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          const questionId = entry.target.getAttribute('data-question-id');
          if (questionId) {
            const question = questionsRef.current.find(q => q._id === questionId);
            if (question) {
              setActiveQuestion(question);
            }
          }
        }
      });
    };

    observerRef.current = new IntersectionObserver(handleIntersect, options);

    // Observe existing elements
    cardRefs.current.forEach((element) => {
      observerRef.current?.observe(element);
      colorObserverRef.current?.observe(element);
    });

    return () => {
      observerRef.current?.disconnect();
    };
  }, []);

  // Track view duration
  // Set once AI generation is paused (daily budget) or rate-limited, so later pages
  // stop asking for AI questions for the rest of the session.
  const aiPausedRef = useRef(false);
  const activeQuestionRef = useRef<Doc<"questions"> | null>(null);
  const startTimeRef = useRef<number>(Date.now());
  // Reports a finished Scroll visit. A ref, so new callbacks never end a visit early.
  const reportScrollVisitRef = useRef<(question: Doc<"questions">, duration: number) => void>(() => {});
  reportScrollVisitRef.current = (question, duration) => {
    void Promise.resolve(recordAnalytics({
      questionId: question._id,
      event: "seen",
      viewDuration: duration,
      sessionId: localSessionId || undefined,
    })).catch((error) => console.error("Error recording seen:", error));
    if (duration > 1000) {
      addQuestionToHistory({ question, viewedAt: Date.now() });
    }
  };


  // Check if all styles or tones are blocked
  const allStylesBlocked = useMemo(() => {
    if (!allStyles || allStyles.length === 0 || !hiddenStyles) return false;
    return allStyles.every(s => hiddenStyles.includes(s._id));
  }, [allStyles, hiddenStyles]);

  const allTonesBlocked = useMemo(() => {
    if (!allTones || allTones.length === 0 || !hiddenTones) return false;
    return allTones.every(t => hiddenTones.includes(t._id));
  }, [allTones, hiddenTones]);

  const isDarkTheme = effectiveTheme === "dark";
  const isOccasionDeckMode = Boolean(
    activeOccasion && occasionViewMode === "deck" && !allStylesBlocked && !allTonesBlocked,
  );

  // Track the Scroll visit to the centered card. The card and start time are captured when
  // the visit begins, and the visit ends when another card is centered, Deck takes over or
  // the page is left. Deck visits are reported by the deck itself (handleDeckSeen).
  useEffect(() => {
    if (isOccasionDeckMode) return;
    activeQuestionRef.current = activeQuestion;
    const startedAt = Date.now();
    startTimeRef.current = startedAt;
    if (!activeQuestion) return;
    transferTargetIdRef.current = null;
    return () => reportScrollVisitRef.current(activeQuestion, Date.now() - startedAt);
  }, [isOccasionDeckMode, activeQuestion]);
  const deckInstanceId = `${activeOccasionSlug}:${user.userId ?? "guest"}`;
  const [deckSeed, setDeckSeed] = useState<QuestionQueueSeed | null>(null);
  const [deckActiveQuestion, setDeckActiveQuestion] = useState<Doc<"questions"> | null>(null);
  const occasionRemainingRef = useRef<number | null>(null);
  const deckSnapshotRef = useRef<{
    slug: string | null;
    items: Doc<"questions">[];
    cursor: number;
    hasMore: boolean;
    remaining: number | null;
    deckRunId: string;
    history: QueueHistoryEntry[];
  } | null>(null);
  const pendingScrollTargetIdRef = useRef<Id<"questions"> | null>(null);
  // The card a Deck -> Scroll switch aims at, until the center observer confirms a card.
  const transferTargetIdRef = useRef<Id<"questions"> | null>(null);
  // Set by a like, hide or Undo in Scroll. The deck's earlier undo history no longer applies.
  const scrollDecisionSinceDeckRef = useRef(false);
  const scrollDeckRunIdRef = useRef<string>(createClientId());
  const scrollReplayRef = useRef(false);
  const scrollImpressionsRef = useRef<Set<string>>(new Set());

  const logQuestionInteraction = useCallback(
    (payload: {
      eventId?: string;
      deckRunId: string;
      questionId: Id<"questions">;
      surface: "occasion" | "feed";
      occasionSlug?: string;
      uiMode: OccasionViewMode;
      inputMethod: "gesture" | "button" | "keyboard" | "system";
      action: "impression" | "like" | "unlike" | "pass" | "next" | "hide" | "share" | "undo";
      position: number;
      dwellMs?: number;
      reversesEventId?: string;
      deckSize?: number;
      isReplay?: boolean;
    }) => {
      // Signed-in events are attributed to the account; anonymous events wait for analytics consent.
      if (!user.isSignedIn && (!hasConsented || !localSessionId)) return;
      if (payload.surface === "occasion" && hasConsented) {
        captureAnalytics("occasion_card", {
          occasion: payload.occasionSlug,
          language: picker.language,
          view: payload.uiMode,
          action: payload.action,
          position: payload.position,
        });
      }
      void Promise.resolve(
        recordQuestionInteraction({
          eventId: payload.eventId ?? createClientId(),
          sessionId: user.isSignedIn ? undefined : localSessionId,
          deckRunId: payload.deckRunId,
          questionId: payload.questionId,
          surface: payload.surface,
          occasionSlug: payload.occasionSlug,
          uiMode: payload.uiMode,
          inputMethod: payload.inputMethod,
          action: payload.action,
          position: payload.position,
          dwellMs: payload.dwellMs,
          reversesEventId: payload.reversesEventId,
          deckSize: payload.deckSize,
          isReplay: payload.isReplay,
        }),
      ).catch((error) => console.error("Error recording question interaction:", error));
    },
    [user.isSignedIn, hasConsented, localSessionId, recordQuestionInteraction, picker.language],
  );
  // Mirrors the check in logQuestionInteraction, so a card is marked as logged only once it is.
  const canLogInteractions = Boolean(user.isSignedIn || (hasConsented && localSessionId));
  const [isTabVisible, setIsTabVisible] = useState(() => typeof document === "undefined" || !document.hidden);
  useEffect(() => {
    const update = () => setIsTabVisible(!document.hidden);
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);



  // Function to load more questions
  const loadMoreQuestions = useCallback(async (trigger: FeedLoadTrigger = "scroll") => {
    // Check if we are already loading or missing params
    const isStorageLoaded = hiddenStyles !== undefined && hiddenTones !== undefined &&
      (!user.isSignedIn || (hiddenStyles !== null && hiddenTones !== null));

    if (!user.isLoaded || !anchorParamsReady || !occasionReady || isLoadingRef.current || !hasMore || allStylesBlocked || allTonesBlocked || !isStorageLoaded) return;

    // A load asked ahead of the reader (a prefetch, or the scroll handler firing before the
    // end of the feed) never spends a person's last AI request: that one waits until they
    // reach the end, or press Load More.
    const ahead = trigger === "prefetch" || (trigger === "scroll" && !isAtFeedEnd());
    if (ahead && heldLastRequestRef.current) return;
    if (!ahead) heldLastRequestRef.current = false;

    // Capture current request ID
    requestIdRef.current++;
    const currentRequestId = requestIdRef.current;
    isLoadingRef.current = true;
    setIsLoading(true);
    setLoadError(null);

    const isFirstPull = questionsRef.current.length === 0;
    const hasAnchors = !!(anchoredStyleId || anchoredToneId || anchoredTopicId);
    // The occasion this load was started for; the URL may change before it finishes.
    const loadOccasion = activeOccasionSlug;
    const loadStartedAt = performance.now();
    atFeedEndSinceRef.current = isAtFeedEnd() ? loadStartedAt : null;
    // Time the reader spent at the end of the feed with nothing new to read. A stretch ends
    // when cards are added below them, and another begins if they reach the new end.
    let stalledMs = 0;
    const endStall = () => {
      const since = atFeedEndSinceRef.current;
      if (since === null || currentRequestId !== requestIdRef.current) return;
      stalledMs += performance.now() - since;
      atFeedEndSinceRef.current = null;
    };
    const addsCards = (batch: { _id: Id<"questions"> }[]) => {
      const shown = new Set(questionsRef.current.map((question) => question._id));
      return batch.some((question) => !shown.has(question._id));
    };
    const timing: {
      libraryMs?: number;
      libraryCount?: number;
      generationRequested: number;
      generationMs?: number;
      generatedCount: number;
      failed: boolean;
    } = { generationRequested: 0, generatedCount: 0, failed: false };
    // The server refuses to spend the last request on a load asked ahead (AI_LAST_REQUEST_HELD),
    // judged on the count when the request is recorded. This check on the page's own copy of
    // the count only saves the round trip.
    // Free use left and bought credits both count: the last request is the last of the two.
    const requestsLeft = requestsLeftOf(currentUser);
    const holdsLastRequest = ahead && requestsLeft !== null && requestsLeft <= 1;
    const isLastRequestHeld = (err: unknown) => convexErrorData(err)?.code === ERROR_CODES.AI_LAST_REQUEST_HELD;
    const followProgress = () => {
      const key = newProgressKey();
      setProgressKey(key);
      return key;
    };
    const appendQuestions = (batch: Doc<"questions">[]) => {
      if (batch.length === 0) return;
      if (addsCards(batch)) endStall();
      setQuestions((previous) => {
        const previousIds = new Set(previous.map((question) => question._id));
        const uniqueNew = batch.filter((question) => !previousIds.has(question._id));
        return uniqueNew.length === 0 ? previous : [...previous, ...uniqueNew];
      });
      setSeenIds((previous) => {
        const next = new Set(previous);
        batch.forEach((question) => next.add(question._id));
        return next;
      });
    };

    try {
      const BATCH_SIZE = isFirstPull ? 10 : 5;

      // An occasion deck is only its hand-picked questions: no AI top-ups, and it ends.
      if (loadOccasion) {
        const deck = await convex.query(api.core.occasions.getOccasionDeck, {
          slug: loadOccasion,
          count: BATCH_SIZE,
          seen: Array.from(seenIds),
          hidden: hiddenQuestions,
          hiddenStyles: hiddenStyles ?? [],
          hiddenTones: hiddenTones ?? [],
          randomSeed: Math.random(),
        });
        if (currentRequestId !== requestIdRef.current) return;
        const batch = (deck?.questions ?? []) as Doc<"questions">[];
        timing.libraryMs = performance.now() - loadStartedAt;
        timing.libraryCount = batch.length;
        occasionRemainingRef.current = deck ? deck.remaining : 0;
        // Skip length-sorting on occasion decks so scroll and deck modes stay unbiased.
        appendQuestions(batch);
        if (!deck || deck.remaining === 0) setHasMore(false);
        return;
      }

      if (hasAnchors) {
        const feedBatch = await convex.action(api.core.questions.getNextRandomQuestions, {
          count: BATCH_SIZE,
          seen: Array.from(seenIds),
          hidden: hiddenQuestions,
          hiddenStyles: hiddenStyles ?? [],
          hiddenTones: hiddenTones ?? [],
          randomSeed: Math.random(),
          anchoredStyleId: anchoredStyleId ?? undefined,
          anchoredToneId: anchoredToneId ?? undefined,
          anchoredTopicId: anchoredTopicId ?? undefined,
        });

        if (currentRequestId !== requestIdRef.current) return;

        const dbQuestions = Array.isArray(feedBatch) ? feedBatch : feedBatch.questions;
        timing.libraryMs = performance.now() - loadStartedAt;
        timing.libraryCount = dbQuestions.length;
        const anchoredMatchCount = Array.isArray(feedBatch) ? 0 : feedBatch.anchoredMatchCount;
        const targetAnchoredCount = Array.isArray(feedBatch) ? Math.min(BATCH_SIZE, BATCH_SIZE >= 10 ? 6 : Math.ceil(BATCH_SIZE * 0.6)) : feedBatch.targetAnchoredCount;
        const anchoredQuestions = dbQuestions.slice(0, anchoredMatchCount);
        const generalQuestions = dbQuestions.slice(anchoredMatchCount);
        const anchorShortfall = Math.max(0, targetAnchoredCount - anchoredQuestions.length);
        const totalShortfall = Math.max(0, BATCH_SIZE - dbQuestions.length);
        const generationCount = Math.min(MAX_FEED_GENERATION_COUNT, Math.max(anchorShortfall, totalShortfall));
        let generatedQuestions: Doc<"questions">[] = [];
        const canGenerate = generationCount > 0 && user.isSignedIn && !currentUser?.isAiLimitReached && !aiPausedRef.current;
        // The library's questions go on screen at once and the generated ones follow when
        // they arrive, on the first page too: reading starts straight away instead of after
        // the wait for new questions. Each part of the first page is sorted shortest first.
        const shownEarly = dbQuestions.length > 0 && canGenerate;
        if (shownEarly) {
          appendQuestions(isFirstPull
            ? sortAnchoredBatch(dbQuestions as Doc<"questions">[], anchoredMatchCount)
            : dbQuestions as Doc<"questions">[]);
        }

        if (canGenerate && holdsLastRequest) {
          heldLastRequestRef.current = true;
          if (!shownEarly) appendQuestions(dbQuestions as Doc<"questions">[]);
          return;
        }

        if (canGenerate) {
          const generationStartedAt = performance.now();
          timing.generationRequested = generationCount;
          try {
            const generated = await generateAIQuestions({
              count: generationCount,
              anchoredStyleId: anchoredStyleId ?? undefined,
              anchoredToneId: anchoredToneId ?? undefined,
              anchoredTopicId: anchoredTopicId ?? undefined,
              ...(ahead ? { ahead: true } : {}),
              progressKey: followProgress(),
            });
            timing.generationMs = performance.now() - generationStartedAt;
            if (currentRequestId !== requestIdRef.current) return;
            generatedQuestions = (generated || []).filter((question): question is Doc<"questions"> => question !== null);
            timing.generatedCount = generatedQuestions.length;
          } catch (err) {
            timing.generationMs = performance.now() - generationStartedAt;
            if (currentRequestId !== requestIdRef.current) return;
            if (isLastRequestHeld(err)) {
              heldLastRequestRef.current = true;
              if (!shownEarly) appendQuestions(dbQuestions as Doc<"questions">[]);
              return;
            }
            timing.failed = true;
            console.error("Anchored AI generation failed:", err);

            const errorMessage = typeof err === "string" ? err : err instanceof Error ? err.message : JSON.stringify(err);
            const errorCode = convexErrorData(err)?.code ?? null;
            const errorDataMessage = convexErrorData(err)?.message ?? null;
            const isLimitError =
              errorCode === ERROR_CODES.AI_LIMIT_REACHED ||
              errorMessage === ERROR_MESSAGES.AI_LIMIT_REACHED ||
              errorDataMessage === ERROR_MESSAGES.AI_LIMIT_REACHED ||
              errorMessage.includes("AI generation limit reached");

            if (totalShortfall > 0 && isLimitError) {
              setShowAiLimitNotice(true);
              setHasMore(false);
            } else if (errorCode === ERROR_CODES.AI_BUDGET_PAUSED || errorCode === ERROR_CODES.AI_RATE_LIMITED || errorCode === ERROR_CODES.AI_PROMPT_TOO_LARGE) {
              // The daily AI budget is spent or this user is rate-limited: show what's left
              // and stop asking for more, including anchor top-ups on later pages.
              aiPausedRef.current = true;
              if (totalShortfall > 0) setHasMore(false);
              setPausedNotice(typeof errorDataMessage === "string" ? errorDataMessage : ERROR_MESSAGES.AI_BUDGET_PAUSED);
              setPausedByBudget(errorCode === ERROR_CODES.AI_BUDGET_PAUSED);
              toast.info(typeof errorDataMessage === "string" ? errorDataMessage : ERROR_MESSAGES.AI_BUDGET_PAUSED);
            } else if (dbQuestions.length === 0) {
              if (isFirstPull) setLoadError("Couldn't load questions.");
              else toast.error("Couldn't load more questions. Scroll to retry.");
            }
          }
        } else if (totalShortfall > 0) {
          if (!user.isSignedIn) setShowAuthCTA(true);
          if (currentUser?.isAiLimitReached) setShowAiLimitNotice(true);
          setHasMore(false);
        }

        const existingIds = new Set(dbQuestions.map((question) => question._id));
        const uniqueGenerated = generatedQuestions.filter((question) => !existingIds.has(question._id));
        if (shownEarly) {
          appendQuestions(isFirstPull ? [...uniqueGenerated].sort(compareByTextLength) : uniqueGenerated);
          return;
        }
        const generatedAnchoredCount = Math.max(0, targetAnchoredCount - anchoredQuestions.length);
        const finalAnchored = [...anchoredQuestions, ...uniqueGenerated.slice(0, generatedAnchoredCount)];
        const generatedFallback = uniqueGenerated.slice(generatedAnchoredCount);
        const finalBatch = [...finalAnchored, ...generalQuestions, ...generatedFallback].slice(0, BATCH_SIZE);
        const orderedBatch = isFirstPull ? sortAnchoredBatch(finalBatch, finalAnchored.length) : finalBatch;

        if (orderedBatch.length === 0) {
          if (isFirstPull) setHasMore(false);
          else setSeenIds(new Set());
          return;
        }

        if (isFirstPull) {
          setQuestions(orderedBatch);
          setSeenIds(new Set(orderedBatch.map((question) => question._id)));
        } else {
          appendQuestions(orderedBatch);
        }
        return;
      }


      // 1. Try to get from DB
      const feedArgs = {
        count: BATCH_SIZE,
        seen: Array.from(seenIds), // Pass currently seen IDs to avoid duplicates
        hidden: hiddenQuestions,
        hiddenStyles: hiddenStyles ?? [],
        hiddenTones: hiddenTones ?? [],
        randomSeed: Math.random(),
        anchoredStyleId: anchoredStyleId ?? undefined,
        anchoredToneId: anchoredToneId ?? undefined,
        anchoredTopicId: anchoredTopicId ?? undefined,
      };
      const sessionId = !user.isSignedIn && hasConsented ? localSessionId : undefined;
      const loadFeed = (args: typeof feedArgs & { sessionId?: string }) =>
        convex.action(api.core.questions.getNextRandomQuestions, args);
      const feedBatch = await loadFeed({ ...feedArgs, sessionId }).catch((error: unknown) => {
        // The frontend can deploy before the protected Convex rollout. Retry only
        // when the old validator rejects the new field, before the action ran.
        if (sessionId && error instanceof Error && /extra field .?sessionId\b/i.test(error.message)) {
          return loadFeed(feedArgs);
        }
        throw error;
      });
      const dbQuestions = Array.isArray(feedBatch) ? feedBatch : feedBatch.questions;

      // Check for staleness after await
      if (currentRequestId !== requestIdRef.current) return;
      timing.libraryMs = performance.now() - loadStartedAt;
      timing.libraryCount = dbQuestions.length;

      const combinedQuestions = [...dbQuestions];

      // Keep the server's ranked order, including its exploration slots.
      const personalized = !Array.isArray(feedBatch) && feedBatch.personalized;
      if (isFirstPull && !personalized) combinedQuestions.sort(compareByTextLength);
      if (combinedQuestions.length > 0) {
        if (addsCards(combinedQuestions)) endStall();
        setQuestions(prev => {
          const existingIds = new Set(prev.map(q => q._id));
          const uniqueNew = combinedQuestions.filter(q => !existingIds.has(q._id));
          if (uniqueNew.length === 0) return prev;
          return [...prev, ...uniqueNew];
        });
        setSeenIds(prev => {
          const next = new Set(prev);
          combinedQuestions.forEach(q => { next.add(q._id); });
          return next;
        });
      }

      // 2. If not enough, generate more
      if (combinedQuestions.length < BATCH_SIZE) {
        if (!user.isSignedIn) {
          setShowAuthCTA(true);
          setHasMore(false);
          return;
        }

        // AI was paused or rate-limited earlier this session: what the database had is already on screen.
        if (aiPausedRef.current) {
          setHasMore(false);
          return;
        }

        // Proactively check for AI limit if we need more
        if (currentUser?.isAiLimitReached) {
          setShowAiLimitNotice(true);
          setHasMore(false);
          return;
        }

        // The library's questions, if any, are already on screen (a prefetch is never the
        // first page).
        if (holdsLastRequest) {
          heldLastRequestRef.current = true;
          return;
        }

        const generationStartedAt = performance.now();
        // A request costs about the same whether it asks for one question or five, and is
        // counted once against the person's limit, so it always asks for a full batch.
        timing.generationRequested = MAX_FEED_GENERATION_COUNT;
        try {
          const generated = await generateAIQuestions({
            count: MAX_FEED_GENERATION_COUNT,
            anchoredStyleId: anchoredStyleId ?? undefined,
            anchoredToneId: anchoredToneId ?? undefined,
            anchoredTopicId: anchoredTopicId ?? undefined,
            ...(ahead ? { ahead: true } : {}),
            progressKey: followProgress(),
          });
          timing.generationMs = performance.now() - generationStartedAt;

          // Check for staleness after generation await
          if (currentRequestId !== requestIdRef.current) return;

          const validGenerated = (generated || []).filter((q): q is Doc<"questions"> => q !== null);
          timing.generatedCount = validGenerated.length;
          const uniqueGenerated = validGenerated.filter(q => !combinedQuestions.some(cq => cq._id === q._id));

          // New questions go below the cards already on screen and never reorder them. On the
          // first page they are sorted shortest first among themselves.
          if (isFirstPull) uniqueGenerated.sort(compareByTextLength);
          if (isFirstPull && uniqueGenerated.length === 0 && dbQuestions.length === 0) {
            setHasMore(false);
          } else if (uniqueGenerated.length > 0) {
            if (addsCards(uniqueGenerated)) endStall();
            setQuestions(prev => {
              const existingIds = new Set(prev.map(q => q._id));
              const uniqueNew = uniqueGenerated.filter(q => !existingIds.has(q._id));
              if (uniqueNew.length === 0) return prev;
              return [...prev, ...uniqueNew];
            });
            setSeenIds(prev => {
              const next = new Set(prev);
              uniqueGenerated.forEach(q => next.add(q._id));
              return next;
            });
          } else if (dbQuestions.length === 0) {
            // DB returned nothing — likely the seen set covers the whole pool.
            // Reset seen IDs so the next scroll can re-sample, instead of
            // permanently killing hasMore.
            setSeenIds(new Set());
          }
        } catch (err) {
          timing.generationMs = performance.now() - generationStartedAt;
          if (currentRequestId !== requestIdRef.current) return;
          // A load asked ahead is never the first page, so the library's questions, if any,
          // are already on screen.
          if (isLastRequestHeld(err)) {
            heldLastRequestRef.current = true;
            return;
          }
          timing.failed = true;
          console.error("AI Generation failed:", err);

          const errorMessage = typeof err === 'string' ? err : (err instanceof Error ? err.message : JSON.stringify(err));
          const errorCode = convexErrorData(err)?.code ?? null;
          const errorDataMessage = convexErrorData(err)?.message ?? null;

          // Use structured error code if available, otherwise fall back to exact constant match or conservative substring check
          const isLimitError = errorCode === ERROR_CODES.AI_LIMIT_REACHED ||
            errorMessage === ERROR_MESSAGES.AI_LIMIT_REACHED ||
            errorDataMessage === ERROR_MESSAGES.AI_LIMIT_REACHED ||
            errorMessage.includes("AI generation limit reached");

          if (errorMessage.includes("logged in")) {
            setShowAuthCTA(true);
            setHasMore(false);
          } else if (isLimitError) {
            setShowAiLimitNotice(true);
            setHasMore(false);
          } else if (errorCode === ERROR_CODES.AI_BUDGET_PAUSED || errorCode === ERROR_CODES.AI_RATE_LIMITED || errorCode === ERROR_CODES.AI_PROMPT_TOO_LARGE) {
            // The daily AI budget is spent or this user is rate-limited: stop asking for
            // more. The block below still shows what the database had on the first pull.
            aiPausedRef.current = true;
            setHasMore(false);
            setPausedNotice(typeof errorDataMessage === "string" ? errorDataMessage : ERROR_MESSAGES.AI_BUDGET_PAUSED);
            setPausedByBudget(errorCode === ERROR_CODES.AI_BUDGET_PAUSED);
            toast.info(typeof errorDataMessage === "string" ? errorDataMessage : ERROR_MESSAGES.AI_BUDGET_PAUSED);
          } else if (dbQuestions.length === 0) {
            // Generic AI failure and no DB questions — reset seen IDs so
            // the next scroll attempt can re-sample the pool instead of
            // permanently stopping.
            setSeenIds(new Set());
            if (isFirstPull) setLoadError("Couldn't load questions.");
            else toast.error("Couldn't load more questions. Scroll to retry.");
          }

          // The library's questions, if any, are already on screen; with none, the first
          // page has nothing to show.
          if (isFirstPull && combinedQuestions.length === 0) {
            setHasMore(false);
          }
        }
      }
    } catch (error) {
      timing.failed = true;
      console.error("Error fetching questions:", error);
      if (currentRequestId !== requestIdRef.current) return;

      // The raw error is in the console; people get a plain message and a way to retry.
      const errorMessage = "Couldn't load more questions. Check your connection and try again.";
      setLoadError(errorMessage);
      toast.error(errorMessage, {
        action: {
          label: "Retry",
          onClick: () => {
            setLoadError(null);
            // An empty feed stopped asking for more when the load failed; turning that back
            // on starts the first load again. Otherwise ask for the next page.
            if (questionsRef.current.length === 0) setHasMore(true);
            else void loadMoreQuestionsRef.current("button");
          },
        },
      });

      // Stop the infinite loop if we can't get any questions at all
      if (questionsRef.current.length === 0) {
        setHasMore(false);
      }
    } finally {
      // Only reset loading if this request is still the active one
      if (currentRequestId === requestIdRef.current) {
        isLoadingRef.current = false;
        setIsLoading(false);
        setProgressKey(null);

        endStall();
        const finishedAt = performance.now();
        const round = (ms: number | undefined) => (ms === undefined ? undefined : Math.round(ms));
        const properties = {
          trigger,
          first_pull: isFirstPull,
          anchored: hasAnchors,
          occasion: loadOccasion,
          total_ms: round(finishedAt - loadStartedAt),
          // How long the reader sat at the end of the feed with nothing new to read.
          stall_ms: round(stalledMs),
          ahead,
          library_ms: round(timing.libraryMs),
          library_count: timing.libraryCount,
          generation_requested: timing.generationRequested,
          generation_ms: round(timing.generationMs),
          generated_count: timing.generatedCount,
          failed: timing.failed,
        };
        captureAnalytics("feed_load", properties);
        if (import.meta.env.DEV) console.debug("feed_load", properties);
      }
    }
  }, [convex, hasConsented, localSessionId, seenIds, hiddenQuestions, hiddenStyles, hiddenTones, generateAIQuestions, user.isSignedIn, allStylesBlocked, allTonesBlocked, currentUser, hasMore, user.isLoaded, anchoredStyleId, anchoredToneId, anchoredTopicId, anchorParamsReady, occasionReady, activeOccasionSlug]);

  // Reset the request and its loading state together when the feed changes.
  useEffect(() => {
    setQuestions([]);
    const currentQuestionId = activeQuestionRef.current?._id;
    setSeenIds(currentQuestionId ? new Set([currentQuestionId]) : new Set());
    requestIdRef.current++;
    // The discarded request cannot release this lock in its finally block.
    isLoadingRef.current = false;
    atFeedEndSinceRef.current = null;
    heldLastRequestRef.current = false;
    prefetchedAtLengthRef.current = 0;
    occasionRemainingRef.current = null;
    deckSnapshotRef.current = null;
    setDeckSeed(null);
    setDeckActiveQuestion(null);
    scrollDeckRunIdRef.current = createClientId();
    scrollImpressionsRef.current.clear();
    scrollReplayRef.current = false;
    scrollDecisionSinceDeckRef.current = false;
    transferTargetIdRef.current = null;
    setIsLoading(false);
    setProgressKey(null);
    setLoadError(null);
    setHasMore(true);
    setShowAuthCTA(false);
    setShowAiLimitNotice(false);
  }, [anchoredStyleId, anchoredToneId, anchoredTopicId, activeOccasionSlug]);

  // Initial load (paused while the occasion swipe deck owns fetching).
  useEffect(() => {
    if (isOccasionDeckMode) return;
    if (questions.length === 0 && hasMore) {
      void loadMoreQuestions("initial");
    }
  }, [isOccasionDeckMode, questions.length, hasMore, loadMoreQuestions]);

  // When the person's balance goes up (credits bought in another tab, the free cycle resetting),
  // read-ahead held back for their last request may go on: clear the hold and look again.
  const requestsLeftNow = requestsLeftOf(currentUser);
  const lastRequestsLeftRef = useRef<number | null>(null);
  const [balanceRaises, setBalanceRaises] = useState(0);
  useEffect(() => {
    const previous = lastRequestsLeftRef.current;
    lastRequestsLeftRef.current = requestsLeftNow;
    if (previous === null || requestsLeftNow === null || requestsLeftNow <= previous) return;
    if (!heldLastRequestRef.current) return;
    heldLastRequestRef.current = false;
    prefetchedAtLengthRef.current = 0;
    setBalanceRaises((count) => count + 1);
  }, [requestsLeftNow]);

  // Prefetch: start the next load while the reader still has a few cards left.
  const loadMoreQuestionsRef = useRef(loadMoreQuestions);
  loadMoreQuestionsRef.current = loadMoreQuestions;
  useEffect(() => {
    if (isOccasionDeckMode) return;
    if (!activeQuestion || !hasMore || isLoadingRef.current) return;
    const index = questions.findIndex((question) => question._id === activeQuestion._id);
    if (index < 0) return;
    const remaining = questions.length - 1 - index;
    if (remaining > PREFETCH_WHEN_REMAINING || prefetchedAtLengthRef.current === questions.length) return;
    prefetchedAtLengthRef.current = questions.length;
    void loadMoreQuestionsRef.current("prefetch");
  }, [isOccasionDeckMode, activeQuestion, questions, hasMore, balanceRaises]);

  // Count only the centered card, never a prefetched one, and only while the tab and the card
  // are on screen. A card is marked once it is logged, so one that could not be logged yet
  // (hidden tab, no consent) is logged when that changes while it is still centered.
  useEffect(() => {
    if (isOccasionDeckMode || !activeQuestion || !isTabVisible || !canLogInteractions) return;
    const position = questions.findIndex((q) => q._id === activeQuestion._id);
    if (position < 0) return;
    const rect = cardRefs.current.get(activeQuestion._id)?.getBoundingClientRect();
    if (rect && (rect.bottom < 0 || rect.top > window.innerHeight)) return;
    const runId = scrollDeckRunIdRef.current;
    const key = `${runId}:${activeQuestion._id}`;
    if (scrollImpressionsRef.current.has(key)) return;
    scrollImpressionsRef.current.add(key);
    logQuestionInteraction({
      deckRunId: runId,
      questionId: activeQuestion._id,
      surface: activeOccasionSlug ? "occasion" : "feed",
      occasionSlug: activeOccasionSlug ?? undefined,
      deckSize: activeOccasionSlug && occasionRemainingRef.current !== null
        ? questions.length + occasionRemainingRef.current : undefined,
      isReplay: scrollReplayRef.current || undefined,
      uiMode: "scroll",
      inputMethod: "system",
      action: "impression",
      position,
    });
  }, [activeOccasionSlug, isOccasionDeckMode, activeQuestion, questions, logQuestionInteraction, isTabVisible, canLogInteractions]);

  // After switching Deck -> Scroll, scroll the active question card into view once mounted.
  useEffect(() => {
    if (isOccasionDeckMode || !pendingScrollTargetIdRef.current) return;
    const targetId = pendingScrollTargetIdRef.current;
    const el = cardRefs.current.get(targetId);
    if (!el) return;
    pendingScrollTargetIdRef.current = null;
    el.scrollIntoView?.({ block: "center", behavior: reduceMotion ? "auto" : "smooth" });
  }, [isOccasionDeckMode, questions, reduceMotion]);

  useEffect(() => {
    if (allStylesBlocked || allTonesBlocked) {
      setQuestions([]);
      setSeenIds(new Set());
      setHasMore(true);
      setShowAuthCTA(false);
      setShowAiLimitNotice(false);
    }
  }, [allStylesBlocked, allTonesBlocked]);

  // Infinite scroll handler
  useEffect(() => {
    if (isOccasionDeckMode) {
      setShowTopButton(false);
      return;
    }
    const handleScroll = () => {
      // Increased threshold to 1000px for pre-emptive loading
      if (window.innerHeight + document.documentElement.scrollTop >= document.documentElement.offsetHeight - 1000) {
        void loadMoreQuestions("scroll");
      }
      if (isLoadingRef.current && atFeedEndSinceRef.current === null && isAtFeedEnd()) {
        atFeedEndSinceRef.current = performance.now();
      }

      if (window.scrollY > 500) {
        setShowTopButton(true);
      } else {
        setShowTopButton(false);
      }
    };

    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, [isOccasionDeckMode, loadMoreQuestions]);

  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const logScrollAction = (
    questionId: Id<"questions">,
    action: "like" | "unlike" | "hide" | "share" | "undo",
    position = questionsRef.current.findIndex(q => q._id === questionId),
    eventId = createClientId(),
    reversesEventId?: string,
  ) => {
    if (isOccasionDeckMode || position < 0) return;
    logQuestionInteraction({
      eventId,
      deckRunId: scrollDeckRunIdRef.current,
      questionId,
      surface: activeOccasionSlug ? "occasion" : "feed",
      occasionSlug: activeOccasionSlug ?? undefined,
      uiMode: "scroll",
      inputMethod: "button",
      action,
      position,
      reversesEventId,
      dwellMs: activeQuestionRef.current?._id === questionId
        ? Math.max(0, Date.now() - startTimeRef.current) : undefined,
    });
  };

  const toggleLike = async (questionId: Id<"questions">) => {
    try {
      const isLiked = likedQuestions.includes(questionId);
      if (isLiked) {
        scrollDecisionSinceDeckRef.current = true;
        removeLikedQuestion(questionId);
        logScrollAction(questionId, "unlike");
        toast.success("Removed from Liked");
      } else {
        // The same limit the Deck checks: a refused save is neither stored nor logged.
        if (likedQuestions.length >= likedLimit && storageLimitBehavior === "block") return;
        // If it was hidden, remove it from hidden
        if (hiddenQuestions.includes(questionId)) {
          removeHiddenQuestion(questionId);
        }
        scrollDecisionSinceDeckRef.current = true;
        addLikedQuestion(questionId);
        logScrollAction(questionId, "like");
        // Counting the like is separate from saving it: a failure there is not the person's problem.
        void recordAnalytics({
          questionId,
          event: "liked",
          viewDuration: 0, // Not tracking duration in list view accurately
          // The local session id, not Clerk's: signed-out visitors have no Clerk session,
          // and an anonymous like only counts once per local session.
          sessionId: localSessionId || undefined,
        }).catch((error) => console.error("Error recording like:", error));
        toast.success("Added to Liked", {
          action: {
            label: "Open liked",
            onClick: () => {
              void navigate("/liked");
            },
          },
        });
      }
    } catch (error) {
      console.error("Error toggling like:", error);
      toast.error("Couldn't update Liked. Please try again.");
    }
  };

  const toggleHide = (questionId: Id<"questions">) => {
    try {
      const isHidden = hiddenQuestions.includes(questionId);
      if (isHidden) {
        scrollDecisionSinceDeckRef.current = true;
        removeHiddenQuestion(questionId);
        toast.success("Question unhidden");
      } else {
        if (hiddenQuestions.length >= hiddenLimit && storageLimitBehavior === "block") return;
        scrollDecisionSinceDeckRef.current = true;
        // If it was liked, remove it from favorites
        const wasLiked = likedQuestions.includes(questionId);
        if (wasLiked) {
          removeLikedQuestion(questionId);
        }
        addHiddenQuestion(questionId);
        const scrollPosition = questionsRef.current.findIndex((q) => q._id === questionId);
        const question = questionsRef.current[scrollPosition];
        const afterId = scrollPosition > 0 ? questionsRef.current[scrollPosition - 1]._id : null;
        const eventId = createClientId();
        logScrollAction(questionId, "hide", scrollPosition, eventId);
        void recordAnalytics({
          questionId,
          event: "hidden",
          viewDuration: 0,
        });
        // The card turns into a notice with Undo and a countdown, so no toast is needed.
        pendingHideExpiryRef.current.set(questionId, Date.now() + HIDE_UNDO_SECONDS * 1000);
        setPendingHides((previous) => ({
          ...previous,
          [questionId]: { wasLiked, eventId, position: scrollPosition, question, afterId },
        }));
      }
    } catch (error) {
      console.error("Error hiding question:", error);
      toast.error("Failed to hide question.");
    }
  }

  const forgetPendingHide = (questionId: Id<"questions">) => {
    pendingHideExpiryRef.current.delete(questionId);
    setPendingHides((previous) => {
      const { [questionId]: _done, ...rest } = previous;
      return rest;
    });
  };
  // Undo puts back both changes: the question is shown again, and liked again if it was.
  const undoHide = (questionId: Id<"questions">) => {
    const pending = pendingHides[questionId];
    if (!pending) return;
    const { wasLiked, position, eventId } = pending;
    scrollDecisionSinceDeckRef.current = true;
    logScrollAction(questionId, "undo", position, createClientId(), eventId);
    removeHiddenQuestion(questionId);
    if (wasLiked) addLikedQuestion(questionId);
    forgetPendingHide(questionId);
  };
  // The countdown ended: the question stays hidden and its card leaves the feed.
  const finishHide = (questionId: Id<"questions">) => {
    const removeCard = () => {
      const feed = questionsRef.current;
      setCtaAnchors((anchors) => keepCtasInPlace(feed, anchors, questionId));
      setQuestions((previous) => previous.filter((question) => question._id !== questionId));
      forgetPendingHide(questionId);
    };
    const card = cardRefs.current.get(questionId);
    const stopCollapse = card && !reduceMotion
      ? collapseFeedCard(card, () => {
          if (stopCollapse) collapsingCards.current.delete(stopCollapse);
          removeCard();
        })
      : null;
    if (stopCollapse) collapsingCards.current.add(stopCollapse);
    else removeCard();
  };

  // Hiding a style or tone takes its cards off the screen and leaves the rest where they
  // are, so the reader keeps their place. Undo shows that style or tone again from here on.
  // In Deck the notices are not mounted, so the page ends each Undo window on time itself.
  // The card leaves the Scroll list without the collapse animation nobody would see.
  const pendingHideIds = Object.keys(pendingHides).join(",");
  const expirePendingHideRef = useRef<(questionId: Id<"questions">) => void>(() => {});
  expirePendingHideRef.current = (questionId) => {
    const feed = questionsRef.current;
    setCtaAnchors((anchors) => keepCtasInPlace(feed, anchors, questionId));
    setQuestions((previous) => previous.filter((question) => question._id !== questionId));
    forgetPendingHide(questionId);
  };
  useEffect(() => {
    if (!isOccasionDeckMode || !pendingHideIds) return;
    const timers = pendingHideIds.split(",").map((id) => setTimeout(
      () => expirePendingHideRef.current(id as Id<"questions">),
      Math.max(0, (pendingHideExpiryRef.current.get(id) ?? 0) - Date.now()),
    ));
    return () => timers.forEach(clearTimeout);
  }, [isOccasionDeckMode, pendingHideIds]);

  const handleHideStyle = (styleId: Id<"styles">) => {
    addHiddenStyle(styleId);
    const isHidden = createHiddenTaxonomyMatcher([styleId], [], stylesMap, tonesMap);
    setQuestions((previous) => previous.filter((question) => !isHidden(question)));
    toast.success("Style hidden", {
      action: { label: "Undo", onClick: () => removeHiddenStyle(styleId) },
    });
  }

  const handleHideTone = (toneId: Id<"tones">) => {
    addHiddenTone(toneId);
    const isHidden = createHiddenTaxonomyMatcher([], [toneId], stylesMap, tonesMap);
    setQuestions((previous) => previous.filter((question) => !isHidden(question)));
    toast.success("Tone hidden", {
      action: { label: "Undo", onClick: () => removeHiddenTone(toneId) },
    });
  }

  const handleRemix = (originalQuestion: Doc<"questions">, newQuestion: Doc<"questions">) => {
    setQuestions((prev) =>
      prev.map((q) => (q._id === originalQuestion._id ? newQuestion : q))
    );

    // Update activeQuestion if the one being remixed is the active one
    if (activeQuestion?._id === originalQuestion._id) {
      setActiveQuestion(newQuestion);
    }

    // Add the new question to seen IDs so it doesn't get fetched again if it were to appear in the pool
    setSeenIds((prev) => {
      const next = new Set(prev);
      next.add(newQuestion._id);
      return next;
    });
  };

  const handleSelectOccasion = (occasion: OccasionSummary | null) => {
    const newParams = new URLSearchParams(searchParams);
    ["style", "tone", "topic", "occasion"].forEach((key) => newParams.delete(key));
    if (occasion) {
      newParams.set("occasion", occasion.slug);
      captureAnalytics("occasion_selected", { occasion: occasion.slug });
    }
    setSearchParams(newParams);
  };

  const handleAnchorItem = (item: ItemDetails) => {
    const key = item.type.toLowerCase() as FeedFilterKey;
    const anchoredId = key === "style" ? anchoredStyleId : key === "tone" ? anchoredToneId : anchoredTopicId;
    const currentVal = searchParams.get(key);
    const isAnchored = anchoredId === item.id || currentVal === item.slug || currentVal === item.id;
    setFilter(key, isAnchored ? null : item.slug);
  };

  const setFilter = (key: FeedFilterKey, slug: string | null) => {
    const newParams = new URLSearchParams(searchParams);
    // A filter leaves the occasion's hand-picked deck for the whole library.
    newParams.delete("occasion");
    if (slug) newParams.set(key, slug);
    else newParams.delete(key);
    setSearchParams(newParams);
  };

  const clearFilters = () => {
    const newParams = new URLSearchParams(searchParams);
    ["style", "tone", "topic", "occasion"].forEach((key) => newParams.delete(key));
    setSearchParams(newParams);
  };

  // What the filter bar offers. A hidden style or tone is left out, unless it is the one
  // already chosen (from a shared link, say), so the pill can still name it.
  const filterStyles = useMemo<FeedFilterOption[]>(
    () => (allStyles ?? [])
      .filter((style) => !hiddenStyles?.includes(style._id) || style._id === anchoredStyleId)
      .map((style) => ({ _id: style._id, slug: style.slug ?? style.id, name: style.name, description: style.description, icon: style.icon, color: style.color })),
    [allStyles, hiddenStyles, anchoredStyleId],
  );
  const filterTones = useMemo<FeedFilterOption[]>(
    () => (allTones ?? [])
      .filter((tone) => !hiddenTones?.includes(tone._id) || tone._id === anchoredToneId)
      .map((tone) => ({ _id: tone._id, slug: tone.slug ?? tone.id, name: tone.name, description: tone.description, icon: tone.icon, color: tone.color })),
    [allTones, hiddenTones, anchoredToneId],
  );
  const filterTopics = useMemo<FeedFilterOption[]>(
    () => (allTopics ?? []).map((topic) => ({ _id: topic._id, slug: topic.slug ?? topic.id, name: topic.name, description: topic.description, icon: topic.icon, color: topic.color })),
    [allTopics],
  );

  const hasAnchorFilters = !!(effectiveStyleParam || effectiveToneParam || effectiveTopicParam);

  // When few AI generations are left, the feed says so before they run out: scrolling here
  // is what spends them.
  const aiLeft = user.isSignedIn && typeof currentUser?.aiLimit === "number" && Number.isFinite(currentUser.aiLimit)
    ? Math.max(0, currentUser.aiLimit - (currentUser.aiUsage?.count ?? 0))
    : null;
  // Bought credits count too: they are used once the free ones are, so the warning is on the
  // two together.
  const aiCredits = Math.max(0, currentUser?.aiCredits ?? 0);
  const aiTotalLeft = aiLeft === null ? null : aiLeft + aiCredits;
  const aiRunningLow = aiTotalLeft !== null && aiTotalLeft > 0 && typeof currentUser?.aiLimit === "number"
    && aiTotalLeft <= Math.max(3, currentUser.aiLimit * 0.2);
  const aiResetsOn = currentUser?.aiUsage?.cycleStart === undefined
    ? null
    : new Date(currentUser.aiUsage.cycleStart + AI_USAGE_CYCLE_MS).toLocaleDateString(undefined, { month: "long", day: "numeric" });

  // Smooth ambient aura transition logic
  const [bgGradient, setBgGradient] = useState<[string, string]>(["#0E7490", "#6366F1"]);

  const showRefineCTA = interactionStats &&
    interactionStats.totalSeen >= 50 &&
    interactionStats.totalLikes === 0 &&
    !interactionStats.dismissedRefineCTA;

  const isStorageLoaded =
    hiddenStyles !== undefined &&
    hiddenTones !== undefined &&
    (!user.isSignedIn || (hiddenStyles !== null && hiddenTones !== null));

  const hiddenQuestionsRef = useRef(hiddenQuestions);
  hiddenQuestionsRef.current = hiddenQuestions;
  const hiddenStylesRef = useRef(hiddenStyles);
  hiddenStylesRef.current = hiddenStyles;
  const hiddenTonesRef = useRef(hiddenTones);
  hiddenTonesRef.current = hiddenTones;

  const occasionQueueSource = useMemo<QuestionQueueSource>(
    () => ({
      sourceId: `occasion:${activeOccasionSlug ?? "none"}`,
      enabled: Boolean(
        isOccasionDeckMode &&
          activeOccasionSlug &&
          user.isLoaded &&
          occasionReady &&
          isStorageLoaded,
      ),
      initialBatchSize: 15,
      batchSize: 10,
      prefetchThreshold: 5,
      loadMore: async ({ seen, count }) => {
        if (!activeOccasionSlug) {
          return { questions: [], hasMore: false, remaining: 0 };
        }
        const deck = await convex.query(api.core.occasions.getOccasionDeck, {
          slug: activeOccasionSlug,
          count,
          seen,
          hidden: hiddenQuestionsRef.current,
          hiddenStyles: hiddenStylesRef.current ?? [],
          hiddenTones: hiddenTonesRef.current ?? [],
          randomSeed: Math.random(),
        });
        const batch = (deck?.questions ?? []) as Doc<"questions">[];
        const remaining = deck?.remaining ?? 0;
        return {
          questions: batch,
          hasMore: remaining > 0,
          remaining,
        };
      },
    }),
    [convex, isOccasionDeckMode, activeOccasionSlug, user.isLoaded, occasionReady, isStorageLoaded],
  );

  const handleOccasionViewModeChange = useCallback(
    (nextMode: OccasionViewMode) => {
      if (nextMode === occasionViewMode) return;
      // A deck keeps hidden cards for Undo. Neither view should show them on transfer.
      const isHiddenByTaxonomy = createHiddenTaxonomyMatcher(hiddenStyles, hiddenTones, stylesMap, tonesMap);
      const isPlayable = (q: Doc<"questions">) => !hiddenQuestions.includes(q._id) && !isHiddenByTaxonomy(q);
      const visibleCards = (cards: Doc<"questions">[], index: number) => {
        const items = cards.filter(isPlayable);
        const active = cards.slice(Math.max(0, index)).find(q => items.includes(q));
        return { items, cursor: active ? items.indexOf(active) : Math.max(0, items.length - 1) };
      };
      if (nextMode === "deck" && activeOccasionSlug) {
        // A late Scroll response must never append to the transferred deck.
        requestIdRef.current++;
        isLoadingRef.current = false;
        setIsLoading(false);
        prefetchedAtLengthRef.current = 0;
        const currentQuestions = questionsRef.current;
        const snapshot = deckSnapshotRef.current;
        const activeId = activeQuestionRef.current?._id ?? transferTargetIdRef.current;
        if (snapshot && snapshot.slug === activeOccasionSlug && snapshot.history.length > 0 && !scrollDecisionSinceDeckRef.current) {
          // The deck has decisions to undo and nothing was decided in Scroll since, so
          // continue the same deck run. Cards before the
          // cursor keep their positions, so Undo still reverses the right logged decision.
          const found = activeId ? snapshot.items.findIndex(q => q._id === activeId) : -1;
          const cursor = found >= 0 ? found : Math.min(snapshot.cursor, snapshot.items.length);
          const known = new Set(snapshot.items.map(q => q._id));
          const ahead = [
            ...snapshot.items.slice(cursor),
            ...currentQuestions.filter(q => !known.has(q._id)),
          ].filter(isPlayable);
          setDeckSeed({
            sourceId: `occasion:${activeOccasionSlug}`,
            items: [...snapshot.items.slice(0, cursor), ...ahead],
            cursor,
            hasMore: hasMoreRef.current,
            remaining: occasionRemainingRef.current,
            deckRunId: snapshot.deckRunId,
            history: snapshot.history.filter(entry => entry.index < cursor),
          });
        } else if (currentQuestions.length > 0) {
          const activeIdx = activeId ? currentQuestions.findIndex((q) => q._id === activeId) : 0;
          setDeckSeed({
            sourceId: `occasion:${activeOccasionSlug}`,
            ...visibleCards(currentQuestions, activeIdx),
            hasMore: hasMoreRef.current,
            remaining: occasionRemainingRef.current,
          });
        } else {
          setDeckSeed(null);
        }
      } else if (nextMode === "scroll" && activeOccasionSlug) {
        const snapshot = deckSnapshotRef.current;
        if (snapshot && snapshot.slug === activeOccasionSlug && snapshot.items.length > 0) {
          const { items, cursor } = visibleCards(snapshot.items, snapshot.cursor);
          const activeCard = items[cursor];
          // A card hidden in Scroll just before the switch comes back with its Undo notice
          // for the rest of its original window.
          const now = Date.now();
          for (const [id, pending] of Object.entries(pendingHides)) {
            if (!pending.question || (pendingHideExpiryRef.current.get(id) ?? 0) <= now) continue;
            if (items.some(q => q._id === id)) continue;
            const after = pending.afterId ? items.findIndex(q => q._id === pending.afterId) : -1;
            items.splice(after >= 0 ? after + 1 : Math.min(pending.position, items.length), 0, pending.question);
          }
          setQuestions(items);
          setSeenIds(new Set(snapshot.items.map((q) => q._id)));
          setHasMore(snapshot.hasMore);
          occasionRemainingRef.current = snapshot.remaining;
          // Aim at the deck's card, but let the center observer confirm what is on screen
          // before it becomes the active card and counts as seen.
          setActiveQuestion(null);
          transferTargetIdRef.current = activeCard?._id ?? null;
          pendingScrollTargetIdRef.current = activeCard?._id ?? null;
        }
        scrollDecisionSinceDeckRef.current = false;
      }
      setOccasionViewMode(nextMode);
    },
    [occasionViewMode, activeOccasionSlug, setOccasionViewMode, hiddenQuestions, hiddenStyles, hiddenTones, stylesMap, tonesMap, pendingHides],
  );

  const handleDeckLike = useCallback(
    (questionId: Id<"questions">) => {
      if (hiddenQuestions.includes(questionId)) {
        removeHiddenQuestion(questionId);
      }
      addLikedQuestion(questionId);
      void Promise.resolve(
        recordAnalytics({
          questionId,
          event: "liked",
          viewDuration: 0,
          sessionId: localSessionId || undefined,
        }),
      ).catch((error) => console.error("Error recording like:", error));
    },
    [hiddenQuestions, removeHiddenQuestion, addLikedQuestion, recordAnalytics, localSessionId],
  );

  const handleDeckUnlike = useCallback(
    (questionId: Id<"questions">, evictedId?: Id<"questions">) => {
      // Only local lists have a finite replacement limit. Account saves use the mutation.
      if (evictedId && !user.isSignedIn) {
        setLikedQuestions([evictedId, ...likedQuestions.filter(id => id !== questionId && id !== evictedId)]);
      } else {
        removeLikedQuestion(questionId);
      }
    },
    [likedQuestions, setLikedQuestions, removeLikedQuestion, user.isSignedIn],
  );

  const handleDeckHide = useCallback(
    (questionId: Id<"questions">) => {
      if (likedQuestions.includes(questionId)) {
        removeLikedQuestion(questionId);
      }
      addHiddenQuestion(questionId);
      void Promise.resolve(
        recordAnalytics({
          questionId,
          event: "hidden",
          viewDuration: 0,
        }),
      ).catch((error) => console.error("Error recording hide:", error));
    },
    [likedQuestions, removeLikedQuestion, addHiddenQuestion, recordAnalytics],
  );

  const handleDeckUnhide = useCallback(
    (questionId: Id<"questions">, evictedId?: Id<"questions">, previousLikeIndex?: number) => {
      if (evictedId && !user.isSignedIn) {
        setHiddenQuestions([evictedId, ...hiddenQuestions.filter(id => id !== questionId && id !== evictedId)]);
      } else {
        removeHiddenQuestion(questionId);
      }
      if (previousLikeIndex === undefined || likedQuestions.includes(questionId)) return;
      if (user.isSignedIn) addLikedQuestion(questionId);
      else {
        const restored = [...likedQuestions];
        restored.splice(previousLikeIndex, 0, questionId);
        setLikedQuestions(restored);
      }
    },
    [user.isSignedIn, hiddenQuestions, setHiddenQuestions, removeHiddenQuestion, likedQuestions, addLikedQuestion, setLikedQuestions],
  );

  const handleDeckInteraction = useCallback(
    (payload: SwipeInteractionPayload) => {
      if (!activeOccasionSlug) return;
      logQuestionInteraction({
        ...payload,
        surface: "occasion",
        occasionSlug: activeOccasionSlug,
        uiMode: "deck",
      });
    },
    [activeOccasionSlug, logQuestionInteraction],
  );

  const handleDeckSeen = useCallback(
    (question: Doc<"questions">, dwellMs: number) => {
      void Promise.resolve(
        recordAnalytics({
          questionId: question._id,
          event: "seen",
          viewDuration: dwellMs,
          sessionId: localSessionId || undefined,
        }),
      ).catch((error) => console.error("Error recording seen:", error));

      if (dwellMs > 1000) {
        addQuestionToHistory({
          question,
          viewedAt: Date.now(),
        });
      }
    },
    [recordAnalytics, localSessionId, addQuestionToHistory],
  );

  const handleDeckSnapshotChange = useCallback(
    (snapshot: {
      items: Doc<"questions">[];
      cursor: number;
      hasMore: boolean;
      remaining: number | null;
      deckRunId: string;
      history: QueueHistoryEntry[];
    }) => {
      deckSnapshotRef.current = {
        slug: activeOccasionSlug,
        ...snapshot,
      };
    },
    [activeOccasionSlug],
  );

  // Refs for data needed in scroll handler to avoid frequent re-attachments
  const stylesMapRef = useRef(stylesMap);
  const tonesMapRef = useRef(tonesMap);

  useEffect(() => {
    stylesMapRef.current = stylesMap;
  }, [stylesMap]);

  useEffect(() => {
    tonesMapRef.current = tonesMap;
  }, [tonesMap]);

  // In Occasion deck mode, drive the ambient tint directly from the active top card.
  useEffect(() => {
    if (!isOccasionDeckMode) return;
    if (reduceMotion) {
      setBgGradient(["#667EEA", "#764BA2"]);
      return;
    }
    if (!deckActiveQuestion) return;
    const s = (deckActiveQuestion.styleId || deckActiveQuestion.style)
      ? stylesMap.get(deckActiveQuestion.styleId || (deckActiveQuestion.style as string) || "")
      : undefined;
    const t = (deckActiveQuestion.toneId || deckActiveQuestion.tone)
      ? tonesMap.get(deckActiveQuestion.toneId || (deckActiveQuestion.tone as string) || "")
      : undefined;
    setBgGradient(s?.color && t?.color ? [s.color, t.color] : ["#0E7490", "#6366F1"]);
  }, [isOccasionDeckMode, reduceMotion, deckActiveQuestion, stylesMap, tonesMap]);

  useEffect(() => {
    if (isOccasionDeckMode) return;
    if (reduceMotion) {
      setBgGradient(['#667EEA', '#764BA2']);
      return;
    }
    const visibleCards = visibleColorCards.current;
    const handleScrollColor = () => {
      const centerY = window.innerHeight / 2;
      const range = window.innerHeight / 1.5; // Cards within this distance from center contribute to color

      let totalWeight = 0;
      let r1 = 0, g1 = 0, b1 = 0;
      let r2 = 0, g2 = 0, b2 = 0;

      // Helper to parse hex
      const hexToRgb = (hex: string) => {
        const clean = hex.replace('#', '');
        let r = 0, g = 0, b = 0;
        if (clean.length === 3) {
          r = parseInt(clean[0] + clean[0], 16);
          g = parseInt(clean[1] + clean[1], 16);
          b = parseInt(clean[2] + clean[2], 16);
        } else {
          r = parseInt(clean.substring(0, 2), 16);
          g = parseInt(clean.substring(2, 4), 16);
          b = parseInt(clean.substring(4, 6), 16);
        }
        return [r, g, b];
      };

      visibleCards.forEach((questionId) => {
        const q = questionsByIdRef.current.get(questionId);
        const el = cardRefs.current.get(questionId);
        if (!el || !q) return;

        const rect = el.getBoundingClientRect();
        const cardCenter = rect.top + rect.height / 2;
        const dist = Math.abs(cardCenter - centerY);

        if (dist < range) {
          // Weight follows a cosine overlap or linear curve
          // Using Math.max(0, 1 - dist/range) gives a linear falloff
          // Squaring it makes the transition smoother at the extremes
          const weight = Math.pow(Math.max(0, 1 - dist / range), 2);

          if (weight > 0) {
            const s = (q.styleId || q.style) ? stylesMapRef.current.get(q.styleId || q.style || "") : undefined;
            const t = (q.toneId || q.tone) ? tonesMapRef.current.get(q.toneId || q.tone || "") : undefined;
            const colors = (s?.color && t?.color) ? [s.color, t.color] : ['#667EEA', '#764BA2'];

            const rgb1 = hexToRgb(colors[0]);
            const rgb2 = hexToRgb(colors[1]);

            r1 += rgb1[0] * weight;
            g1 += rgb1[1] * weight;
            b1 += rgb1[2] * weight;

            r2 += rgb2[0] * weight;
            g2 += rgb2[1] * weight;
            b2 += rgb2[2] * weight;

            totalWeight += weight;
          }
        }
      });

      if (totalWeight > 0) {
        const final1 = `rgb(${Math.round(r1 / totalWeight)}, ${Math.round(g1 / totalWeight)}, ${Math.round(b1 / totalWeight)})`;
        const final2 = `rgb(${Math.round(r2 / totalWeight)}, ${Math.round(g2 / totalWeight)}, ${Math.round(b2 / totalWeight)})`;
        setBgGradient([final1, final2]);
      }
    };

    let rafId: number | null = null;
    const onScroll = () => {
      if (rafId !== null) return;
      rafId = requestAnimationFrame(() => {
        rafId = null;
        handleScrollColor();
      });
    };
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        const id = entry.target.getAttribute('data-question-id');
        if (!id) continue;
        if (entry.isIntersecting) visibleCards.add(id);
        else visibleCards.delete(id);
      }
      onScroll();
    }, { rootMargin: '67% 0px' });
    colorObserverRef.current = observer;
    cardRefs.current.forEach(element => observer.observe(element));
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    onScroll();

    return () => {
      observer.disconnect();
      colorObserverRef.current = null;
      visibleCards.clear();
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [isOccasionDeckMode, reduceMotion]);
  const newsletterHolderId = ctaHolderId(questions, ctaAnchors, "newsletter");
  const refineHolderId = ctaHolderId(questions, ctaAnchors, "refine");
  const filterButton = (
    <FeedFilterBar
      styles={filterStyles}
      tones={filterTones}
      topics={filterTopics}
      selectedStyleId={anchoredStyleId}
      selectedToneId={anchoredToneId}
      selectedTopicId={anchoredTopicId}
      onChange={setFilter}
      onClearAll={clearFilters}
      hiddenStyleCount={(allStyles ?? []).length - filterStyles.length}
      hiddenToneCount={(allTones ?? []).length - filterTones.length}
      hideActiveChips
      compact
    />
  );

  return (
    <div className="deck-canvas relative min-h-screen overflow-x-clip flex flex-col">
      {/* Subtle scroll-reactive ambient tint from the active card's style & tone */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0"
        style={{
          background: isDarkTheme
            ? `radial-gradient(55% 45% at 18% 12%, color-mix(in srgb, ${bgGradient[0]} 20%, transparent), transparent 72%), radial-gradient(55% 45% at 84% 80%, color-mix(in srgb, ${bgGradient[1]} 18%, transparent), transparent 72%)`
            : `radial-gradient(55% 45% at 18% 12%, color-mix(in srgb, ${bgGradient[0]} 15%, transparent), transparent 72%), radial-gradient(55% 45% at 84% 80%, color-mix(in srgb, ${bgGradient[1]} 14%, transparent), transparent 72%)`,
          transition: reduceMotion ? "none" : "background 0.25s ease-out",
        }}
      />

      <Header rightSlot={filterButton} />

      <main className="relative z-10 flex-1 flex flex-col pb-32 pt-[var(--header-h,4rem)]">
        <h1 className="sr-only">Questions</h1>
        <div
          className={cn(
            "flex flex-col gap-6 px-4 pt-6 sm:pt-8 max-w-3xl mx-auto w-full"
          )}
        >
          {/* Quick-pick occasion presets + Deck/Scroll toggle when an occasion is active */}
          <div className="flex flex-col gap-3">
            <OccasionPickerBar
              occasions={publishedOccasions ?? []}
              activeSlug={activeOccasionSlug}
              onSelect={handleSelectOccasion}
            />
            {activeOccasion && !allStylesBlocked && !allTonesBlocked && (
              <div className="mx-auto flex w-full max-w-md flex-wrap items-center justify-between gap-2">
                <span className="sr-only truncate text-xs font-semibold text-muted-foreground sm:not-sr-only">{activeOccasion.name}</span>
                <LanguagePicker {...picker} />
                <DeckViewToggle
                  mode={occasionViewMode}
                  onChange={handleOccasionViewModeChange}
                />
              </div>
            )}
          </div>

          {/* Active filter chips only appear when at least one filter is active */}
          <ActiveFilterChips
            styles={filterStyles}
            tones={filterTones}
            topics={filterTopics}
            selectedStyleId={anchoredStyleId}
            selectedToneId={anchoredToneId}
            selectedTopicId={anchoredTopicId}
            onChange={setFilter}
            onClearAll={clearFilters}
          />

          {aiRunningLow && !showAiLimitNotice && (
            <p
              role="status"
              className="mx-auto w-fit max-w-md rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-2 text-center text-sm font-medium text-foreground"
            >
              {aiTotalLeft === 1 ? "1 AI generation left" : `${aiTotalLeft} AI generations left`}
              {aiCredits > 0 ? "" : " this cycle"}. New questions and Remix use them
              {aiResetsOn ? `; more ${aiCredits > 0 ? "free ones " : ""}arrive on ${aiResetsOn}.` : "."}
            </p>
          )}

          {(allStylesBlocked || allTonesBlocked) && (
            <div className="deck-card mx-auto flex w-full max-w-md flex-col items-center justify-center space-y-4 px-6 py-12 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
                <SearchX className="h-6 w-6" aria-hidden="true" />
              </div>
              <div className="space-y-1.5">
                <h3 className="text-xl font-bold tracking-[-0.02em] text-card-foreground">
                  {allStylesBlocked ? "All Styles Hidden" : "All Tones Hidden"}
                </h3>
                <p className="max-w-sm text-sm leading-relaxed text-muted-foreground">
                  {allStylesBlocked
                    ? "You have hidden all available question styles. Unhide some styles in Settings to see more questions."
                    : "You have hidden all available tones. Unhide some tones in Settings to see more questions."}
                </p>
              </div>
              <Button variant="default" className="min-h-11 rounded-full px-6" asChild>
                <Link to="/settings">Manage preferences</Link>
              </Button>
            </div>
          )}

          {isOccasionDeckMode && savedListsLoading && <div role="status">Loading your preferences…</div>}
          {isOccasionDeckMode && activeOccasion && !savedListsLoading && (
            <SwipeDeck
              language={picker.language}
              key={deckInstanceId}
              occasion={activeOccasion}
              otherOccasions={publishedOccasions ?? []}
              source={occasionQueueSource}
              seed={deckSeed}
              stylesMap={stylesMap}
              tonesMap={tonesMap}
              topicsMap={topicsMap}
              likedQuestions={likedQuestions}
              hiddenQuestions={hiddenQuestions}
              likedLimit={likedLimit}
              hiddenLimit={hiddenLimit}
              storageLimitBehavior={storageLimitBehavior}
              onLikeQuestion={handleDeckLike}
              onUnlikeQuestion={handleDeckUnlike}
              onHideQuestion={handleDeckHide}
              onUnhideQuestion={handleDeckUnhide}
              onHideStyle={handleHideStyle}
              onHideTone={handleHideTone}
              onAnchorItem={handleAnchorItem}
              onSelectOccasion={handleSelectOccasion}
              onRecordInteraction={handleDeckInteraction}
              canRecordInteractions={canLogInteractions}
              onRecordSeen={handleDeckSeen}
              onActiveQuestionChange={setDeckActiveQuestion}
              onQueueSnapshotChange={handleDeckSnapshotChange}
            />
          )}

          {/* A sign-in prompt or limit notice explains an empty feed on its own; this panel
              would only contradict it. */}
          {!isOccasionDeckMode && !allStylesBlocked && !allTonesBlocked && questions.length === 0 && !hasMore && !isLoading && (loadError || (!activeOccasion && !showAuthCTA && !showAiLimitNotice && !pausedNotice)) && (
            <div className="deck-card mx-auto flex w-full max-w-md flex-col items-center justify-center space-y-5 px-6 py-14 text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
                <SearchX className="h-7 w-7" aria-hidden="true" />
              </div>
              <div className="space-y-1.5">
                <h3 className="text-xl font-bold tracking-[-0.02em] text-card-foreground">
                  {loadError ? "Couldn’t load questions" : "No matching questions"}
                </h3>
                <p className="mx-auto max-w-sm text-sm leading-relaxed text-muted-foreground">
                  {loadError
                    ? loadError
                    : hasAnchorFilters
                      ? "Nothing matches your current style, tone, or topic filters."
                      : "There's nothing new to show right now."}
                </p>
              </div>
              <Button
                variant="default"
                className="min-h-11 rounded-full px-7 font-semibold"
                onClick={() => {
                  if (!loadError && hasAnchorFilters) {
                    const newParams = new URLSearchParams(searchParams);
                    ["style", "tone", "topic", "occasion"].forEach((key) => newParams.delete(key));
                    setSearchParams(newParams);
                  }
                  setHasMore(true);
                  setLoadError(null);
                }}
              >
                {!loadError && hasAnchorFilters ? "Clear Filters" : "Try Again"}
              </Button>
            </div>
          )}

          {!isOccasionDeckMode && !allStylesBlocked && !allTonesBlocked && questions.map((question, index) => {
            const cardStyle = stylesMap.get(question.styleId || (question.style as string) || "");
            const cardTone = tonesMap.get(question.toneId || (question.tone as string) || "");
            const cardGradient = (cardStyle?.color && cardTone?.color)
              ? [cardStyle.color, cardTone.color]
              : ["#0E7490", "#6366F1"];

            return (
              <div key={`container-${question._id}`} className="flex flex-col gap-6 w-full">
                <div
                  key={question._id}
                  ref={(el) => setQuestionRef(el, question._id)}
                  data-question-id={question._id}
                  className="w-full"
                >
                  <ModernQuestionCard
                    language={activeOccasion ? picker.language : "en"}
                    isGenerating={false}
                    question={question}
                    isFavorite={likedQuestions.includes(question._id)}
                    // Keeps the Hide label steady while the card fades into its notice.
                    isHidden={hiddenQuestions.includes(question._id) && !pendingHides[question._id]}
                    hiddenNotice={
                      pendingHides[question._id] ? (
                        <HiddenCardNotice
                          seconds={Math.max(1, Math.ceil(((pendingHideExpiryRef.current.get(question._id) ?? 0) - Date.now()) / 1000))}
                          onSuspend={(secondsLeft) => {
                            if (pendingHideExpiryRef.current.has(question._id)) {
                              pendingHideExpiryRef.current.set(question._id, Date.now() + secondsLeft * 1000);
                            }
                          }}
                          wasLiked={pendingHides[question._id].wasLiked}
                          onUndo={() => undoHide(question._id)}
                          onExpire={() => finishHide(question._id)}
                        />
                      ) : undefined
                    }
                    gradient={cardGradient}
                    style={cardStyle}
                    tone={cardTone}
                    onToggleFavorite={() => void toggleLike(question._id)}
                    onToggleHidden={() => toggleHide(question._id)}
                    onShare={() => logScrollAction(question._id, "share", index)}
                    onHideStyle={handleHideStyle}
                    onHideTone={handleHideTone}
                    onRemixed={handleRemix}
                    topic={question.topicId ? topicsMap.get(question.topicId) : undefined}
                    onAnchorItem={handleAnchorItem}
                    anchoredStyleId={anchoredStyleId}
                    anchoredToneId={anchoredToneId}
                    anchoredTopicId={anchoredTopicId}
                  />
                </div>

                {/* Newsletter Card: after the 5th question, and stays put when cards leave */}
                {question._id === newsletterHolderId && user.isLoaded && (
                  !user.isSignedIn ||
                  (currentUser && !currentUser.newsletterSubscriptionStatus)
                ) && (
                    <NewsletterCard
                      variant="blend"
                      prefilledEmail={user.isSignedIn ? currentUser?.email : undefined}
                    />
                  )}

                {/* Refine Results CTA: after the 10th question, and stays put when cards leave */}
                {question._id === refineHolderId && showRefineCTA && (
                  <RefineResultsCTA
                    bgGradient={bgGradient}
                    onDismiss={() => {
                      void dismissRefineCTA();
                    }}
                  />
                )}
              </div>
            );
          })}

          {!isOccasionDeckMode && isLoading && progressKey && <GenerationTrace key={progressKey} stage={generationProgress?.stage} />}

          {!isOccasionDeckMode && ((isLoading && !progressKey) || (!user.isLoaded && questions.length === 0)) && (
            <div className="flex flex-col items-center gap-3 py-8" role="status">
              <div className="h-7 w-7 animate-spin rounded-full border-2 border-border border-t-primary" aria-hidden="true" />
              <span className="text-sm font-medium text-muted-foreground">
                {questions.length === 0
                  ? (user.isSignedIn ? "Finding questions… new ones can take a few seconds to write." : "Finding questions…")
                  : "Loading more questions…"}
              </span>
            </div>
          )}

          {!isOccasionDeckMode && loadError && questions.length > 0 && !isLoading && (
            <div role="alert" className="deck-card mx-auto flex w-full max-w-md flex-col items-center gap-3 px-5 py-5 text-center">
              <p className="text-sm font-medium text-foreground">{loadError}</p>
              <Button
                variant="outline"
                className="min-h-11 rounded-full px-6"
                onClick={() => {
                  setLoadError(null);
                  void loadMoreQuestions("button");
                }}
              >
                Try again
              </Button>
            </div>
          )}

          {!isOccasionDeckMode && activeOccasion && !allStylesBlocked && !allTonesBlocked && !hasMore && !isLoading && !loadError && (
            <div className="deck-card mx-auto flex w-full max-w-md flex-col items-center justify-center space-y-5 px-6 py-12 text-center">
              <div
                className="flex h-14 w-14 items-center justify-center rounded-2xl bg-muted"
                style={{ color: activeOccasion.accentColor }}
              >
                <OccasionIcon name={activeOccasion.icon} className="h-7 w-7" aria-hidden="true" />
              </div>
              <div className="space-y-1.5">
                <h3 className="text-xl font-bold tracking-[-0.02em] text-card-foreground">
                  {questions.length > 0
                    ? `That's the whole ${activeOccasion.name} deck`
                    : `Nothing left in the ${activeOccasion.name} deck`}
                </h3>
                <p className="mx-auto max-w-sm text-sm leading-relaxed text-muted-foreground">
                  {questions.length > 0
                    ? "Shuffle it for another round, or keep going with every question."
                    : "You've seen or hidden every card in it. Keep going with every question instead."}
                </p>
              </div>
              <div className="flex flex-wrap justify-center gap-2.5">
                {questions.length > 0 && (
                  <Button
                    className="min-h-11 rounded-full px-6 font-semibold"
                    onClick={() => {
                      scrollDeckRunIdRef.current = createClientId();
                      scrollImpressionsRef.current.clear();
                      scrollReplayRef.current = true;
                      setSeenIds(new Set());
                      setQuestions([]);
                      setHasMore(true);
                      window.scrollTo({ top: 0 });
                    }}
                  >
                    Shuffle again
                  </Button>
                )}
                <Button
                  variant="outline"
                  className="min-h-11 rounded-full bg-card px-6 font-semibold"
                  onClick={() => handleSelectOccasion(null)}
                >
                  Browse every question
                </Button>
              </div>
            </div>
          )}

          {showAuthCTA && (
            <SignInCTA
              bgGradient={bgGradient}
              title={hasAnchorFilters ? "That's every question for these filters" : "Want more questions?"}
              featureHighlight={{
                pre: "Sign in to get",
                highlight: import.meta.env.VITE_MAX_FREE_AIGEN
                  ? `${import.meta.env.VITE_MAX_FREE_AIGEN} free AI generations`
                  : "free AI generations",
                post: "every month!"
              }}
            />
          )}

          {pausedNotice && !hasMore && !isLoading && (
            <AiLimitNotice title="New questions are paused" description={`${pausedNotice} The questions already here are still yours to browse.`}>
              {/* With credits left and still paused, the paid budget is spent too, so a pack wouldn't help today. */}
              {pausedByBudget && (currentUser?.aiCredits ?? 0) <= 0 && <PackOffer surface="feed" />}
            </AiLimitNotice>
          )}

          {(showAuthCTA || showAiLimitNotice || (pausedNotice && !hasMore)) && !isLoading && !hasAnchorFilters && questions.length > 0 && (
            <div className="flex justify-center">
              <Button
                variant="outline"
                className="min-h-11 rounded-full bg-card px-6 font-semibold"
                onClick={() => {
                  setSeenIds(new Set());
                  setQuestions([]);
                  setShowAuthCTA(false);
                  setShowAiLimitNotice(false);
                  setHasMore(true);
                  window.scrollTo({ top: 0 });
                }}
              >
                Start again from the top
              </Button>
            </div>
          )}

          {(showAuthCTA || showAiLimitNotice) && hasAnchorFilters && (
            <div className="flex justify-center">
              <Button
                variant="outline"
                className="min-h-11 rounded-full bg-card px-6 font-semibold"
                onClick={() => {
                  const newParams = new URLSearchParams(searchParams);
                  ["style", "tone", "topic", "occasion"].forEach((key) => newParams.delete(key));
                  setSearchParams(newParams);
                }}
              >
                Clear filters
              </Button>
            </div>
          )}

          {showAiLimitNotice && (
            <AiLimitNotice
              title="Generation Limit Reached"
              description={aiLimitDescription(currentUser)}
            >
              <PackOffer surface="feed" />
            </AiLimitNotice>
          )}

          {!isOccasionDeckMode && hasMore && user.isLoaded && !showAuthCTA && !showAiLimitNotice && !loadError && (questions.length > 0 || !isLoading) && (
            <div className="flex justify-center py-6">
              <Button
                variant="outline"
                className="min-h-11 rounded-full bg-card px-6 font-semibold shadow-sm"
                onClick={() => {
                  void loadMoreQuestions("button");
                }}
              >
                Load More
              </Button>
            </div>
          )}
        </div>
      </main>

      {showTopButton && (
        <Button
          onClick={scrollToTop}
          variant="outline"
          size="icon"
          data-testid="scroll-to-top-button"
          aria-label="Back to top"
          className={cn(
            "fixed left-4 sm:left-6 z-40 h-11 w-11 rounded-full border-border bg-card/95 text-foreground shadow-lg backdrop-blur-md transition-all duration-200 hover:bg-accent",
            activeTakeoverTopics && activeTakeoverTopics.length > 0 && !takeoverDismissed
              ? "bottom-[calc(var(--bottom-nav-h,0px)+5.25rem)]"
              : "bottom-[calc(var(--bottom-nav-h,0px)+1rem)]"
          )}
        >
          <ArrowUp className="h-5 w-5" aria-hidden="true" />
        </Button>
      )}

      {activeTakeoverTopics && activeTakeoverTopics.length > 0 && !takeoverDismissed && (
        <div
          className="fixed bottom-[calc(var(--bottom-nav-h,0px)+0.75rem)] left-1/2 z-40 flex w-[calc(100%-2rem)] max-w-md -translate-x-1/2 items-center justify-between gap-3 rounded-2xl border border-border bg-card/95 px-4 py-3 text-card-foreground shadow-xl backdrop-blur-md animate-in slide-in-from-bottom duration-300"
          style={{
            borderColor: `color-mix(in srgb, ${activeTakeoverTopics[0].color || "#0E7490"} 45%, hsl(var(--border)))`,
          }}
        >
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex -space-x-2 shrink-0">
              {activeTakeoverTopics.map((t) => (
                <div
                  key={t._id}
                  className="flex h-9 w-9 items-center justify-center rounded-xl border border-border bg-secondary"
                  title={t.name}
                >
                  <IconComponent
                    icon={(t.icon || "CircleQuestionMark") as Icon}
                    size={18}
                    color={t.color}
                  />
                </div>
              ))}
            </div>
            <div className="min-w-0">
              <p className="flex items-center gap-1 text-[11px] font-bold uppercase tracking-[0.14em] text-primary">
                <Sparkles className="size-3" aria-hidden="true" />
                Featured Topic
              </p>
              <p className="truncate text-sm font-bold text-foreground">
                {activeTakeoverTopics.map((t) => t.name).join(" & ")} Takeover
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setTakeoverDismissed(true)}
            aria-label="Dismiss this banner"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
