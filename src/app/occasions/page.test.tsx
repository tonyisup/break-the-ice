import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { useQuery } from "convex/react";
import OccasionsPage from "./page";
import { getOccasionAppUrl } from "@/config/occasions";
import { OCCASION_SUMMARIES } from "./fixtures";

vi.mock("convex/react", () => ({ useQuery: vi.fn() }));
vi.mock("../../../convex/_generated/api", () => ({
  api: { core: { occasions: { listOccasions: "listOccasions" } } },
}));
const OCCASIONS = OCCASION_SUMMARIES;

vi.mock("@/hooks/useTheme", () => ({ useTheme: () => ({ theme: "light", setTheme: vi.fn() }) }));
vi.mock("@/components/PublicChrome", () => ({
  PublicHeader: () => null,
  PublicFooter: () => null,
}));

describe("OccasionsPage", () => {
  it("lists every published occasion with its preview and links to its sample page and its deck", () => {
    vi.mocked(useQuery).mockReturnValue(OCCASIONS);
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
    render(
      <MemoryRouter>
        <OccasionsPage />
      </MemoryRouter>,
    );

    const cards = screen.getAllByRole("article");
    expect(cards).toHaveLength(OCCASIONS.length);
    OCCASIONS.forEach((occasion, index) => {
      const card = within(cards[index]);
      expect(card.getByRole("link", { name: occasion.name })).toHaveAttribute(
        "href",
        `/occasions/${occasion.slug}`,
      );
      expect(card.getByRole("link", { name: /open deck/i })).toHaveAttribute(
        "href",
        getOccasionAppUrl(occasion),
      );
      expect(card.getByText(`“${occasion.preview}”`)).toBeInTheDocument();
    });
    expect(window.scrollTo).toHaveBeenCalledWith(0, 0);
  });

  it("says new decks are coming when none is published", () => {
    vi.mocked(useQuery).mockReturnValue([]);
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
    render(
      <MemoryRouter>
        <OccasionsPage />
      </MemoryRouter>,
    );
    expect(screen.queryAllByRole("article")).toHaveLength(0);
    expect(screen.getByText(/new decks are on their way/i)).toBeInTheDocument();
  });
});
