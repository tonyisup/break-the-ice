# Occasions Swipe Deck & Feed Curation Design

## Goal

Introduce a tactile **swipe deck mode** on hand-picked **Occasion decks** (`/?occasion=<slug>` / `/app?occasion=<slug>`) paired with a clean, append-only **interaction log** (`questionInteractions`).

This serves two connected goals:
1. **Immediate UX win (Phase 1):** Give mobile/touch users a fast, physical playing-card deck experience on finite, curated Occasion decks (zero AI-generation latency), while keeping infinite scroll as the default on desktop with a remembered **Deck / Scroll** toggle.
2. **Foundation for feed curation (Phase 2):** Capture clean, dense per-card taste signals (`like`, `pass`, `next`, `hide`, `share`, `undo`, `dwellMs`) in both Deck and Scroll modes without corrupting legacy `analytics` or admin pruning metrics.

---

## Why Occasions First?

- **Zero generation-loop friction:** Occasion decks (`convex/core/occasions.ts` → `getOccasionDeck`) are hand-picked and finite, avoiding the ~12s Opus 5.5 batch generation latency on the main feed.
- **Natural playing-card fit:** Cards already use a tactile playing-card visual language (`deck-card`) with a 3D flip to `ItemDetailFace`.
- **Reusable architecture:** Building a headless `useQuestionQueue` hook + `<SwipeDeck />` renderer for Occasions means the main AI-backed feed can adopt the same renderer later (Phase 3) with consumption-rate-aware prefetching.

---

## Phase 1: Occasions Swipe Deck + Interaction Log

### 1. UX & Action Semantics

| Action | Trigger | Local / Account State | `questionInteractions` | Legacy `recordAnalytics` |
|---|---|---|---|---|
| **Like** | Swipe Right, Like button, `→` | `addLikedQuestion` *(checked against `likedLimit` before animating; blocked save shakes/toasts and snaps back)* | `like` (+ `dwellMs`) | `liked` (once per user/session, as today) |
| **Pass** | Swipe Left, Pass button, `←` | Advances cursor only — does **not** hide, does **not** unlike, does **not** permanently exclude on replay | `pass` (+ `dwellMs`) | *none* |
| **Next** | Neutral Next button, `↓` / `Space` | Advances cursor without forcing a taste judgment (for questions used aloud) | `next` (+ `dwellMs`) | *none* |
| **Hide** | Secondary Hide button on card | `addHiddenQuestion` (and unlikes if previously liked), advances immediately | `hide` (+ `dwellMs`) | `hidden` (as today) |
| **Undo** | Undo button, `Z` / `Backspace` | Restores previous card to top of stack; reverses `addLikedQuestion` / `addHiddenQuestion` only if that step changed it | `undo` (`reversesEventId`) | *none* |
| **Impression** | Top card becomes visible | Starts dwell timer for `dwellMs` | `impression` | `seen` (once per card on exit, only when genuinely visible) |

### 2. Gesture & Card Ergonomics

- **Outer drag wrapper (`SwipeCardShell`), inner 3D flip:** Keep horizontal drag (`drag="x"`, `touch-action: pan-y`) on an outer wrapper around `ModernQuestionCard` so dragging never conflicts with the inner `rotateY(180deg)` flip or vertical page scrolling.
- **Interaction locks:** Disable drag whenever the card is flipped (`ItemDetailFace`) or the Remix modal is open. Ignore drags starting on interactive controls (`button`, `a`, `input`, `textarea`, `select`) or within ~24px of the left viewport edge (to preserve iOS Safari edge back-swipe). Suppress trailing clicks immediately after a drag.
- **Directional feedback & reduced motion:** Show subtle card rotation and directional stamp badges (`Like` / `Pass`) during drag. When `useReducedMotion()` is enabled, transition via clean fade instead of horizontal fly-out.
- **Compact deck card footer:** In deck mode (`variant="deck"`), keep **Hide** (secondary), **Share**, and **Remix** in the card dock while placing primary deck controls (**Undo**, **Pass**, **Next**, **Like**) in a thumb-friendly action bar directly below the stack.
- **Ambient aura:** In deck mode, update the page's ambient radial gradient directly from the active top card's `[style.color, tone.color]`.

### 3. View Mode Default & Switching (`useDeckViewMode`)

- Do **not** rely on `useIsMobile` (which initializes to `false` and checks viewport width rather than touch capability, causing a first-paint scroll→deck flash).
- Resolve synchronously on initial render:
  1. Read `"occasionViewMode"` (`"deck" | "scroll"`) from `localStorage` (essential UI preference, like `theme`, retained regardless of analytics consent).
  2. If unset, default via `window.matchMedia("(pointer: coarse)").matches ? "deck" : "scroll"`.
