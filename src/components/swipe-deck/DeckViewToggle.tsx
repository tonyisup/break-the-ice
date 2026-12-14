import { Layers, List } from "lucide-react";
import type { OccasionViewMode } from "@/hooks/useDeckViewMode";
import { cn } from "@/lib/utils";

export interface DeckViewToggleProps {
  mode: OccasionViewMode;
  onChange: (mode: OccasionViewMode) => void;
  className?: string;
}

export function DeckViewToggle({ mode, onChange, className }: DeckViewToggleProps) {
  return (
    <div
      role="group"
      aria-label="Deck view mode"
      className={cn(
        "inline-flex items-center rounded-full border border-border/80 bg-card/85 p-0.5 shadow-sm",
        className,
      )}
    >
      <button
        type="button"
        aria-pressed={mode === "deck"}
        onClick={() => onChange("deck")}
        className={cn(
          "inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          mode === "deck"
            ? "bg-primary text-primary-foreground shadow-sm"
            : "text-muted-foreground hover:text-foreground",
        )}
      >
        <Layers className="size-3.5" aria-hidden="true" />
        <span>Deck</span>
      </button>
      <button
        type="button"
        aria-pressed={mode === "scroll"}
        onClick={() => onChange("scroll")}
        className={cn(
          "inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          mode === "scroll"
            ? "bg-primary text-primary-foreground shadow-sm"
            : "text-muted-foreground hover:text-foreground",
        )}
      >
        <List className="size-3.5" aria-hidden="true" />
        <span>Scroll</span>
      </button>
    </div>
  );
}
