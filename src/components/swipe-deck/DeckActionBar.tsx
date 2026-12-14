import { ArrowRight, Heart, RotateCcw, X } from "lucide-react";
import { cn } from "@/lib/utils";

export interface DeckActionBarProps {
  canUndo: boolean;
  isCurrentLiked: boolean;
  disabled?: boolean;
  onUndo: () => void;
  onPass: () => void;
  onNext: () => void;
  onLike: () => void;
}

export function DeckActionBar({
  canUndo,
  isCurrentLiked,
  disabled = false,
  onUndo,
  onPass,
  onNext,
  onLike,
}: DeckActionBarProps) {
  return (
    <div
      role="group"
      aria-label="Card actions"
      className="mx-auto flex w-full max-w-md items-center justify-between gap-2.5 pt-2"
    >
      <button
        type="button"
        onClick={onUndo}
        disabled={disabled || !canUndo}
        aria-label="Undo last card"
        title="Undo (Z)"
        className="flex min-h-12 flex-1 flex-col items-center justify-center gap-1 rounded-2xl border border-border/80 bg-card/90 px-2 py-2 text-muted-foreground shadow-sm transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40"
      >
        <RotateCcw className="size-5" aria-hidden="true" />
        <span className="text-[11px] font-semibold leading-none">Undo</span>
      </button>

      <button
        type="button"
        onClick={onPass}
        disabled={disabled}
        aria-label="Pass question"
        title="Pass (Left arrow)"
        className="flex min-h-12 flex-1 flex-col items-center justify-center gap-1 rounded-2xl border border-border/80 bg-card/90 px-2 py-2 text-muted-foreground shadow-sm transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40"
      >
        <X className="size-5" aria-hidden="true" />
        <span className="text-[11px] font-semibold leading-none">Pass</span>
      </button>

      <button
        type="button"
        onClick={onNext}
        disabled={disabled}
        aria-label="Next question"
        title="Next (Space)"
        className="flex min-h-12 flex-1 flex-col items-center justify-center gap-1 rounded-2xl border border-border/80 bg-card/90 px-2 py-2 text-muted-foreground shadow-sm transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40"
      >
        <ArrowRight className="size-5" aria-hidden="true" />
        <span className="text-[11px] font-semibold leading-none">Next</span>
      </button>

      <button
        type="button"
        onClick={onLike}
        disabled={disabled}
        aria-label={isCurrentLiked ? "Keep liked and continue" : "Like question"}
        title="Like (Right arrow)"
        className={cn(
          "flex min-h-12 flex-1 flex-col items-center justify-center gap-1 rounded-2xl border px-2 py-2 shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40",
          isCurrentLiked
            ? "border-rose-500/40 bg-rose-500/12 text-rose-600 hover:bg-rose-500/20 dark:text-rose-400"
            : "border-rose-500/30 bg-card/90 text-rose-600 hover:bg-rose-500/10 dark:text-rose-400",
        )}
      >
        <Heart
          className={cn("size-5", isCurrentLiked && "fill-current")}
          aria-hidden="true"
        />
        <span className="text-[11px] font-semibold leading-none">
          {isCurrentLiked ? "Liked" : "Like"}
        </span>
      </button>
    </div>
  );
}
