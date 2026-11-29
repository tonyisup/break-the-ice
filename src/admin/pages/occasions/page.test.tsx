import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { useMutation, useQuery } from "convex/react";
import OccasionsAdminPage from "./page";

vi.mock("convex/react", () => ({ useQuery: vi.fn(), useMutation: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@convex/_generated/api", () => ({
  api: {
    admin: {
      occasions: {
        listOccasionsAdmin: "listOccasionsAdmin",
        moveOccasion: "moveOccasion",
        createOccasion: "createOccasion",
      },
    },
  },
}));

const row = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  _id: id,
  slug: name.toLowerCase().replace(/ /g, "-"),
  name,
  tagline: "",
  icon: "sparkles",
  accentColor: "#E11D48",
  status: "published",
  questionCount: 12,
  publicQuestionCount: 12,
  sampleCount: 4,
  publishBlockers: [],
  ...extra,
});

describe("admin occasions list", () => {
  const moveOccasion = vi.fn();
  const createOccasion = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    moveOccasion.mockResolvedValue(null);
    createOccasion.mockResolvedValue("new-id");
    vi.mocked(useQuery).mockReturnValue([
      row("o1", "First Date"),
      row("o2", "Road Trip", { status: "draft", publicQuestionCount: 0, questionCount: 2, sampleCount: 0, publishBlockers: ["Add a tagline."] }),
    ]);
    vi.mocked(useMutation).mockImplementation(((name: string) =>
      name === "moveOccasion" ? moveOccasion : createOccasion) as never);
  });

  const renderPage = () =>
    render(
      <MemoryRouter initialEntries={["/admin/occasions"]}>
        <Routes>
          <Route path="/admin/occasions" element={<OccasionsAdminPage />} />
          <Route path="/admin/occasions/:id" element={<p>Editor</p>} />
        </Routes>
      </MemoryRouter>,
    );

  it("lists each occasion with its status, deck size and what blocks a draft", () => {
    renderPage();
    const [first, second] = screen.getAllByRole("listitem");
    expect(within(first).getByText("Published")).toBeInTheDocument();
    expect(within(first).getByText("12 questions")).toBeInTheDocument();
    expect(within(second).getByText("Draft")).toBeInTheDocument();
    expect(within(second).getByText("0 questions (+2 not public)")).toBeInTheDocument();
    expect(within(second).getByText("To publish: Add a tagline.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Move First Date up" })).toBeDisabled();
  });

  it("flags a published occasion visitors can't see, and says why", () => {
    vi.mocked(useQuery).mockReturnValue([
      row("o1", "First Date", { sampleCount: 0, publishBlockers: ["Star at least one public question as a sample card."] }),
    ]);
    renderPage();
    expect(
      screen.getByText("Hidden from visitors: Star at least one public question as a sample card."),
    ).toBeInTheDocument();
    expect(screen.queryByText(/To publish:/)).not.toBeInTheDocument();
  });

  it("moves an occasion down the order", () => {
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Move First Date down" }));
    expect(moveOccasion).toHaveBeenCalledWith({ id: "o1", direction: "down" });
  });

  it("creates a draft with a URL name made from its name, then opens it", async () => {
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: /new occasion/i }));
    fireEvent.change(screen.getByPlaceholderText("e.g. Game Night"), { target: { value: "Game Night!" } });
    expect(screen.getByPlaceholderText("game-night")).toHaveValue("game-night");
    fireEvent.click(screen.getByRole("button", { name: "Create draft" }));

    await waitFor(() => expect(createOccasion).toHaveBeenCalledWith({ name: "Game Night!", slug: "game-night" }));
    expect(await screen.findByText("Editor")).toBeInTheDocument();
  });
});
