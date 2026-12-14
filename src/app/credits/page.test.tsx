import { act, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { getFunctionName } from "convex/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import CreditsPage, { CONFIRM_AFTER_MS, ON_THE_WAY_AFTER_MS } from "./page";

let purchase: unknown;
let currentUser: unknown;
let isSignedIn = true;
const confirmCheckout = vi.fn();

vi.mock("convex/react", () => ({
  useQuery: (query: Parameters<typeof getFunctionName>[0], args: unknown) => {
    if (args === "skip") return undefined;
    const name = getFunctionName(query);
    if (name === "core/users:getCurrentUser") return currentUser;
    if (name === "core/creditPurchases:getMine") return purchase;
    return undefined;
  },
  useAction: () => confirmCheckout,
}));
vi.mock("@clerk/clerk-react", () => ({
  useAuth: () => ({ isLoaded: true, isSignedIn }),
  SignInButton: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock("@/hooks/useTheme", () => ({ useTheme: () => {} }));

const renderAt = (url: string) =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <CreditsPage />
    </MemoryRouter>,
  );

beforeEach(() => {
  vi.useFakeTimers();
  isSignedIn = true;
  purchase = null;
  currentUser = { aiCredits: 0 };
  confirmCheckout.mockReset().mockResolvedValue("unpaid");
});
afterEach(() => vi.useRealTimers());

it("waits for the payment, asks Stripe itself after a few seconds, and says it's on the way after a minute", async () => {
  renderAt("/credits?session_id=cs_test_1");
  expect(screen.getByRole("heading", { name: "Adding your credits…" })).toBeInTheDocument();

  await act(() => vi.advanceTimersByTimeAsync(CONFIRM_AFTER_MS));
  expect(confirmCheckout).toHaveBeenCalledWith({ sessionId: "cs_test_1" });

  await act(() => vi.advanceTimersByTimeAsync(ON_THE_WAY_AFTER_MS - CONFIRM_AFTER_MS));
  expect(confirmCheckout).toHaveBeenLastCalledWith({ sessionId: "cs_test_1", late: true });
  expect(screen.getByRole("heading", { name: "Your credits are on the way" })).toBeInTheDocument();
});

it("shows the credits added and the new balance once the purchase is recorded, and stops checking", async () => {
  purchase = { status: "paid", credits: 25 };
  currentUser = { aiCredits: 25 };
  renderAt("/credits?session_id=cs_test_1");
  expect(screen.getByRole("heading", { name: "25 credits added" })).toBeInTheDocument();
  expect(screen.getByText(/You have 25 credits\./)).toBeInTheDocument();
  await act(() => vi.advanceTimersByTimeAsync(ON_THE_WAY_AFTER_MS));
  expect(confirmCheckout).not.toHaveBeenCalled();
});

it("says a payment that granted nothing is being checked", () => {
  purchase = { status: "needs_review", credits: 0 };
  renderAt("/credits?session_id=cs_test_1");
  expect(screen.getByRole("heading", { name: "We're checking this payment" })).toBeInTheDocument();
});

// Value: protects=a refunded or disputed purchase says so instead of the review message; fails_when=those statuses fall through to the review text;
// why_new=pass 1 review finding; seam=none; no_claim=the statuses themselves (convex/credits.test.ts covers them)
it.each([
  ["refunded", "This purchase was refunded"],
  ["disputed", "This purchase is on hold"],
])("says a %s purchase is %s, not under review", (status, heading) => {
  purchase = { status, credits: 25 };
  renderAt("/credits?session_id=cs_test_1");
  expect(screen.getByRole("heading", { name: heading })).toBeInTheDocument();
  expect(screen.queryByText(/weren't added automatically/)).toBeNull();
});

it.each([0, 25])("shows the balance without assuming how many credits a refund removed (pack credits %s)", (credits) => {
  purchase = { status: "refunded", credits };
  currentUser = { aiCredits: 3 };
  renderAt("/credits?session_id=cs_test_1");
  expect(screen.getByText("You have 3 credits.")).toBeInTheDocument();
  expect(screen.queryByText(/taken back/)).toBeNull();
});

it("describes a lost dispute as a reversal instead of a temporary hold", () => {
  purchase = { status: "disputed", credits: 25, disputeStatus: "lost" };
  renderAt("/credits?session_id=cs_test_1");
  expect(screen.getByRole("heading", { name: "The payment was reversed" })).toBeInTheDocument();
  expect(screen.queryByText(/on hold|paused/i)).toBeNull();
});

it("asks a signed-out visitor to sign in, and checks nothing", async () => {
  isSignedIn = false;
  renderAt("/credits?session_id=cs_test_1");
  expect(screen.getByRole("heading", { name: "Sign in to see your credits" })).toBeInTheDocument();
  await act(() => vi.advanceTimersByTimeAsync(ON_THE_WAY_AFTER_MS));
  expect(confirmCheckout).not.toHaveBeenCalled();
});

it("shows the balance without a session", () => {
  currentUser = { aiCredits: 1 };
  renderAt("/credits");
  expect(screen.getByRole("heading", { name: "You have 1 credit." })).toBeInTheDocument();
});
