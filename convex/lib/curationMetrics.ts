import type { Doc } from "../_generated/dataModel.js";
import { effectiveEvents } from "./feedCuration.js";

type Event = Doc<"questionInteractions">;

function medianDwell(events: Event[], action: Event["action"]) {
  const times = events.filter(e => e.action === action && e.dwellMs !== undefined)
    .map(e => e.dwellMs!).sort((a, b) => a - b);
  if (!times.length) return null;
  const middle = Math.floor(times.length / 2);
  return times.length % 2 ? times[middle] : (times[middle - 1] + times[middle]) / 2;
}

export function summarizeOccasions(events: Event[]) {
  function summarize(mode: Event["uiMode"]) {
    const raw = events.filter(e => e.surface === "occasion" && e.uiMode === mode);
    const { kept, reversed } = effectiveEvents(raw);
    const run = (e: Event) => JSON.stringify([e.userId, e.sessionId, e.occasionSlug, e.deckRunId]);
    const impressions = kept.filter(e => e.action === "impression");
    const starts = impressions.filter(e => e.position === 0 && e.deckSize !== undefined);
    const measurable = new Set(starts.map(run));
    const last = new Set(impressions.filter(e => e.position + 1 === e.deckSize && measurable.has(run(e)))
      .map(e => JSON.stringify([run(e), e.position, e.questionId])));
    const finished = new Set(kept.filter(e => last.has(JSON.stringify([run(e), e.position, e.questionId])) &&
      (mode === "scroll" || ["like", "pass", "next", "hide"].includes(e.action))).map(run));
    const decisions = raw.filter(e => ["like", "pass", "next", "hide"].includes(e.action));
    const liked = new Set<string>();
    for (const e of [...kept].reverse()) {
      const card = JSON.stringify([run(e), e.questionId]);
      if (e.action === "like") liked.add(card);
      if (e.action === "unlike" || e.action === "hide") liked.delete(card);
    }
    return {
      runs: new Set(impressions.map(run)).size,
      impressions: impressions.length,
      likesPer100: impressions.length ? 100 * liked.size / impressions.length : null,
      undoRate: decisions.length ? reversed.size / decisions.length : null,
      measurableRuns: measurable.size,
      completionRate: measurable.size ? finished.size / measurable.size : null,
      replays: new Set(impressions.filter(e => e.isReplay).map(run)).size,
      medianDwellMs: {
        like: medianDwell(kept, "like"),
        pass: medianDwell(kept, "pass"),
        next: medianDwell(kept, "next"),
        hide: medianDwell(kept, "hide"),
        share: medianDwell(kept, "share"),
      },
    };
  }
  return { sampledEvents: events.length, deck: summarize("deck"), scroll: summarize("scroll") };
}
