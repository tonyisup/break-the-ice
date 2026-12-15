import type { Doc, Id } from "../_generated/dataModel.js";
import type { QueryCtx } from "../_generated/server.js";
import { shuffleWithSeed } from "./random.js";

type Event = Doc<"questionInteractions">;
type Attributes = Pick<Event, "styleId" | "toneId" | "topicId">;
const dimensions = ["styleId", "toneId", "topicId"] as const;
const EXPLORATION = 0.3;
const HISTORY_LIMIT = 300;

// Events are ordered newest first. Never let an undo in another run, context or
// account erase a decision, even when a client supplies a known event id.
export function effectiveEvents(events: Event[]) {
  const reversed = new Set<string>();
  const byId = new Map(events.map(event => [event.eventId, event]));
  for (const undo of events) {
    if (undo.action !== "undo" || !undo.reversesEventId) continue;
    const original = byId.get(undo.reversesEventId);
    if (original && original.userId === undo.userId && original.sessionId === undo.sessionId &&
        original.questionId === undo.questionId && original.deckRunId === undo.deckRunId &&
        original.surface === undo.surface && original.occasionSlug === undo.occasionSlug &&
        original.uiMode === undo.uiMode && original.position === undo.position &&
        ["like", "hide", "pass", "next"].includes(original.action)) {
      reversed.add(original.eventId);
    }
  }
  return { reversed, kept: events.filter(e => e.action !== "undo" && !reversed.has(e.eventId)) };
}

function newProfile() {
  return {
    styleId: new Map<string, number>(),
    toneId: new Map<string, number>(),
    topicId: new Map<string, number>(),
    recent: [] as Attributes[],
    hasExplicitSignal: false,
  };
}
export type PreferenceProfile = ReturnType<typeof newProfile>;

function addSignal(profile: PreferenceProfile, event: Event, weight: number) {
  for (const key of dimensions) {
    const id = event[key];
    if (!id) continue;
    if (event.action === "like" || event.action === "share") profile.hasExplicitSignal = true;
    profile[key].set(id, (profile[key].get(id) ?? 0) + weight);
  }
}

// A reader gets one vote per question per context, even across shuffles.
// Like/unlike is a toggle. Sharing remains an independent positive signal.
export function deriveProfiles(events: Event[]) {
  const global = newProfile();
  const occasions = new Map<string, PreferenceProfile>();
  const likes = new Set<string>();
  const votes = new Set<string>();
  const shares = new Set<string>();
  const { kept } = effectiveEvents(events);
  for (const event of kept) {
    const { action, questionId, occasionSlug, surface } = event;
    if (action === "impression") {
      if (surface === "feed" && global.recent.length < 3) global.recent.push(event);
      continue;
    }
    if (action === "unlike" || action === "hide") {
      // The current hidden list is authoritative. An unhide in Settings must
      // take effect immediately, without a permanent veto from the log.
      likes.add(questionId);
      continue;
    }

    const key = JSON.stringify([surface, occasionSlug, questionId]);
    let weight = 0;
    if (action === "like") {
      if (likes.has(questionId)) continue;
      likes.add(questionId);
      weight = 1;
    } else if (action === "share") {
      if (shares.has(questionId)) continue;
      shares.add(questionId);
      weight = 1.2;
    } else if (action === "pass" || action === "next") {
      if (votes.has(key)) continue;
      votes.add(key);
      // Next alone is neutral. Cap the effect of leaving a tab open.
      weight = action === "pass" ? -0.2 : Math.min(1, (event.dwellMs ?? 0) / 15000) * 0.08;
    }
    if (!weight) continue;
    if (surface === "occasion") {
      if (!occasionSlug) continue;
      const local = occasions.get(occasionSlug) ?? newProfile();
      occasions.set(occasionSlug, local);
      addSignal(local, event, weight);
      // "Not for this occasion" says nothing about general tastes.
      if (weight > 0) addSignal(global, event, weight * 0.35);
    } else {
      addSignal(global, event, weight);
    }
  }
  return { global, occasions };
}