- Show a compact **Deck / Scroll** segmented toggle whenever an occasion is active.
- Preserve the active question and loaded deck order when toggling between Deck and Scroll.

### 4. End-of-Deck Experience & Ordering

- Display subtle deck progress (`4 of 24`) above the stack.
- Skip `compareByTextLength` sorting on Occasion decks so early swipe metrics are not biased toward shorter questions.
- Never auto-spill the end of a finite Occasion deck into AI generation. Render a **Deck Recap Card** showing:
  - How many questions were saved in this run (with a quick link to `/liked`)
  - **Shuffle again** (clears local run `seen` set and starts a fresh `deckRunId`)
  - **Pick another occasion** quick actions + secondary **Browse every question** button

### 5. Data Model & Pruning Safety (Convex)

#### Table: `questionInteractions` (`convex/schema.ts`)

Append-only log isolated from `analytics` and `userQuestions`. Writing to `questionInteractions` never changes the legacy pruning inputs (`likeRate`, `averageViewDuration`, `hiddenRate` in `convex/admin/pruning.ts`). Deck mode still sends the legacy `seen`, `liked` and `hidden` analytics events listed in the table above, so swipe traffic does reach those metrics through that path:

```ts
questionInteractions: defineTable({
  eventId: v.string(),                           // client UUID for idempotency
  userId: v.optional(v.id("users")),             // resolved server-side when signed in
  sessionId: v.optional(v.string()),             // signed-out only (when consented)
  deckRunId: v.string(),                         // groups one run/replay of a deck
  questionId: v.id("questions"),
  // Snapshotted server-side from the question doc so taxonomy changes don't break history:
  styleId: v.optional(v.id("styles")),
  toneId: v.optional(v.id("tones")),
  topicId: v.optional(v.id("topics")),
  surface: v.union(v.literal("occasion"), v.literal("feed")),
  occasionSlug: v.optional(v.string()),
  uiMode: v.union(v.literal("deck"), v.literal("scroll")),
  inputMethod: v.union(
    v.literal("gesture"),
    v.literal("button"),
    v.literal("keyboard"),
    v.literal("system"),
  ),
  action: v.union(
    v.literal("impression"),
    v.literal("like"),
    v.literal("unlike"),
    v.literal("pass"),
    v.literal("next"),
    v.literal("hide"),
    v.literal("share"),
    v.literal("undo"),
  ),
  position: v.number(),
  dwellMs: v.optional(v.number()),               // bounded 0..600_000 server-side
  reversesEventId: v.optional(v.string()),       // set when action === "undo"
  deckSize: v.optional(v.number()),              // total known when this card appeared
  isReplay: v.optional(v.boolean()),              // explicit shuffle from the end panel
  createdAt: v.number(),
})
  .index("by_eventId", ["eventId"])
  .index("by_userId_createdAt", ["userId", "createdAt"])
  .index("by_sessionId_createdAt", ["sessionId", "createdAt"])
  .index("by_deckRunId_position", ["deckRunId", "position"])
  .index("by_questionId_action", ["questionId", "action"]),
```

#### Privacy, Consent, and Deletion
- **Mutation:** `convex/core/interactions.ts` → `recordQuestionInteraction`
  - Verifies `canReadQuestion` before writing.
  - Deduplicates via `by_eventId`.
  - Bounds `dwellMs` to `[0, 600_000]` and snapshots `styleId`, `toneId`, `topicId` from the question record.
  - Signed-in callers store `userId` (never `sessionId`). Signed-out callers only log when consented (`hasConsented`), storing `sessionId` (length ≤ 64).
- **Account deletion (`convex/internal/userDeletion.ts`):** Delete the user's `questionInteractions` rows in pages via `by_userId_createdAt` before removing the `users` doc.
- **Scroll-mode parity:** Also emit `questionInteractions` events with `uiMode: "scroll"` for Occasion scroll impressions, likes, hides, and shares so Deck vs. Scroll can be compared cleanly.

### 6. Frontend Architecture

```text
                      useQuestionQueue(source)
          (items, cursor, history, prefetch, advance, undo)
                                │
          ┌─────────────────────┴─────────────────────┐
          │                                           │
   QuestionQueueSource                         Presentation
   ├─ createOccasionQueueSource (Phase 1)      ├─ SwipeDeck (Phase 1, Occasions)
   └─ createFeedQueueSource (Phase 3)          │    ├─ SwipeCardShell (outer x-drag)
                                               │    ├─ ModernQuestionCard (top 2–3 pre-mounted)
                                               │    ├─ DeckActionBar (Undo / Pass / Next / Like)
                                               │    └─ DeckRecapCard (end-of-deck)
                                               └─ InfiniteScrollPage list (unchanged for now)
```

