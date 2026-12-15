import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { ConvexError } from "convex/values";
import OccasionEditorPage from "./page";

vi.mock("convex/react", () => ({ useQuery: vi.fn(), useMutation: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@convex/_generated/api", () => ({
  api: {
    admin: {
      occasions: {
        saveSpanish: "saveSpanish",
        getOccasionAdmin: "getOccasionAdmin",
        listPickableQuestions: "listPickableQuestions",
        setOccasionStatus: "setOccasionStatus",
        deleteOccasion: "deleteOccasion",
        updateOccasion: "updateOccasion",
        reorderOccasionSamples: "reorderOccasionSamples",
        setOccasionSample: "setOccasionSample",
        removeOccasionQuestions: "removeOccasionQuestions",
        addOccasionQuestions: "addOccasionQuestions",
      },
    },
  },
}));

const label = (name: string) => ({ name, color: "#123456" });
const deckQuestion = (id: string, text: string, extra: Record<string, unknown> = {}) => ({
  _id: id, text, status: "public", isPublic: true, isSample: false, totalLikes: 3, totalShows: 10,
  style: label("Open Ended"), tone: label("Playful"), topic: null, ...extra,
});

const draft = {
  _id: "o1",
  slug: "first-date",
  name: "First Date",
  shortName: "First date",
  tagline: "",
  seoTitle: "",
  seoDescription: "",
  heroHeading: "",
  heroCopy: "",
  accentColor: "#E11D48",
  icon: "sparkles",
  tips: [],
  status: "draft",
  questionIds: ["q1", "q2"],
  sampleQuestionIds: ["q1"],
  questions: [
    deckQuestion("q1", "What's your harmless hill?", { isSample: true }),
    deckQuestion("q2", "Retired question?", { status: "pruned", isPublic: false }),
  ],
  publishBlockers: ["Add a tagline."],
};

const library = {
  truncated: false,
  questions: [
    { _id: "q1", text: "What's your harmless hill?", totalLikes: 3, totalShows: 10, style: null, tone: label("Playful"), topic: null },
    { _id: "q3", text: "Coffee or tea?", totalLikes: 0, totalShows: 0, style: null, tone: label("Cozy"), topic: null },
    { _id: "q4", text: "Mountains or beach?", totalLikes: 0, totalShows: 0, style: null, tone: label("Playful"), topic: null },
  ],
};

