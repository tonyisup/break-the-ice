import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import SettingsPage from "./page";
import { useQuery } from "convex/react";

const mockUseAuth = vi.fn();
const mockUseStorageContext = vi.fn();
const mockUseSearchParams = vi.fn();

vi.mock("convex/react", () => ({
  useQuery: vi.fn(),
}));

vi.mock("@clerk/clerk-react", () => ({
  useAuth: () => mockUseAuth(),
}));

vi.mock("@clerk/clerk-react/experimental", () => ({
  SubscriptionDetailsButton: ({ children }: any) => <>{children}</>,
}));

vi.mock("../../hooks/useTheme", () => ({
  useTheme: () => ({ effectiveTheme: "light" }),
}));

vi.mock("../../hooks/useStorageContext", () => ({
  useStorageContext: () => mockUseStorageContext(),
}));

vi.mock("react-router-dom", () => ({
  Link: ({ children, to, ...props }: any) => <a href={to} {...props}>{children}</a>,
  useSearchParams: () => mockUseSearchParams(),
}));

vi.mock("@/components/header", () => ({
  Header: () => <div>Header</div>,
}));

vi.mock("@/components/collapsible-section/CollapsibleSection", () => ({
  CollapsibleSection: ({ title, children, visibleCount, hiddenCount }: any) => (
    <section>
      <h2>{title}</h2>
      {visibleCount !== undefined && hiddenCount !== undefined && (
        <p data-testid={`counts-${title}`}>{`${visibleCount} shown, ${hiddenCount} hidden`}</p>
      )}
      <div>{children}</div>
    </section>
  ),
}));

vi.mock("@/components/ui/dynamic-icon", () => ({
  default: () => <span aria-hidden="true">icon</span>,
}));

vi.mock("@/components/item-detail-drawer/item-detail-drawer", () => ({
  ItemDetailDrawer: () => null,
}));

vi.mock("@/components/SignInCTA", () => ({
  SignInCTA: () => <div>Sign In CTA</div>,
}));

vi.mock("@/components/modern-question-card/modern-question-card", () => ({
  ModernQuestionCard: ({ question, style, tone }: any) => (
    <div data-testid="modern-question-card">
      <span>{question?.text}</span>
      {style && <span>{style.name}</span>}
      {tone && <span>{tone.name}</span>}
    </div>
  ),
}));

vi.mock("lucide-react", () => ({
  ChevronRight: () => <span aria-hidden="true">chevron</span>,
  X: () => <span aria-hidden="true">x</span>,
}));

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock("../../../convex/_generated/api", () => ({
  api: {
    core: {
      styles: { getStyles: "getStyles" },
      tones: { getTones: "getTones" },
      users: { getCurrentUser: "getCurrentUser" },
      questions: { getQuestionsByIds: "getQuestionsByIds" },
    },
  },
}));

