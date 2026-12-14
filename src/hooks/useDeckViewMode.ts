import { useCallback, useState } from "react";

export type OccasionViewMode = "deck" | "scroll";

export const OCCASION_VIEW_MODE_STORAGE_KEY = "occasionViewMode";

function isOccasionViewMode(value: string | null): value is OccasionViewMode {
  return value === "deck" || value === "scroll";
}

/**
 * Resolve the initial Occasion view mode synchronously so touch devices never
 * flash the scroll feed before switching to the swipe deck.
 *
 * Stored as an essential UI preference (like theme), independent of analytics consent.
 */
export function resolveInitialDeckViewMode(): OccasionViewMode {
  if (typeof window === "undefined") return "scroll";
  try {
    const stored = window.localStorage.getItem(OCCASION_VIEW_MODE_STORAGE_KEY);
    if (isOccasionViewMode(stored)) return stored;
  } catch {
    // Storage unavailable; fall back to pointer capability.
  }
  try {
    if (typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches) {
      return "deck";
    }
  } catch {
    // matchMedia unavailable; fall back to scroll.
  }
  return "scroll";
}

export function useDeckViewMode() {
  const [mode, setModeState] = useState<OccasionViewMode>(() => resolveInitialDeckViewMode());

  const setMode = useCallback((next: OccasionViewMode) => {
    setModeState(next);
    try {
      window.localStorage.setItem(OCCASION_VIEW_MODE_STORAGE_KEY, next);
    } catch {
      // Ignore storage write errors (private browsing, quota).
    }
  }, []);

  return {
    mode,
    setMode,
    isDeck: mode === "deck",
  };
}