describe("admin occasion editor", () => {
  const mutations: Record<string, ReturnType<typeof vi.fn>> = {};

  beforeEach(() => {
    vi.clearAllMocks();
    for (const name of [
      "saveSpanish", "setOccasionStatus", "deleteOccasion", "updateOccasion", "reorderOccasionSamples",
      "setOccasionSample", "removeOccasionQuestions", "addOccasionQuestions",
    ]) {
      mutations[name] = vi.fn().mockResolvedValue(name === "addOccasionQuestions" ? { added: 2, skipped: 0 } : null);
    }
    vi.mocked(useQuery).mockImplementation(((name: string, args: unknown) => {
      if (name === "getOccasionAdmin") return draft;
      if (name === "listPickableQuestions") return args === "skip" ? undefined : library;
      return undefined;
    }) as never);
    vi.mocked(useMutation).mockImplementation(((name: string) => mutations[name]) as never);
  });

  const editor = () => (
    <MemoryRouter initialEntries={["/admin/occasions/o1"]}>
      <Routes>
        <Route path="/admin/occasions/:occasionId" element={<OccasionEditorPage />} />
      </Routes>
    </MemoryRouter>
  );
  const renderEditor = () => render(editor());

  it("refreshes changed English only on request and preserves the Spanish draft for review", async () => {
    const view = renderEditor();
    fireEvent.click(screen.getByRole("button", { name: "Add Spanish" }));
    const dialog = within(screen.getByRole("dialog"));
    const text = "¿Qué defenderías a toda costa?";
    fireEvent.change(dialog.getByLabelText("Español"), { target: { value: text } });
    const sourceText = "Which small thing would you defend?";
    vi.mocked(useQuery).mockReturnValue({ ...draft, questions: [{ ...draft.questions[0], text: sourceText }] });
    view.rerender(editor());
    expect(dialog.getByText(draft.questions[0].text)).toBeInTheDocument();
    expect(dialog.getByRole("button", { name: "Publish Spanish" })).toBeDisabled();
    expect(dialog.getByRole("button", { name: "Save draft" })).toBeDisabled();
    fireEvent.click(dialog.getByRole("button", { name: "Refresh English" }));
    expect(dialog.getByText(sourceText)).toBeInTheDocument();
    expect(dialog.getByLabelText("Español")).toHaveValue(text);
    expect(mutations.saveSpanish).not.toHaveBeenCalled();
    fireEvent.click(dialog.getByRole("button", { name: "Publish Spanish" }));
    await waitFor(() => expect(mutations.saveSpanish).toHaveBeenCalledWith({
      id: "o1", questionId: "q1", sourceText, text, published: true,
    }));
  });

  it("lets the editor clear the review filter after the last public question leaves", () => {
    const view = renderEditor();
    fireEvent.click(screen.getByLabelText(/Needs Spanish review/));
    vi.mocked(useQuery).mockReturnValue({
      ...draft, questionIds: ["q2"], sampleQuestionIds: [], questions: [draft.questions[1]],
    });
    view.rerender(editor());
    fireEvent.click(screen.getByLabelText(/Needs Spanish review/));
    expect(screen.getByText("Retired question?")).toBeInTheDocument();
  });

  it("publishes Spanish against the exact English shown to the editor", async () => {
    renderEditor();
    fireEvent.click(screen.getByRole("button", { name: "Add Spanish" }));
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByText(draft.questions[0].text)).toBeInTheDocument();
    const publish = dialog.getByRole("button", { name: "Publish Spanish" });
    expect(publish).toBeDisabled();
    fireEvent.change(dialog.getByLabelText("Español"), { target: { value: " ¿Qué defenderías a toda costa? " } });
    fireEvent.click(publish);
    await waitFor(() => expect(mutations.saveSpanish).toHaveBeenCalledWith({
      id: "o1", questionId: "q1", sourceText: draft.questions[0].text,
      text: "¿Qué defenderías a toda costa?", published: true,
    }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("won't publish a draft until its blockers are fixed, and says what they are", () => {
    renderEditor();
    expect(screen.getByRole("button", { name: "Publish" })).toBeDisabled();
    expect(screen.getByRole("status")).toHaveTextContent("Before publishing: Add a tagline.");
  });

  it("saves edited copy and shows the server's refusal in its own words", async () => {
    mutations.updateOccasion.mockRejectedValueOnce(new ConvexError("Tagline is longer than 160 characters."));
    renderEditor();
    const save = screen.getByRole("button", { name: "Save copy" });
    expect(save).toBeDisabled();

    fireEvent.change(screen.getByLabelText(/^Tagline/), { target: { value: "Skip the interview." } });
    fireEvent.click(screen.getByRole("button", { name: "Save copy" }));

    await waitFor(() =>
      expect(mutations.updateOccasion).toHaveBeenCalledWith(expect.objectContaining({ id: "o1", tagline: "Skip the interview." })),
    );
    expect(toast.error).toHaveBeenCalledWith("Tagline is longer than 160 characters.");
  });

  it("marks questions that aren't public and stars or removes deck questions", () => {
    renderEditor();
    expect(screen.getByText("Not public (pruned)")).toBeInTheDocument();
    // A question that isn't public can't become a sample card.
    expect(screen.getByRole("button", { name: 'Star "Retired question?" as a sample card' })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: `Unstar "What's your harmless hill?" as a sample card` }));
    expect(mutations.setOccasionSample).toHaveBeenCalledWith({ id: "o1", questionId: "q1", isSample: false });

    fireEvent.click(screen.getByRole("button", { name: 'Remove "Retired question?" from the deck' }));
    expect(mutations.removeOccasionQuestions).toHaveBeenCalledWith({ id: "o1", questionIds: ["q2"] });
  });

  it("adds questions picked from the library, hiding ones already in the deck", async () => {
    renderEditor();
    fireEvent.click(screen.getByRole("button", { name: "Add questions" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).queryByText("What's your harmless hill?")).toBeNull();

    fireEvent.change(within(dialog).getByLabelText("Tone"), { target: { value: "Playful" } });
    expect(within(dialog).queryByText("Coffee or tea?")).toBeNull();
    fireEvent.change(within(dialog).getByLabelText("Tone"), { target: { value: "" } });

    fireEvent.click(within(dialog).getByRole("button", { name: "Select all shown" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Add 2" }));

    await waitFor(() => expect(mutations.addOccasionQuestions).toHaveBeenCalledWith({ id: "o1", questionIds: ["q3", "q4"] }));
    expect(toast.success).toHaveBeenCalledWith("Added 2 questions");
  });
});