describe("SettingsPage", () => {
  const mockStyles = [
    { _id: "style-1", id: "style-1", name: "Reflective", icon: "sparkles", color: "#111111" },
  ];
  const mockTones = [
    { _id: "tone-1", id: "tone-1", name: "Warm", icon: "sun", color: "#222222" },
  ];
  const mockHiddenQuestionObjects: never[] = [];

  beforeEach(() => {
    vi.resetAllMocks();
    mockUseAuth.mockReturnValue({ isSignedIn: true });
    mockUseSearchParams.mockReturnValue([new URLSearchParams()]);
    mockUseStorageContext.mockReturnValue({
      hiddenStyles: [],
      setHiddenStyles: vi.fn(),
      addHiddenStyle: vi.fn(),
      removeHiddenStyle: vi.fn(),
      hiddenTones: [],
      setHiddenTones: vi.fn(),
      addHiddenTone: vi.fn(),
      removeHiddenTone: vi.fn(),
      hiddenQuestions: [],
      setHiddenQuestions: vi.fn(),
      removeHiddenQuestion: vi.fn(),
      clearHiddenQuestions: vi.fn(),
      storageLimitBehavior: "block",
      setStorageLimitBehavior: vi.fn(),
    });

    (useQuery as any).mockImplementation((queryFn: string) => {
      if (queryFn === "getStyles") return mockStyles;
      if (queryFn === "getTones") return mockTones;
      if (queryFn === "getQuestionsByIds") return mockHiddenQuestionObjects;
      if (queryFn === "getCurrentUser") return { _id: "user-1", email: "user@example.com" };
      return undefined;
    });
  });

  it("shows style and tone controls", () => {
    render(<SettingsPage />);

    expect(screen.getByText("Manage Styles")).toBeDefined();
    expect(screen.getByText("Manage Tones")).toBeDefined();
    expect(screen.getByText("Reflective")).toBeDefined();
    expect(screen.getByText("Warm")).toBeDefined();
  });

  // Value: protects=opening Settings never saves on its own, so a hidden style or tone the page doesn't list (an older version waiting to be moved) is neither dropped nor asked about again and again;
  // fails_when=a clean-up on load comes back and calls the save for ids the page doesn't list, which the server now keeps, so the call would repeat on every render;
  // why_new=the page had no test of what it does on load with a hidden id it doesn't list;
  // seam=none; no_claim=what the server does with a save (convex/brief_seed.test.ts covers the save keeping such an entry).
  it("leaves a hidden style or tone it doesn't list alone on load, and still counts only what it lists", () => {
    const setHiddenStyles = vi.fn();
    const setHiddenTones = vi.fn();
    mockUseStorageContext.mockReturnValue({
      ...mockUseStorageContext(),
      // An id the page doesn't list beside the listed style, which is hidden too.
      hiddenStyles: ["style-old-copy", "style-1"],
      setHiddenStyles,
      hiddenTones: ["tone-old-copy"],
      setHiddenTones,
    });

    const { rerender } = render(<SettingsPage />);
    rerender(<SettingsPage />);

    expect(setHiddenStyles).not.toHaveBeenCalled();
    expect(setHiddenTones).not.toHaveBeenCalled();
    // The listed style shows as hidden and the listed tone as not, and the counts take in only
    // what the page lists.
    expect(screen.getByRole("switch", { name: "Show Reflective questions" })).toHaveAttribute("aria-checked", "false");
    expect(screen.getByRole("switch", { name: "Show Warm questions" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByTestId("counts-Manage Styles").textContent).toBe("0 shown, 1 hidden");
    expect(screen.getByTestId("counts-Manage Tones").textContent).toBe("1 shown, 0 hidden");
  });

  // Value: protects=a change in the credit balance is announced in a live region that stays mounted, also when it reaches zero and the card goes away;
  // fails_when=the status lives inside the credits card, so it is removed at zero, or the opening balance is announced;
  // why_new=PR review; seam=none; no_claim=how a screen reader speaks it
  it("announces a change in the credit balance, also when it reaches zero", () => {
    let credits = 3;
    (useQuery as any).mockImplementation((queryFn: string) => {
      if (queryFn === "getStyles") return mockStyles;
      if (queryFn === "getTones") return mockTones;
      if (queryFn === "getQuestionsByIds") return mockHiddenQuestionObjects;
      if (queryFn === "getCurrentUser") return { _id: "user-1", email: "user@example.com", aiLimit: 20, aiUsage: { count: 20 }, aiCredits: credits };
      return undefined;
    });
    mockUseAuth.mockReturnValue({ isSignedIn: true });
    const { rerender } = render(<SettingsPage />);
    const live = () => screen.getAllByRole("status").find((element) => element.getAttribute("aria-live") === "polite");
    expect(live()?.textContent).toBe("");

    credits = 1;
    rerender(<SettingsPage />);
    expect(live()?.textContent).toBe("1 credit left.");

    credits = 0;
    rerender(<SettingsPage />);
    expect(live()?.textContent).toBe("No credits left.");
  });
});
