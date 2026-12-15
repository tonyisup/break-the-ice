import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import type { Doc, Id } from "../../../convex/_generated/dataModel";
import type { OccasionSummary } from "@/config/occasions";
import { SwipeDeck, type SwipeInteractionPayload } from "./SwipeDeck";
import type { QuestionQueueSource } from "@/hooks/useQuestionQueue";

vi.mock("convex/react", () => ({
  useQuery: () => undefined,
  useConvexAuth: () => ({ isAuthenticated: false, isLoading: false }),
}));

vi.mock("@/hooks/useStorageContext", () => ({
  useStorageContext: () => ({
    likedQuestions: [],
    likedLimit: 100,
    storageLimitBehavior: "block",
    hiddenQuestions: [],
    hiddenLimit: 100,
  }),
}));

vi.mock("sonner", () => ({
  toast: {
    info: vi.fn(),
    success: vi.fn(),
    error: vi.fn(),
  },
}));

const firstDate: OccasionSummary = {
  slug: "first-date",
  name: "First Date",
  shortName: "First date",
  tagline: "Skip the interview.",
  accentColor: "#E11D48",
  icon: "sparkles",
  preview: "Q1?",
};

const roadTrip: OccasionSummary = {
  slug: "road-trip",
  name: "Road Trip",
  shortName: "Road trip",
  tagline: "Pass the miles.",
  accentColor: "#0EA5E9",
  icon: "car",
  preview: "Q2?",
};

function makeQuestion(id: string, text: string): Doc<"questions"> {
  return {
    _id: id as Id<"questions">,
    _creationTime: 1,
    text,
    totalLikes: 0,
    totalShows: 0,
    averageViewDuration: 0,
    status: "public",
  };
}

function renderDeck(overrides: Partial<Parameters<typeof SwipeDeck>[0]> = {}) {
  const questions = [makeQuestion("q1", "First question?"), makeQuestion("q2", "Second question?")];
  const loadMore = vi.fn<QuestionQueueSource["loadMore"]>().mockResolvedValue({
    questions,
    hasMore: false,
    remaining: 0,
  });
  const onLikeQuestion = vi.fn();
  const onUnlikeQuestion = vi.fn();
  const onHideQuestion = vi.fn();
  const onUnhideQuestion = vi.fn();
  const onRecordInteraction = vi.fn<(payload: SwipeInteractionPayload) => void>();
  const onRecordSeen = vi.fn();
  const onSelectOccasion = vi.fn();

  const element = (extra: Partial<Parameters<typeof SwipeDeck>[0]> = {}) => (
    <MemoryRouter>
      <SwipeDeck
        occasion={firstDate}
        otherOccasions={[firstDate, roadTrip]}
        source={{ sourceId: "occasion:first-date", loadMore }}
        stylesMap={new Map()}
        tonesMap={new Map()}
        topicsMap={new Map()}
        likedQuestions={[]}
        hiddenQuestions={[]}
        likedLimit={100}
        hiddenLimit={100}
        storageLimitBehavior="block"
        onLikeQuestion={onLikeQuestion}
        onUnlikeQuestion={onUnlikeQuestion}
        onHideQuestion={onHideQuestion}
        onUnhideQuestion={onUnhideQuestion}
        onHideStyle={vi.fn()}
        onHideTone={vi.fn()}
        onAnchorItem={vi.fn()}
        onSelectOccasion={onSelectOccasion}
        onRecordInteraction={onRecordInteraction}
        onRecordSeen={onRecordSeen}
        {...overrides}
        {...extra}
      />
    </MemoryRouter>
  );
  const utils = render(element());

  return {
    ...utils,
    rerenderWith: (extra: Partial<Parameters<typeof SwipeDeck>[0]>) => utils.rerender(element(extra)),
    loadMore,
    onLikeQuestion,
    onUnlikeQuestion,
    onHideQuestion,
    onUnhideQuestion,
    onRecordInteraction,
    onRecordSeen,
    onSelectOccasion,
  };
}

