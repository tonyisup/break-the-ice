import { Link } from "react-router-dom";
import { Heart, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { OccasionIcon } from "@/components/OccasionIcon";
import type { OccasionSummary } from "@/config/occasions";

export interface DeckRecapCardProps {
  occasion: OccasionSummary;
  otherOccasions: readonly OccasionSummary[];
  seenCount: number;
  savedCount: number;
  canUndo: boolean;
  onUndo: () => void;
  onReplay: () => void;
  onSelectOccasion: (occasion: OccasionSummary | null) => void;
}

export function DeckRecapCard({
  occasion,
  otherOccasions,
  seenCount,
  savedCount,
  canUndo,
  onUndo,
  onReplay,
  onSelectOccasion,
}: DeckRecapCardProps) {
  const suggestions = otherOccasions
    .filter((other) => other.slug !== occasion.slug)
    .slice(0, 4);

  return (
    <div className="deck-card mx-auto flex w-full max-w-md flex-col items-center justify-center space-y-5 overflow-hidden px-6 py-10 text-center">
      <div
        className="flex h-14 w-14 items-center justify-center rounded-2xl bg-muted"
        style={{ color: occasion.accentColor }}
      >
        <OccasionIcon name={occasion.icon} className="h-7 w-7" aria-hidden="true" />
      </div>

      <div className="space-y-1.5">
        <h3 className="text-xl font-bold tracking-[-0.02em] text-card-foreground">
          {seenCount > 0
            ? `That's the whole ${occasion.name} deck`
            : `Nothing left in the ${occasion.name} deck`}
        </h3>
        <p className="mx-auto max-w-sm text-sm leading-relaxed text-muted-foreground">
          {seenCount > 0
            ? "Shuffle it for another round, pick another occasion, or browse every question."
            : "You've hidden every card in this deck. Pick another occasion or browse every question."}
        </p>
      </div>

      {savedCount > 0 && (
        <div className="flex items-center gap-2 rounded-full border border-rose-500/30 bg-rose-500/10 px-4 py-1.5 text-xs font-semibold text-rose-700 dark:text-rose-300">
          <Heart className="size-3.5 fill-current" aria-hidden="true" />
          <span>
            Saved {savedCount} {savedCount === 1 ? "question" : "questions"} this round
          </span>
          <Link
            to="/liked"
            className="ml-1 underline underline-offset-4 hover:text-rose-900 dark:hover:text-rose-100"
          >
            Review liked
          </Link>
        </div>
      )}

      <div className="flex flex-wrap justify-center gap-2.5">
        {seenCount > 0 && (
          <Button
            className="min-h-11 rounded-full px-6 font-semibold"
            onClick={onReplay}
          >
            Shuffle again
          </Button>
        )}
        {canUndo && (
          <Button
            variant="outline"
            className="min-h-11 rounded-full bg-card px-5 font-semibold"
            onClick={onUndo}
          >
            <RotateCcw className="mr-1.5 size-4" aria-hidden="true" />
            Undo last
          </Button>
        )}
        <Button
          variant="outline"
          className="min-h-11 rounded-full bg-card px-6 font-semibold"
          onClick={() => onSelectOccasion(null)}
        >
          Browse every question
        </Button>
      </div>

      {suggestions.length > 0 && (
        <div className="w-full space-y-2.5 border-t border-border/70 pt-5">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Try another occasion
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            {suggestions.map((other) => (
              <button
                key={other.slug}
                type="button"
                onClick={() => onSelectOccasion(other)}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-border/80 bg-card px-3.5 py-1.5 text-xs font-semibold text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <OccasionIcon
                  name={other.icon}
                  className="size-3.5 shrink-0"
                  style={{ color: other.accentColor }}
                  aria-hidden="true"
                />
                <span>{other.shortName}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