// Rebuild a bounded rolling profile on demand. The indexed log is the only
// persistent copy, so undo and account deletion need no asynchronous repair.
export async function userPreferenceProfile(
  ctx: QueryCtx,
  userId?: Id<"users">,
  sessionId?: string,
): Promise<PreferenceProfile | null> {
  if (process.env.FEED_CURATION_ENABLED === "false") return null;
  const query = ctx.db.query("questionInteractions");
  const history = userId
    ? query.withIndex("by_userId_createdAt", q => q.eq("userId", userId))
    : sessionId && sessionId.length <= 64
      ? query.withIndex("by_sessionId_createdAt", q => q.eq("sessionId", sessionId))
      : null;
  if (!history) return null;
  const events = await history.order("desc").take(HISTORY_LIMIT);
  const { global } = deriveProfiles(events);
  // Dwell can support a preference, but cannot switch personalization on.
  return global.hasExplicitSignal ? global : null;
}

// Shrink sparse evidence toward neutral and bound the impact of any one attribute.
function affinity(weight: number) {
  return weight / (2 + Math.abs(weight));
}

function score(profile: PreferenceProfile, question: Attributes, recent: Attributes[]) {
  let value = 0;
  for (const key of dimensions) {
    const id = question[key];
    if (!id) continue;
    value += affinity(profile[key].get(id) ?? 0);
    recent.forEach((card, index) => {
      if (card[key] === id) value -= 0.36 / (index + 1);
    });
  }
  return value;
}

export function rankFeed(
  candidates: Doc<"questions">[], profile: PreferenceProfile, count: number, seed: number, now: number,
) {
  const pool = shuffleWithSeed([...candidates], seed);
  // Keep the library's seven-day preference, including for exploration draws. `now` comes
  // from the calling action so the pool, takeovers and ranking share one cutoff.
  const cutoff = now - 7 * 86400000;
  const fresh: Doc<"questions">[] = [];
  const fallback: Doc<"questions">[] = [];
  for (const question of pool) {
    (question.lastShownAt !== undefined && question.lastShownAt >= cutoff ? fallback : fresh).push(question);
  }
  const recent = [...profile.recent];
  const result: Doc<"questions">[] = [];
  // Five-card top-ups alternate between one and two exploration draws across seeds.
  const offset = count === 5 && seed < 0.5 ? 0 : 0.5;
  // Bound greedy rescoring for oversized requests. Normal pulls are 5 or 10.
  while (result.length < Math.min(count, 50) && (fresh.length || fallback.length)) {
    const remaining = fresh.length ? fresh : fallback;
    const i = result.length;
    const explore = Math.floor((i + 1) * EXPLORATION + offset) > Math.floor(i * EXPLORATION + offset);
    let best = 0;
    if (!explore) {
      let highest = -Infinity;
      for (let j = 0; j < remaining.length; j++) {
        const value = score(profile, remaining[j], recent);
        if (value > highest) {
          best = j;
          highest = value;
        }
      }
    }
    const [picked] = remaining.splice(best, 1);
    result.push(picked);
    recent.unshift(picked);
    recent.length = Math.min(3, recent.length);
  }
  return [...result, ...fresh, ...fallback].slice(0, count);
}

// Sample active slugs only, combining evidence across their taxonomy versions.
// Every visible choice keeps at least 30% of its uniform probability.
export function sampleAttribute<T extends { slug: string }>(
  visible: T[], versions: Map<string, { _id: string }[]>, evidence: Map<string, number> | undefined, seed: number,
): T {
  if (!evidence?.size) return visible[Math.floor(seed * visible.length)];
  const weights = visible.map(({ slug }) => {
    const sum = (versions.get(slug) ?? []).reduce((total, row) => total + (evidence.get(row._id) ?? 0), 0);
    return Math.exp(2 * affinity(sum));
  });
  const total = weights.reduce((a, b) => a + b, 0);
  let cumulative = 0;
  for (let i = 0; i < visible.length; i++) {
    cumulative += EXPLORATION / visible.length + (1 - EXPLORATION) * weights[i] / total;
    if (seed < cumulative) return visible[i];
  }
  return visible[visible.length - 1];
}