Key modules:
- `src/hooks/useDeckViewMode.ts` — synchronous touch-first default + persisted toggle.
- `src/hooks/useQuestionQueue.ts` — headless queue/cursor/history/prefetch state machine with `QuestionQueueSource`.
- `src/components/swipe-deck/` — `SwipeDeck.tsx`, `SwipeCardShell.tsx`, `DeckActionBar.tsx`, `DeckRecapCard.tsx`, `DeckViewToggle.tsx`.
- `src/components/modern-question-card/modern-question-card.tsx` — optional `variant="deck"` and `onDragLockChange` props.
- `src/pages/InfiniteScrollPage.tsx` — mounts the toggle + `<SwipeDeck />` when an occasion is active and view mode is `"deck"`, leaving the main infinite-scroll feed untouched.

---

## Phase 2 — Feed curation

### What changes for the reader

A like or share can affect the next main-feed batch. Already loaded cards stay in place. Occasion decks keep their hand-picked membership and shuffle. Explicit filters, topic takeovers, hidden cards, hidden styles and tones, and retired questions still determine eligibility before ranking.

The feed also records impressions, likes, unlikes, shares, hides, and hide reversals in Scroll mode. Signed-in requests resolve the account from Convex auth. Signed-out readers only send a local session ID for curation with analytics consent. Signing in switches to account history without joining it to the browser's event log.

### Profile and scoring

`convex/lib/feedCuration.ts` computes the profile on demand from the latest 300 indexed interactions for one reader. This keeps the work bounded. Old activity rolls off, Undo takes effect on the next read, and deleting the account's log removes the profile. There is no separate backfill or permanent copy.

| Signal | Initial weight |
| --- | --- |
| Like | +1 per question. Unlike or Hide cancels a preceding Like. |
| Share | +1.2 per question |
| Pass | −0.2 within the Occasion only |
| Next | 0 to +0.08 based on dwell, capped at 15 seconds |
| Impression | No vote. The latest three feed impressions inform diversity. |
| Undo | Removes the matching decision in the same reader, run, mode, context, question and position |
| Hide | The current hidden list excludes the question until the reader unhides it |

Occasion positives contribute 35% of their weight to the main feed. Separate Occasion profiles retain the local signal. Dwell alone cannot enable ranking. Each attribute's accumulated weight is smoothed with `weight / (2 + abs(weight))`. These are initial settings for evaluation.

- The library ranks the full eligible candidate pool before the batch is sliced. It prefers questions outside the seven-day recency window. Each scored pick adds style, tone and topic affinities, with a repeat penalty of `0.36 / distance` per shared attribute over the previous three cards. Three of ten slots draw randomly from the remaining pool. Five-card top-ups use one or two random slots.
- The first page preserves ranked order. Readers without an explicit signal keep the shuffled selection and shortest-first opening.
- AI draws unanchored styles and tones from visible active versions. Each option keeps at least 30% of its uniform probability. The rest is weighted by affinity across versions sharing a slug. Prompts receive no liked wording. Newsletter selection stays uniform.

### Rollout and measurement

Set the Convex environment variable `FEED_CURATION_ENABLED=false` to disable ranking and AI weighting together while continuing to collect events. By default both are enabled for readers with an eligible signal.

Run `npx convex run core/interactions:occasionMetrics '{}'` for an internal aggregate report over the most recent 2,000 interactions. It separates Deck and Scroll and reports impressions, net likes per 100 impressions, undo rate, median dwell by action, completion and explicit replays. Reversed decisions do not count toward likes, dwell or completion. Rates without a denominator are null. Only runs with a known size and a first-card impression enter the completion denominator. Deck completion requires a decision on the last card. Scroll completion means the last card was centered.

The initial development sample of 31 events across six runs was sufficient to check instrumentation only. The old events lack deck size, so earlier completion rates are unknown. Recheck after collecting more runs before drawing conclusions about engagement. Device defaults and self-selection also affect comparisons between the modes.

---

## Phase 3: Optional Main-Feed Swipe

Reuse `useQuestionQueue` + `<SwipeDeck />` with a `createFeedQueueSource` backed by the DB + AI pipeline:
- Make prefetch **consumption-rate aware** (a fixed 5-card buffer only hides a ~12s Opus 5.5 batch if users average ≥2.4s/card).
- Keep the buffer DB-first with AI batches appended to the tail, and surface `GenerationTrace` as a bottom-of-deck card only if a fast swiper catches up to the queue tail.