describe("SwipeDeck", () => {
  it("waits for the tab to become visible before counting a card", async () => {
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    try {
      const ctx = renderDeck();
      await screen.findByTestId("deck-progress");
      expect(ctx.onRecordInteraction).not.toHaveBeenCalled();
      hidden.mockReturnValue(false);
      fireEvent(document, new Event("visibilitychange"));
      expect(ctx.onRecordInteraction).toHaveBeenCalledTimes(1);
    } finally {
      hidden.mockRestore();
    }
  });

  it("undoes a replacement hide without logging a second like on a saved question", async () => {
    const ctx = renderDeck({
      likedQuestions: ["q1" as Id<"questions">],
      hiddenLimit: 1, hiddenQuestions: ["old" as Id<"questions">], storageLimitBehavior: "replace",
    });
    fireEvent.click(await screen.findByRole("button", { name: "Hide question" }));
    fireEvent.keyDown(window, { key: "z" });
    expect(ctx.onUnhideQuestion).toHaveBeenCalledWith("q1", "old", 0);
    expect(ctx.onLikeQuestion).not.toHaveBeenCalled();
  });

  it("remembers the oldest save when Undo reverses a replacement", async () => {
    const ctx = renderDeck({
      likedLimit: 1, likedQuestions: ["old" as Id<"questions">], storageLimitBehavior: "replace",
    });
    fireEvent.click(await screen.findByRole("button", { name: "Like question" }));
    fireEvent.keyDown(window, { key: "z" });
    expect(ctx.onUnlikeQuestion).toHaveBeenCalledWith("q1", "old");
  });

  it("promotes the existing card in the same stack while the outgoing card is inert", async () => {
    renderDeck();
    const first = await screen.findByText("First question?");
    const second = screen.getByText("Second question?");
    expect(second.closest("[inert]")).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Pass question" }));
    expect(second.isConnected).toBe(true);
    expect(second.closest("[inert]")).toBeNull();
    expect(first.isConnected).toBe(true);
    expect(first.closest("[inert]")).not.toBeNull();
    expect(screen.getAllByRole("button", { name: "Hide question" })).toHaveLength(1);

    // Advancing again during the first exit must not redirect or strand either card.
    fireEvent.click(screen.getByRole("button", { name: "Next question" }));
    expect(screen.getByText("That's the whole First Date deck")).toBeInTheDocument();
    expect(second.isConnected).toBe(true);
    expect(second.closest("[inert]")).not.toBeNull();
    await waitFor(() => expect(second.isConnected).toBe(false));
    expect(first.isConnected).toBe(false);
  });

  it("logs the visible card's impression once logging becomes possible, not before", async () => {
    const ctx = renderDeck({ canRecordInteractions: false });
    await waitFor(() => expect(screen.getByTestId("deck-progress")).toHaveTextContent("Card 1 of 2"));
    expect(ctx.onRecordInteraction).not.toHaveBeenCalled();

    ctx.rerenderWith({ canRecordInteractions: true });
    await waitFor(() => expect(ctx.onRecordInteraction).toHaveBeenCalledTimes(1));
    expect(ctx.onRecordInteraction).toHaveBeenCalledWith(
      expect.objectContaining({ questionId: "q1", action: "impression", position: 0 }),
    );
  });

  it("ignores a shortcut another control already handled", async () => {
    const ctx = renderDeck();
    await waitFor(() => expect(screen.getByTestId("deck-progress")).toHaveTextContent("Card 1 of 2"));
    const event = new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true });
    event.preventDefault();
    act(() => { window.dispatchEvent(event); });
    expect(ctx.onLikeQuestion).not.toHaveBeenCalled();
    expect(screen.getByTestId("deck-progress")).toHaveTextContent("Card 1 of 2");
  });

  it("logs impression only for the active card, keeps pass separate from hide, and supports undo with reversesEventId", async () => {
    const ctx = renderDeck();

    await waitFor(() => expect(screen.getByTestId("deck-progress")).toHaveTextContent("Card 1 of 2"));

    // Only q1 (active top card) should emit an impression, not q2 pre-mounted behind it.
    expect(ctx.onRecordInteraction).toHaveBeenCalledTimes(1);
    expect(ctx.onRecordInteraction).toHaveBeenCalledWith(
      expect.objectContaining({
        questionId: "q1",
        action: "impression",
        deckSize: 2,
        inputMethod: "system",
        position: 0,
      }),
    );

    // Pass q1 -> advances to q2, never calls onHideQuestion
    fireEvent.click(screen.getByRole("button", { name: "Pass question" }));
    await waitFor(() => expect(screen.getByTestId("deck-progress")).toHaveTextContent("Card 2 of 2"));
    expect(ctx.onHideQuestion).not.toHaveBeenCalled();

    const passCall = ctx.onRecordInteraction.mock.calls.find(([p]) => p.action === "pass")?.[0];
    expect(passCall).toMatchObject({
      questionId: "q1",
      action: "pass",
      inputMethod: "button",
      position: 0,
    });

    // Undo restores q1 and links reversesEventId to the pass event
    fireEvent.click(screen.getByRole("button", { name: "Undo last card" }));
    await waitFor(() => expect(screen.getByTestId("deck-progress")).toHaveTextContent("Card 1 of 2"));
    const undoCall = ctx.onRecordInteraction.mock.calls.find(([p]) => p.action === "undo")?.[0];
    expect(undoCall).toMatchObject({
      questionId: "q1",
      action: "undo",
      reversesEventId: passCall?.eventId,
      position: 0,
    });
  });

  it("blocks Like before advancing when the like limit is reached", async () => {
    const ctx = renderDeck({
      likedQuestions: ["existing-1" as Id<"questions">],
      likedLimit: 1,
      storageLimitBehavior: "block",
    });

    await waitFor(() => expect(screen.getByTestId("deck-progress")).toHaveTextContent("Card 1 of 2"));
    fireEvent.click(screen.getByRole("button", { name: "Like question" }));

    expect(ctx.onLikeQuestion).not.toHaveBeenCalled();
    expect(screen.getByTestId("deck-progress")).toHaveTextContent("Card 1 of 2");
    expect(ctx.onRecordInteraction.mock.calls.some(([p]) => p.action === "like")).toBe(false);
  });

  it("supports keyboard shortcuts, neutral Next, and shows the end-of-deck recap with saved count", async () => {
    const ctx = renderDeck();

    await waitFor(() => expect(screen.getByTestId("deck-progress")).toHaveTextContent("Card 1 of 2"));

    // ArrowRight likes q1
    fireEvent.keyDown(window, { key: "ArrowRight" });
    await waitFor(() => expect(screen.getByTestId("deck-progress")).toHaveTextContent("Card 2 of 2"));
    expect(ctx.onLikeQuestion).toHaveBeenCalledWith("q1");

    // Space triggers neutral Next on q2 -> finishes deck
    fireEvent.keyDown(window, { key: " " });
    await waitFor(() =>
      expect(screen.getByText("That's the whole First Date deck")).toBeInTheDocument(),
    );
    expect(screen.getByText("Saved 1 question this round")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Review liked" })).toHaveAttribute("href", "/liked");
    expect(screen.getByRole("button", { name: "Road trip" })).toBeInTheDocument();

    const nextCall = ctx.onRecordInteraction.mock.calls.find(([p]) => p.action === "next")?.[0];
    expect(nextCall).toMatchObject({
      questionId: "q2",
      action: "next",
      inputMethod: "keyboard",
      position: 1,
    });
  });

  it("identifies an explicit replay with a fresh run and the deck size", async () => {
    const ctx = renderDeck();
    await screen.findByTestId("deck-progress");
    const original = ctx.onRecordInteraction.mock.calls[0][0];
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    fireEvent.click(await screen.findByRole("button", { name: "Shuffle again" }));
    await waitFor(() => expect(ctx.onRecordInteraction).toHaveBeenCalledWith(
      expect.objectContaining({ action: "impression", isReplay: true, position: 0, deckSize: 2 }),
    ));
    expect(ctx.onRecordInteraction.mock.calls.at(-1)?.[0].deckRunId).not.toBe(original.deckRunId);
  });

  it("reverses a newly added like when Undoing a Like step", async () => {
    const ctx = renderDeck();

    await waitFor(() => expect(screen.getByTestId("deck-progress")).toHaveTextContent("Card 1 of 2"));
    fireEvent.click(screen.getByRole("button", { name: "Like question" }));
    await waitFor(() => expect(screen.getByTestId("deck-progress")).toHaveTextContent("Card 2 of 2"));
    expect(ctx.onLikeQuestion).toHaveBeenCalledWith("q1");

    fireEvent.keyDown(window, { key: "z" });
    await waitFor(() => expect(screen.getByTestId("deck-progress")).toHaveTextContent("Card 1 of 2"));
    expect(ctx.onUnlikeQuestion).toHaveBeenCalledWith("q1", undefined);
  });
});
