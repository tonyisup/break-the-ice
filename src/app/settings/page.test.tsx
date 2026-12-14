import { api } from "../../../convex/_generated/api";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import SettingsPage from "./page";
import { useQuery } from "convex/react";

const startCheckout = vi.fn();
const record = vi.fn();
const leaveTo = vi.fn();
const captureAnalytics = vi.fn();
vi.mock("@/lib/navigation", () => ({ leaveTo: (url: string) => leaveTo(url) }));
vi.mock("@/lib/analytics", () => ({ captureAnalytics: (...args: unknown[]) => captureAnalytics(...args) }));

const mockUseAuth = vi.fn();
const mockUseStorageContext = vi.fn();
const mockUseSearchParams = vi.fn();

vi.mock("convex/react", () => ({
  useQuery: vi.fn(),
  useAction: () => startCheckout,
  useMutation: () => record,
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
      credits: { startCheckout: "startCheckout" },
      packInterest: { record: "record" },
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
    vi.stubEnv("VITE_PACKS_ENABLED", "false");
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

  afterEach(() => {
    vi.unstubAllEnvs();
    window.history.replaceState(null, "", "/");
  });

  it.each([[20, 0], [5, 1]])("offers checkout after %i free generations with a balance of %i", async (count, credits) => {
    vi.stubEnv("VITE_PACKS_ENABLED", "true");
    window.history.replaceState(null, "", "/settings?expand=subscription");
    mockUseSearchParams.mockReturnValue([new URLSearchParams(window.location.search)]);
    const cycleStart = new Date(2026, 0, 1, 12).getTime();
    const user = { aiLimit: 20, aiUsage: { count, cycleStart }, aiCredits: credits };
    vi.mocked(useQuery).mockImplementation((...args) => args[0] === api.core.users.getCurrentUser ? user : mockHiddenQuestionObjects);
    startCheckout.mockResolvedValue({ url: "https://checkout.stripe.com/test" });
    render(<SettingsPage />);
    expect(screen.getByText(`${count} of 20 used`)).toBeInTheDocument();
    expect(screen.getByText("Resets on January 31.")).toBeInTheDocument();
    expect(screen.getByText(credits ? "1 credit" : "0 credits")).toBeInTheDocument();
    expect(captureAnalytics).toHaveBeenCalledWith("pack_offer_shown", { surface: "settings" });
    fireEvent.click(screen.getByRole("button", { name: "Get 25 credits for $5" }));
    expect(record).toHaveBeenCalledWith({ offer: "pack-25-usd-5", surface: "settings", step: "asked" });
    expect(startCheckout).toHaveBeenCalledWith({
      surface: "settings", origin: window.location.origin, returnPath: "/settings?expand=subscription",
    });
    await vi.waitFor(() => expect(leaveTo).toHaveBeenCalledWith("https://checkout.stripe.com/test"));
  });

  it("keeps the balance visible without a purchase prompt when sales are disabled", () => {
    render(<SettingsPage />);
    expect(screen.getByText("0 credits")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Get 25/ })).toBeNull();
    expect(record).not.toHaveBeenCalled();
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

  // Value: protects=a change in the credit balance is announced in a live region that stays mounted, also when it reaches zero;
  // fails_when=a balance change is missed or the opening balance is announced;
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
