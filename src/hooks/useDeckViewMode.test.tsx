import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  OCCASION_VIEW_MODE_STORAGE_KEY,
  resolveInitialDeckViewMode,
  useDeckViewMode,
} from "./useDeckViewMode";

function mockCoarsePointer(matches: boolean) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: query === "(pointer: coarse)" ? matches : false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

describe("useDeckViewMode", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    window.localStorage.clear();
  });

  it("defaults synchronously to deck on touch-first (coarse pointer) devices", () => {
    mockCoarsePointer(true);
    expect(resolveInitialDeckViewMode()).toBe("deck");

    const { result } = renderHook(() => useDeckViewMode());
    expect(result.current.mode).toBe("deck");
    expect(result.current.isDeck).toBe(true);
  });

  it("defaults synchronously to scroll on fine-pointer desktop devices", () => {
    mockCoarsePointer(false);
    expect(resolveInitialDeckViewMode()).toBe("scroll");

    const { result } = renderHook(() => useDeckViewMode());
    expect(result.current.mode).toBe("scroll");
    expect(result.current.isDeck).toBe(false);
  });

  it("honors and persists an explicit user choice over the pointer default", () => {
    mockCoarsePointer(false);
    window.localStorage.setItem(OCCASION_VIEW_MODE_STORAGE_KEY, "deck");

    const { result } = renderHook(() => useDeckViewMode());
    expect(result.current.mode).toBe("deck");

    act(() => {
      result.current.setMode("scroll");
    });
    expect(result.current.mode).toBe("scroll");
    expect(window.localStorage.getItem(OCCASION_VIEW_MODE_STORAGE_KEY)).toBe("scroll");
  });
});
